/*
 * Определение высоты звука (метод YIN) для тюнера. Чистые вычисления без обращения к странице:
 * сначала грубый поиск периода на прореженном сигнале (быстро), потом уточнение на полной частоте дискретизации.
 * Работает и в браузере (window.Pitch), и в Node (module.exports) — так его можно проверить на записанных нотах.
 */
(function (root) {
  'use strict';

  /** Скользящий средний по D отсчётам с шагом D: простой фильтр низких частот и прореживание */
  function decimate(x, D) {
    var n = Math.floor(x.length / D);
    var y = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var s = 0;
      for (var k = 0; k < D; k++) s += x[i * D + k];
      y[i] = s / D;
    }
    return y;
  }

  function parabola(a, b, c) {
    var d = a - 2 * b + c;
    return d === 0 ? 0 : (0.5 * (a - c)) / d;
  }

  /**
   * x — последние отсчёты с микрофона, sr — частота дискретизации, fmin/fmax — границы поиска, Гц.
   * Возвращает { freq, clarity, rms }. freq = 0, если ноты не слышно или она не похожа на один тон.
   */
  function detect(x, sr, fmin, fmax) {
    var n = x.length;
    var energy = 0;
    for (var i = 0; i < n; i++) energy += x[i] * x[i];
    var rms = Math.sqrt(energy / n);
    var out = { freq: 0, clarity: 0, rms: rms };
    if (rms < 0.0015) return out;

    var D = Math.max(1, Math.round(sr / 12000));
    var xd = decimate(x, D);
    var sd = sr / D;
    var tauMin = Math.max(2, Math.floor(sd / fmax));
    var tauMax = Math.min(Math.floor(xd.length / 2) - 2, Math.ceil(sd / fmin));
    var W = xd.length - tauMax - 1;
    if (W < 64 || tauMax <= tauMin + 2) return out;

    // разностная функция и её нормировка (CMND)
    var cm = new Float64Array(tauMax + 2);
    cm[0] = 1;
    var run = 0;
    for (var tau = 1; tau <= tauMax + 1 && tau + W <= xd.length; tau++) {
      var s = 0;
      for (var j = 0; j < W; j++) {
        var df = xd[j] - xd[j + tau];
        s += df * df;
      }
      run += s;
      cm[tau] = run > 0 ? (s * tau) / run : 1;
    }
    // первый провал ниже порога; если такого нет — глубочайший
    var thr = 0.15;
    var best = -1;
    for (var t = tauMin; t <= tauMax; t++) {
      if (cm[t] < thr) {
        while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t++;
        best = t;
        break;
      }
    }
    if (best < 0) {
      var mn = 1e9;
      for (var u = tauMin; u <= tauMax; u++) {
        if (cm[u] < mn) {
          mn = cm[u];
          best = u;
        }
      }
      if (mn > 0.45) return out;
    }
    var clarity = 1 - cm[best];
    var tauC = best + parabola(cm[best - 1], cm[best], cm[best + 1]);

    // уточнение на полной частоте: ищем минимум разности рядом с найденным периодом
    var t0 = Math.round(tauC * D);
    var Wf = Math.min(4096, n - (t0 + D + 3) - 1);
    if (Wf < 256) {
      out.freq = sd / tauC;
      out.clarity = clarity;
      return out;
    }
    var lo = Math.max(2, t0 - D - 1);
    var hi = t0 + D + 1;
    var dv = [];
    for (var tt = lo - 1; tt <= hi + 1; tt++) {
      var ss = 0;
      for (var jj = 0; jj < Wf; jj++) {
        var e = x[jj] - x[jj + tt];
        ss += e * e;
      }
      dv.push(ss);
    }
    var bi = 1;
    for (var q = 1; q < dv.length - 1; q++) if (dv[q] < dv[bi]) bi = q;
    var tauF = lo - 1 + bi + parabola(dv[bi - 1], dv[bi], dv[bi + 1]);
    out.freq = sr / tauF;
    out.clarity = clarity;
    return out;
  }

  var api = { detect: detect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pitch = api;
})(typeof window !== 'undefined' ? window : this);
