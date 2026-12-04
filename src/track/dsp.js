/*
 * Обработка трека: выделение ударных (HPSS) и поиск темпа.
 * Обычный JavaScript без зависимостей: этот же файл работает в Web Worker внутри страницы трека и в Node (для проверок).
 *
 * Идея выделения ударных (Fitzgerald, 2010, упрощённо): в спектрограмме протяжные ноты — это горизонтальные линии
 * (одна частота держится долго), а удары — вертикальные (все частоты сразу на мгновение). Сглаживаем спектрограмму
 * вдоль времени (получаем «ноты») и вдоль частоты (получаем «удары») и по их соотношению строим мягкую маску.
 * Это расчёт по звуку, а не нейросеть: бас и вокал с резкой атакой частично попадают в «барабаны», а тарелки с долгим
 * звоном частично остаются в «нотах». Сумма «ударные + остальное» всегда равна исходному звуку.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TrackDSP = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FS = 32000; // частота, на которой считаем
  var N = 1024; // окно
  var HOP = 512; // шаг окна: 16 мс
  var K = N / 2 + 1; // число частотных линий

  /* ───────── подготовка сигнала ───────── */

  function toMono(channels) {
    // The analysis worker already receives mono Float32 PCM; don't duplicate the whole recording.
    if (channels.length === 1 && channels[0] instanceof Float32Array) return channels[0];
    var n = channels[0].length;
    var out = new Float32Array(n);
    var c = channels.length;
    for (var ch = 0; ch < c; ch++) {
      var x = channels[ch];
      for (var i = 0; i < n; i++) out[i] += x[i];
    }
    if (c > 1) for (var j = 0; j < n; j++) out[j] /= c;
    return out;
  }

  /** Понижение частоты с треугольным сглаживанием (против наложения спектров) или линейная интерполяция вверх */
  function resample(x, fsIn, fsOut) {
    if (fsIn === fsOut) return x;
    var ratio = fsIn / fsOut;
    var m = Math.floor(x.length / ratio);
    var out = new Float32Array(m);
    var len = x.length;
    if (ratio > 1) {
      for (var i = 0; i < m; i++) {
        var pos = i * ratio;
        var a = Math.max(0, Math.ceil(pos - ratio));
        var b = Math.min(len - 1, Math.floor(pos + ratio));
        var s = 0;
        var w = 0;
        for (var j = a; j <= b; j++) {
          var k = 1 - Math.abs(j - pos) / ratio;
          if (k > 0) {
            s += x[j] * k;
            w += k;
          }
        }
        out[i] = w > 0 ? s / w : 0;
      }
    } else {
      for (var i2 = 0; i2 < m; i2++) {
        var p = i2 * ratio;
        var i0 = Math.floor(p);
        var f = p - i0;
        var x0 = x[i0];
        var x1 = i0 + 1 < len ? x[i0 + 1] : x0;
        out[i2] = x0 + (x1 - x0) * f;
      }
    }
    return out;
  }

  /* ───────── быстрое преобразование Фурье ───────── */

  function makeFFT(n) {
    var levels = Math.round(Math.log(n) / Math.LN2);
    var rev = new Uint16Array(n);
    for (var i = 0; i < n; i++) {
      var r = 0;
      for (var b = 0; b < levels; b++) if (i & (1 << b)) r |= 1 << (levels - 1 - b);
      rev[i] = r;
    }
    var cos = new Float64Array(n / 2);
    var sin = new Float64Array(n / 2);
    for (var k = 0; k < n / 2; k++) {
      cos[k] = Math.cos((2 * Math.PI * k) / n);
      sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    function run(re, im, sign) {
      for (var i = 0; i < n; i++) {
        var j = rev[i];
        if (j > i) {
          var tr = re[i];
          re[i] = re[j];
          re[j] = tr;
          var ti = im[i];
          im[i] = im[j];
          im[j] = ti;
        }
      }
      for (var size = 2; size <= n; size <<= 1) {
        var half = size >> 1;
        var step = n / size;
        for (var start = 0; start < n; start += size) {
          for (var q = 0, t = 0; q < half; q++, t += step) {
            var wr = cos[t];
            var wi = sign * sin[t];
            var a = start + q;
            var c = a + half;
            var xr = re[c] * wr - im[c] * wi;
            var xi = re[c] * wi + im[c] * wr;
            re[c] = re[a] - xr;
            im[c] = im[a] - xi;
            re[a] += xr;
            im[a] += xi;
          }
        }
      }
    }
    return {
      forward: function (re, im) {
        run(re, im, -1);
      },
      inverse: function (re, im) {
        run(re, im, 1);
        for (var i = 0; i < n; i++) {
          re[i] /= n;
          im[i] /= n;
        }
      },
    };
  }

  /* ───────── выделение ударных ───────── */

  var SINE = new Float64Array(N);
  for (var wi0 = 0; wi0 < N; wi0++) SINE[wi0] = Math.sin((Math.PI * (wi0 + 0.5)) / N);

  /**
   * x: моно, частота FS. Возвращает { perc, flux, fps }.
   * perc: оценка ударных той же длины. flux: резкость изменения «ударного» спектра по кадрам (для поиска темпа).
   * opts: { harmHalf: половина окна сглаживания по времени в кадрах, percHalf: то же по частоте в линиях, report(p) }
   */
  function hpss(x, opts) {
    opts = opts || {};
    var hh = opts.harmHalf != null ? opts.harmHalf : 10;
    var ph = opts.percHalf != null ? opts.percHalf : 8;
    var report = opts.report || function () {};
    var len = x.length;
    var F = Math.ceil(len / HOP) + 1;
    var fft = makeFFT(N);
    var re = new Float64Array(N);
    var im = new Float64Array(N);
    var mag = new Float32Array(F * K);

    function loadPair(t) {
      // кадр t покрывает отсчёты [(t-1)*HOP, (t-1)*HOP+N)
      var s0 = (t - 1) * HOP;
      var s1 = t * HOP;
      for (var i = 0; i < N; i++) {
        var a = s0 + i;
        var b = s1 + i;
        re[i] = a >= 0 && a < len ? x[a] * SINE[i] : 0;
        im[i] = t + 1 < F && b >= 0 && b < len ? x[b] * SINE[i] : 0;
      }
    }

    // Проход 1: амплитуды всех кадров (два кадра за одно преобразование)
    for (var t = 0; t < F; t += 2) {
      loadPair(t);
      fft.forward(re, im);
      var m0 = t * K;
      var m1 = (t + 1) * K;
      for (var k = 0; k < K; k++) {
        var nk = (N - k) & (N - 1);
        var ar = 0.5 * (re[k] + re[nk]);
        var ai = 0.5 * (im[k] - im[nk]);
        var br = 0.5 * (im[k] + im[nk]);
        var bi = -0.5 * (re[k] - re[nk]);
        mag[m0 + k] = Math.sqrt(ar * ar + ai * ai);
        if (t + 1 < F) mag[m1 + k] = Math.sqrt(br * br + bi * bi);
      }
      if ((t & 63) === 0) report((0.4 * t) / F);
    }

    // Проход 2: маски, обратное преобразование, сборка
    var perc = new Float32Array(len);
    var flux = new Float32Array(F);
    var colSum = new Float64Array(K);
    var colCnt = 0;
    var pm = new Float64Array(K); // маска текущего кадра
    var maskA = new Float64Array(K);
    var maskB = new Float64Array(K);
    var prevMag = new Float64Array(K);
    var cum = new Float64Array(K + 1);
    var GAMMA = 30;

    // начальное окно: кадры [0, hh-1]
    for (var u = 0; u < Math.min(hh, F); u++) {
      for (var k0 = 0; k0 < K; k0++) colSum[k0] += mag[u * K + k0];
      colCnt++;
    }

    function maskFor(tt, out) {
      var addU = tt + hh;
      if (addU < F) {
        for (var k1 = 0; k1 < K; k1++) colSum[k1] += mag[addU * K + k1];
        colCnt++;
      }
      var subU = tt - hh - 1;
      if (subU >= 0) {
        for (var k2 = 0; k2 < K; k2++) colSum[k2] -= mag[subU * K + k2];
        colCnt--;
      }
      var base = tt * K;
      cum[0] = 0;
      for (var k3 = 0; k3 < K; k3++) cum[k3 + 1] = cum[k3] + mag[base + k3];
      var inv = 1 / colCnt;
      var fluxSum = 0;
      for (var k4 = 0; k4 < K; k4++) {
        var lo = k4 - ph < 0 ? 0 : k4 - ph;
        var hi = k4 + ph > K - 1 ? K - 1 : k4 + ph;
        var P = (cum[hi + 1] - cum[lo]) / (hi - lo + 1);
        var H = colSum[k4] * inv;
        var p2 = P * P;
        var mk = p2 / (p2 + H * H + 1e-12);
        out[k4] = mk;
        var v = Math.log(1 + GAMMA * mk * mag[base + k4]);
        var d = v - prevMag[k4];
        if (d > 0) fluxSum += d;
        prevMag[k4] = v;
      }
      flux[tt] = fluxSum;
    }

    // Reuse FFT scratch buffers for every frame pair; each index is overwritten below.
    var zr = new Float64Array(N);
    var zi = new Float64Array(N);
    for (var t2 = 0; t2 < F; t2 += 2) {
      maskFor(t2, maskA);
      var hasB = t2 + 1 < F;
      if (hasB) maskFor(t2 + 1, maskB);
      loadPair(t2);
      fft.forward(re, im);
      // раздельные спектры двух кадров, умножаем на маски и собираем Z = A + iB
      for (var kk = 0; kk < K; kk++) {
        var nk2 = (N - kk) & (N - 1);
        var ar2 = 0.5 * (re[kk] + re[nk2]);
        var ai2 = 0.5 * (im[kk] - im[nk2]);
        var br2 = 0.5 * (im[kk] + im[nk2]);
        var bi2 = -0.5 * (re[kk] - re[nk2]);
        var ma = maskA[kk];
        var mb = hasB ? maskB[kk] : 0;
        ar2 *= ma;
        ai2 *= ma;
        br2 *= mb;
        bi2 *= mb;
        // Z[k] = A[k] + iB[k]; Z[N-k] = conj(A[k]) + i conj(B[k])
        zr[kk] = ar2 - bi2;
        zi[kk] = ai2 + br2;
        if (kk > 0 && kk < N / 2) {
          zr[N - kk] = ar2 + bi2;
          zi[N - kk] = -ai2 + br2;
        }
      }
      fft.inverse(zr, zi);
      var o0 = (t2 - 1) * HOP;
      var o1 = t2 * HOP;
      for (var i = 0; i < N; i++) {
        var pa = o0 + i;
        if (pa >= 0 && pa < len) perc[pa] += zr[i] * SINE[i];
        if (hasB) {
          var pb = o1 + i;
          if (pb >= 0 && pb < len) perc[pb] += zi[i] * SINE[i];
        }
      }
      if ((t2 & 63) === 0) report(0.4 + (0.6 * t2) / F);
    }
    report(1);
    return { perc: perc, flux: flux, fps: FS / HOP };
  }

  // HPSS holds a magnitude spectrogram of roughly (frames × 513) Float32 values.
  // Limit that working set by processing 60-second cores with 1.024-second context on both sides.
  var HPSS_CHUNK_SECONDS = 60;
  var HPSS_GUARD_FRAMES = 64;

  function hpssChunked(x, opts) {
    opts = opts || {};
    var report = opts.report || function () {};
    var coreSamples = Math.floor((HPSS_CHUNK_SECONDS * FS) / HOP) * HOP;
    if (x.length <= coreSamples) return hpss(x, opts);

    var guardSamples = HPSS_GUARD_FRAMES * HOP;
    var parts = Math.ceil(x.length / coreSamples);
    var perc = new Float32Array(x.length);
    var frameCount = Math.ceil(x.length / HOP) + 1;
    var flux = new Float32Array(frameCount);

    for (var partIndex = 0; partIndex < parts; partIndex++) {
      var coreStart = partIndex * coreSamples;
      var coreEnd = Math.min(x.length, coreStart + coreSamples);
      // coreStart/coreSamples and guardSamples are HOP-aligned, preserving the FFT frame phase.
      var chunkStart = Math.max(0, coreStart - guardSamples);
      var chunkEnd = Math.min(x.length, coreEnd + guardSamples);
      var local = hpss(x.subarray(chunkStart, chunkEnd), {
        harmHalf: opts.harmHalf,
        percHalf: opts.percHalf,
        report: function (p) {
          report((partIndex + p) / parts);
        },
      });

      var sourceOffset = coreStart - chunkStart;
      perc.set(local.perc.subarray(sourceOffset, sourceOffset + coreEnd - coreStart), coreStart);

      // Keep the historical flux result shape for callers; tempo currently derives novelty from perc.
      var globalFrameStart = coreStart / HOP;
      var globalFrameEnd = Math.min(frameCount, Math.ceil(coreEnd / HOP) + 1);
      var localFrameStart = chunkStart / HOP;
      for (var frame = globalFrameStart; frame < globalFrameEnd; frame++) {
        var localFrame = frame - localFrameStart;
        if (localFrame >= 0 && localFrame < local.flux.length) flux[frame] = local.flux[localFrame];
      }
      local = null;
    }

    return { perc: perc, flux: flux, fps: FS / HOP };
  }

  /* ───────── огибающие для рисования ───────── */

  /** Уровень (RMS) по блокам HOP: полный звук и ударные */
  function envelopes(x, perc) {
    var nb = Math.ceil(x.length / HOP);
    var total = new Float32Array(nb);
    var drums = new Float32Array(nb);
    for (var b = 0; b < nb; b++) {
      var s = b * HOP;
      var e = Math.min(x.length, s + HOP);
      var sx = 0;
      var sp = 0;
      for (var i = s; i < e; i++) {
        sx += x[i] * x[i];
        sp += perc[i] * perc[i];
      }
      var n = Math.max(1, e - s);
      total[b] = Math.sqrt(sx / n);
      drums[b] = Math.sqrt(sp / n);
    }
    return { total: total, drums: drums, fps: FS / HOP };
  }

  /* ───────── темп ───────── */

  var NOV_POWER = 1.5;
  var FINE_HOP = 128; // 4 мс
  var FINE_FPS = FS / FINE_HOP;

  function fineNovelty(perc) {
    var nf = Math.floor(perc.length / FINE_HOP);
    var e = new Float64Array(nf);
    var prev = 0;
    for (var b = 0; b < nf; b++) {
      var s = b * FINE_HOP;
      var acc = 0;
      for (var i = s; i < s + FINE_HOP; i++) {
        var h = perc[i] - 0.97 * prev; // простой фильтр верхних частот
        prev = perc[i];
        acc += h * h;
      }
      e[b] = Math.sqrt(acc / FINE_HOP);
    }
    var nov = new Float64Array(nf);
    for (var j = 2; j < nf; j++) {
      var d = e[j] - Math.max(e[j - 1], e[j - 2]);
      nov[j] = d > 0 ? d : 0;
    }
    var sm = new Float64Array(nf);
    for (var q = 1; q < nf - 1; q++) sm[q] = 0.25 * nov[q - 1] + 0.5 * nov[q] + 0.25 * nov[q + 1];
    return sm;
  }

  function interp(a, pos) {
    var i = Math.floor(pos);
    if (i < 0 || i + 1 >= a.length) return 0;
    var f = pos - i;
    return a[i] * (1 - f) + a[i + 1] * f;
  }

  // Fine novelty is already smoothed over neighbouring 4 ms frames.
  // Sampling the correlation sum every other frame halves its cost without coarsening lag positions.
  var ACF_SAMPLE_STRIDE = 2;

  function autocorrelationAtStride(signal, lag, stride) {
    var sum = 0;
    var count = 0;
    for (var t = 0; t + lag < signal.length; t += stride) {
      sum += signal[t] * signal[t + lag];
      count++;
    }
    return count ? sum / count : 0;
  }

  /**
   * Темп и положение сетки по ударным perc (частота FS). x — весь звук моно (для сильной доли). flux/fps оставлены для совместимости.
   * Возвращает { bpm, offset, conf, downbeat } или null, если трек слишком короткий.
   */
  function findTempo(flux, fps, perc, x) {
    if (perc.length < FS * 6) return null;
    // Тонкая «новизна» ударных: 250 кадров в секунду. Корень сжимает разницу между громкими и тихими ударами.
    var raw = fineNovelty(perc);
    var nf = new Float64Array(raw.length);
    for (var ri = 0; ri < raw.length; ri++) nf[ri] = Math.pow(raw[ri], NOV_POWER);
    var NF = nf.length;
    var sm = new Float64Array(NF);
    var KER = [0.1, 0.2, 0.4, 0.2, 0.1];
    for (var si = 0; si < NF; si++) {
      var acc0 = 0;
      for (var kk = -2; kk <= 2; kk++) {
        var idx = si + kk;
        if (idx >= 0 && idx < NF) acc0 += nf[idx] * KER[kk + 2];
      }
      sm[si] = acc0;
    }
    var Lmin = Math.floor((FINE_FPS * 60) / 220);
    var Lmax = Math.ceil((FINE_FPS * 60) / 50);
    var top = 4 * Lmax + 2;
    var acf = new Float64Array(top + 2);
    for (var L = Lmin - 1; L <= top && L < NF - 2; L++) {
      acf[L] = autocorrelationAtStride(sm, L, ACF_SAMPLE_STRIDE);
    }
    // усиленная автокорреляция: доля подтверждается ударом через 2 и 4 доли
    var enh = new Float64Array(Lmax + 2);
    for (var Le = Lmin - 1; Le <= Lmax + 1; Le++) enh[Le] = acf[Le] + 0.5 * acf[2 * Le] + 0.25 * acf[4 * Le];
    var bestL = -1;
    var bestV = -1;
    for (var L2 = Lmin; L2 <= Lmax; L2++) {
      var bpmL = (60 * FINE_FPS) / L2;
      var oct = Math.log(bpmL / 105) / Math.LN2;
      var w = Math.exp(-0.5 * (oct / 0.7) * (oct / 0.7));
      if (enh[L2] >= enh[L2 - 1] && enh[L2] >= enh[L2 + 1] && enh[L2] * w > bestV) {
        bestV = enh[L2] * w;
        bestL = L2;
      }
    }
    if (bestL < 0) return null;
    var a = enh[bestL - 1];
    var b = enh[bestL];
    var c = enh[bestL + 1];
    var den = a - 2 * b + c;
    var frac = den !== 0 ? (0.5 * (a - c)) / den : 0;
    var bpm0 = (60 * FINE_FPS) / (bestL + frac);
    // Темп может быть найден вдвое быстрее или медленнее. Приводим к привычному для барабанщика диапазону 80–165,
    // а точное значение пользователь поправит кнопками «×2» и «÷2».
    while (bpm0 < 80) bpm0 *= 2;
    while (bpm0 >= 165) bpm0 /= 2;

    // уточнение темпа и фазы: гребёнка по той же огибающей, шаг 4 мс
    nf = raw;
    var bestScore = -1;
    var bestBpm = bpm0;
    var bestPhi = 0;
    var meanAtBest = 0;
    for (var bpm = bpm0 - 2; bpm <= bpm0 + 2.0001; bpm += 0.05) {
      var T = (60 * FINE_FPS) / bpm;
      var sumAll = 0;
      var localBest = -1;
      var localPhi = 0;
      var nphi = Math.ceil(T);
      for (var phi = 0; phi < nphi; phi++) {
        var sc = 0;
        for (var pos = phi; pos < nf.length - 2; pos += T) sc += interp(nf, pos);
        sumAll += sc;
        if (sc > localBest) {
          localBest = sc;
          localPhi = phi;
        }
      }
      if (localBest > bestScore) {
        bestScore = localBest;
        bestBpm = bpm;
        bestPhi = localPhi;
        meanAtBest = sumAll / nphi;
      }
    }
    // второй проход, шаг 0,01 уд/мин: на длинном треке ошибка темпа накапливается (0,05 уд/мин дают около 0,1 с за 3 минуты)
    var fineBest = bestScore;
    var fineBpm = bestBpm;
    var finePhi = bestPhi;
    for (var bpm2 = bestBpm - 0.06; bpm2 <= bestBpm + 0.0601; bpm2 += 0.01) {
      var T2 = (60 * FINE_FPS) / bpm2;
      var n2 = Math.ceil(T2);
      var loc = -1;
      var locPhi = 0;
      for (var phi2 = Math.max(0, bestPhi - 3); phi2 <= Math.min(n2 - 1, bestPhi + 3); phi2++) {
        var sc3 = 0;
        for (var pos3 = phi2; pos3 < nf.length - 2; pos3 += T2) sc3 += interp(nf, pos3);
        if (sc3 > loc) {
          loc = sc3;
          locPhi = phi2;
        }
      }
      if (loc > fineBest) {
        fineBest = loc;
        fineBpm = bpm2;
        finePhi = locPhi;
      }
    }
    bestScore = fineBest;
    bestBpm = fineBpm;
    bestPhi = finePhi;
    // дробная фаза: параболическая интерполяция вокруг лучшей
    var Tb = (60 * FINE_FPS) / bestBpm;
    function scoreAt(phi) {
      var sc2 = 0;
      for (var pos2 = phi; pos2 < nf.length - 2; pos2 += Tb) sc2 += interp(nf, pos2);
      return sc2;
    }
    var s0 = scoreAt(bestPhi - 1);
    var s1 = scoreAt(bestPhi);
    var s2 = scoreAt(bestPhi + 1);
    var d2 = s0 - 2 * s1 + s2;
    var fphi = bestPhi + (d2 < 0 ? (0.5 * (s0 - s2)) / d2 : 0);
    var periodSec = 60 / bestBpm;
    var offset = fphi / FINE_FPS;
    offset = offset - Math.floor(offset / periodSec) * periodSec;
    var conf = meanAtBest > 0 ? bestScore / meanAtBest : 0;

    // сильная доля: у бочки (низкие частоты) удар в начале такта обычно плотнее
    var downbeat = 0;
    if (x && x.length > FS * 4) {
      var lp = 0;
      var sums = [0, 0, 0, 0];
      var lowEnv = new Float32Array(Math.floor(x.length / 64));
      for (var bi = 0; bi < lowEnv.length; bi++) {
        var acc = 0;
        for (var ii = bi * 64; ii < bi * 64 + 64; ii++) {
          lp += 0.02 * (x[ii] - lp); // ~100 Гц
          acc += lp * lp;
        }
        lowEnv[bi] = acc;
      }
      var lowFps = FS / 64;
      var beats = Math.floor((x.length / FS - offset) / periodSec);
      for (var kb = 0; kb < beats; kb++) {
        var centre = (offset + kb * periodSec) * lowFps;
        var mx = 0;
        for (var jj = Math.floor(centre) - 3; jj <= Math.floor(centre) + 12; jj++) if (jj >= 0 && jj < lowEnv.length && lowEnv[jj] > mx) mx = lowEnv[jj];
        sums[kb & 3] += Math.sqrt(mx);
      }
      var bestD = 0;
      for (var d = 1; d < 4; d++) if (sums[d] > sums[bestD]) bestD = d;
      downbeat = bestD;
    }
    return { bpm: bestBpm, bpm0: bpm0, offset: offset, conf: conf, downbeat: downbeat };
  }

  /** Полный разбор: каналы (любая частота) -> результат для страницы */
  function analyze(channels, sampleRate, report) {
    report = report || function () {};
    var mono = toMono(channels);
    channels = null;
    var x = resample(mono, sampleRate, FS);
    mono = null;
    var h = hpssChunked(x, {
      harmHalf: 16,
      percHalf: 8,
      report: function (p) {
        report(0.05 + 0.85 * p);
      },
    });
    report(0.92);
    var env = envelopes(x, h.perc);
    var tempo = findTempo(h.flux, h.fps, h.perc, x);
    report(1);
    return { perc: h.perc, env: env, tempo: tempo, duration: x.length / FS, fs: FS };
  }

  return {
    FS: FS,
    N: N,
    HOP: HOP,
    toMono: toMono,
    resample: resample,
    makeFFT: makeFFT,
    hpss: hpss,
    hpssChunked: hpssChunked,
    HPSS_CHUNK_SECONDS: HPSS_CHUNK_SECONDS,
    HPSS_GUARD_FRAMES: HPSS_GUARD_FRAMES,
    envelopes: envelopes,
    findTempo: findTempo,
    autocorrelationAtStride: autocorrelationAtStride,
    ACF_SAMPLE_STRIDE: ACF_SAMPLE_STRIDE,
    setNovPower: function (v) {
      NOV_POWER = v;
    },
    analyze: analyze,
  };
});
