/* Страница «Трек с метрономом». Работает в WebView приложения и в браузере; все расчёты идут на устройстве. */
(function () {
  'use strict';

  var DSP = window.TrackDSP;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var MAX_ANALYSE_SEC = 15 * 60;

  var S = {
    ctx: null,
    master: null,
    xGain: null,
    pGain: null,
    cGain: null,
    clickBuf: null,
    clickBufA: null,
    name: '',
    buffer: null,
    perc: null,
    env: null,
    duration: 0,
    bpm: 100,
    offset: 0,
    downbeat: 0,
    bpb: 4,
    detected: null,
    clickOn: true,
    clickVol: 0.7,
    countIn: false,
    drum: 1,
    solo: false,
    playing: false,
    startCtx: 0,
    startPos: 0,
    preCount: 0,
    pausedPos: 0,
    loopOn: false,
    loopA: null,
    loopB: null,
    srcX: null,
    srcP: null,
    pending: [],
    scheduledTo: 0,
    timer: 0,
    busy: false,
    mono: null,
    sampleRate: 0,
    dirty: true,
  };

  /* ───────── утилиты ───────── */

  function fmtTime(t) {
    t = Math.max(0, t);
    var m = Math.floor(t / 60);
    var s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function period() {
    return 60 / S.bpm;
  }
  function mod(a, n) {
    return ((a % n) + n) % n;
  }
  function setStatus(text, isErr) {
    var el = $('status');
    el.textContent = text || '';
    el.className = isErr ? 'err' : '';
  }
  function setProgress(p) {
    var bar = $('progress');
    if (p === null) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.firstElementChild.style.width = Math.round(clamp(p, 0, 1) * 100) + '%';
  }

  /* ───────── звук ───────── */

  function ensureCtx() {
    if (S.ctx) return S.ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = new AC();
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -2;
    comp.knee.value = 0;
    comp.ratio.value = 20;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    var master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(comp);
    comp.connect(ctx.destination);
    S.xGain = ctx.createGain();
    S.pGain = ctx.createGain();
    S.cGain = ctx.createGain();
    S.xGain.connect(master);
    S.pGain.connect(master);
    S.cGain.connect(master);
    S.ctx = ctx;
    S.master = master;
    var bufs = makeClickBuffers(ctx);
    S.clickBuf = bufs.normal;
    S.clickBufA = bufs.accent;
    applyGains(true);
    return ctx;
  }

  /** Щелчок метронома: короткий звонкий тон с быстрым затуханием; на первой доле выше */
  function makeClickBuffers(ctx) {
    function make(freq) {
      var sr = ctx.sampleRate;
      var n = Math.floor(sr * 0.06);
      var b = ctx.createBuffer(1, n, sr);
      var d = b.getChannelData(0);
      for (var i = 0; i < n; i++) {
        var t = i / sr;
        var env = Math.exp(-t / 0.011);
        d[i] = 0.9 * env * (Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2.7 * t));
      }
      return b;
    }
    return { normal: make(1000), accent: make(1600) };
  }

  function gainsFor() {
    return { x: S.solo ? 0 : 1, p: S.solo ? 1 : S.drum - 1, c: S.clickVol };
  }

  function applyGains(immediate) {
    if (!S.ctx) return;
    var g = gainsFor();
    var t = S.ctx.currentTime;
    var tc = immediate ? 0.001 : 0.02;
    S.xGain.gain.setTargetAtTime(g.x, t, tc);
    S.pGain.gain.setTargetAtTime(g.p, t, tc);
    S.cGain.gain.setTargetAtTime(g.c, t, tc);
  }

  /**
   * Куда в звуковом времени попадают доли. g описывает запуск:
   * startCtx — момент, когда звучит позиция startPos; preCount — секунд отсчёта до неё;
   * loop — повтор участка; bpm, offset, downbeat, bpb — сетка метронома.
   * Вызывает emit(ctxTime, accent) для каждой доли, которая звучит в окне [c0, c1).
   */
  function forEachClick(g, c0, c1, emit) {
    var T = 60 / g.bpm;
    function beats(segCtx, tA, tB, ctxFrom, ctxTo) {
      // участок трека [tA, tB) звучит с момента segCtx; нас интересует окно звукового времени [ctxFrom, ctxTo)
      var u0 = tA + Math.max(0, ctxFrom - segCtx);
      var u1 = Math.min(tB, tA + (ctxTo - segCtx));
      if (u1 <= u0) return;
      var k = Math.ceil((u0 - g.offset) / T - 1e-9);
      for (; ; k++) {
        var tau = g.offset + k * T;
        if (tau >= u1 - 1e-9) break;
        if (tau < u0 - 1e-9) continue;
        emit(segCtx + (tau - tA), mod(k - g.downbeat, g.bpb) === 0);
      }
    }
    var end0 = g.loop && g.loop.on ? g.loop.b : g.duration;
    // первый участок: с учётом отсчёта перед стартом
    beats(g.startCtx - g.preCount, g.startPos - g.preCount, end0, c0, c1);
    if (g.loop && g.loop.on) {
      var L = g.loop.b - g.loop.a;
      if (L < 0.05) return;
      var wrap0 = g.startCtx + (g.loop.b - g.startPos);
      var n = Math.max(0, Math.floor((c0 - wrap0) / L) - 1);
      for (var guard = 0; guard < 100000; guard++, n++) {
        var segCtx = wrap0 + n * L;
        if (segCtx >= c1) break;
        beats(segCtx, g.loop.a, g.loop.b, c0, c1);
      }
    }
  }

  function geometry() {
    return {
      startCtx: S.startCtx,
      startPos: S.startPos,
      preCount: S.preCount,
      loop: { on: S.loopOn, a: S.loopA, b: S.loopB },
      bpm: S.bpm,
      offset: S.offset,
      downbeat: S.downbeat,
      bpb: S.bpb,
      duration: S.duration,
    };
  }

  function playClick(ctx, dest, bufN, bufA, c, accent) {
    var s = ctx.createBufferSource();
    s.buffer = accent ? bufA : bufN;
    s.connect(dest);
    s.start(Math.max(c, ctx.currentTime));
    return s;
  }

  function cancelPending() {
    var now = S.ctx ? S.ctx.currentTime : 0;
    var keep = [];
    for (var i = 0; i < S.pending.length; i++) {
      var p = S.pending[i];
      if (p.c > now) {
        try {
          p.s.stop();
        } catch (e) {}
      } else keep.push(p);
    }
    S.pending = keep;
  }

  function tick() {
    if (!S.playing || !S.ctx) return;
    var now = S.ctx.currentTime;
    if (S.clickOn) {
      var c0 = Math.max(S.scheduledTo, now);
      var c1 = now + 0.5;
      if (c1 > c0) {
        forEachClick(geometry(), c0, c1, function (c, accent) {
          var s = playClick(S.ctx, S.cGain, S.clickBuf, S.clickBufA, c, accent);
          S.pending.push({ s: s, c: c });
        });
        S.scheduledTo = c1;
      }
    } else S.scheduledTo = now + 0.5;
    // забываем отыгравшие щелчки
    if (S.pending.length > 64) S.pending = S.pending.filter(function (p) {
      return p.c > now - 0.2;
    });
  }

  /** После смены темпа, сдвига, громкости метронома: сбрасываем уже заказанные щелчки и заказываем заново */
  function rescheduleClicks() {
    if (!S.playing) return;
    cancelPending();
    S.scheduledTo = S.ctx.currentTime;
    tick();
  }

  function stopSources() {
    [S.srcX, S.srcP].forEach(function (s) {
      if (!s) return;
      s.onended = null;
      try {
        s.stop();
      } catch (e) {}
      try {
        s.disconnect();
      } catch (e2) {}
    });
    S.srcX = S.srcP = null;
    cancelPending();
  }

  function currentPos() {
    if (!S.playing || !S.ctx) return S.pausedPos;
    var u = S.startPos + Math.max(0, S.ctx.currentTime - S.startCtx);
    if (S.loopOn && u >= S.loopB) u = S.loopA + ((u - S.loopA) % (S.loopB - S.loopA));
    return clamp(u, 0, S.duration);
  }

  /**
   * HPSS анализирует только первые 15 минут. Не запускаем короткий слой ударных
   * с искусственно прижатой к последнему сэмплу позицией и не задаём ему loopEnd
   * за пределами собственного AudioBuffer.
   */
  function createPercussionSource(audioContext, destination, when, position) {
    if (!S.perc || !Number.isFinite(position) || position < 0 ||
        position >= S.perc.duration - 1 / S.perc.sampleRate) return null;
    var source = audioContext.createBufferSource();
    source.buffer = S.perc;
    var validLoop = S.loopOn && Number.isFinite(S.loopA) && Number.isFinite(S.loopB) &&
      S.loopA >= 0 && S.loopB > S.loopA && S.loopB <= S.perc.duration;
    if (validLoop) {
      source.loop = true;
      source.loopStart = S.loopA;
      source.loopEnd = S.loopB;
    }
    source.connect(destination);
    source.start(when, position);
    return source;
  }

  function startPlay(pos) {
    var ctx = ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    unmuteIOS();
    stopSources();
    if (pos >= S.duration - 0.05) pos = 0;
    var T = period();
    var pre = 0;
    if (S.countIn && S.clickOn) {
      var k0 = Math.ceil((pos - S.offset) / T - 1e-9) - S.bpb;
      pre = pos - (S.offset + k0 * T);
      if (pre < 0.2) pre += T * S.bpb;
    }
    var t0 = ctx.currentTime + 0.08 + pre;
    var x = ctx.createBufferSource();
    x.buffer = S.buffer;
    x.connect(S.xGain);
    if (S.loopOn) {
      x.loop = true;
      x.loopStart = S.loopA;
      x.loopEnd = S.loopB;
    }
    x.start(t0, pos);
    var p = createPercussionSource(ctx, S.pGain, t0, pos);
    x.onended = function () {
      if (S.srcX === x && !S.loopOn) {
        S.playing = false;
        S.pausedPos = 0;
        S.dirty = true;
        syncUI();
      }
    };
    S.srcX = x;
    S.srcP = p;
    S.startCtx = t0;
    S.startPos = pos;
    S.preCount = pre;
    S.playing = true;
    S.scheduledTo = ctx.currentTime;
    clearInterval(S.timer);
    S.timer = setInterval(tick, 40);
    tick();
    syncUI();
  }

  function pause() {
    if (!S.playing) return;
    S.pausedPos = currentPos();
    S.playing = false;
    clearInterval(S.timer);
    stopSources();
    S.dirty = true;
    syncUI();
  }

  function seek(t) {
    t = clamp(t, 0, Math.max(0, S.duration - 0.05));
    if (S.playing) startPlay(t);
    else {
      S.pausedPos = t;
      S.dirty = true;
    }
  }

  /** На iPhone звук Web Audio глушится переключателем «без звука», если не играет обычный аудиоэлемент */
  var unmuted = false;
  function unmuteIOS() {
    if (unmuted) return;
    unmuted = true;
    try {
      var a = document.createElement('audio');
      a.setAttribute('x-webkit-airplay', 'deny');
      a.preload = 'auto';
      a.loop = true;
      a.src =
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }

  /* ───────── загрузка и разбор ───────── */

  function decode(ab) {
    var ctx = ensureCtx();
    return new Promise(function (resolve, reject) {
      var p = ctx.decodeAudioData(ab, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
  }

  /**
   * Разбор звука в фоновом потоке. getMono() каждый раз отдаёт свежую копию: в поток данные передаются без копирования
   * (после этого у нас их уже нет), а если поток не запустился, запасной путь считает в основном потоке заново.
   */
  function runAnalysis(getMono, sr, onProgress) {
    return new Promise(function (resolve, reject) {
      var worker = null;
      var settled = false;
      var gotAny = false;
      var watchdog = null;
      var workerUrl = null;
      function releaseWorkerUrl() {
        if (!workerUrl) return;
        try {
          URL.revokeObjectURL(workerUrl);
        } catch (e) {}
        workerUrl = null;
      }
      function finish(fn, v) {
        if (settled) return;
        settled = true;
        if (watchdog) clearTimeout(watchdog);
        if (worker) {
          try {
            worker.terminate();
          } catch (e) {}
          worker = null;
        }
        releaseWorkerUrl();
        fn(v);
      }
      function fallback() {
        if (settled) return;
        if (worker) {
          try {
            worker.terminate();
          } catch (e) {}
          worker = null;
        }
        if (watchdog) clearTimeout(watchdog);
        releaseWorkerUrl();
        // запасной путь: считаем в основном потоке (страница на время замрёт)
        setTimeout(function () {
          try {
            finish(resolve, DSP.analyze([getMono()], sr, onProgress));
          } catch (err) {
            finish(reject, err);
          }
        }, 30);
      }
      try {
        var glue =
          'self.onmessage=function(e){try{var d=e.data;var r=TrackDSP.analyze([d.mono],d.sampleRate,function(p){self.postMessage({type:"p",p:p});});' +
          'self.postMessage({type:"done",perc:r.perc,env:{total:r.env.total,drums:r.env.drums,fps:r.env.fps},tempo:r.tempo,duration:r.duration,fs:r.fs},[r.perc.buffer,r.env.total.buffer,r.env.drums.buffer]);}' +
          'catch(err){self.postMessage({type:"err",msg:String(err&&err.message||err)});}};';
        var src = $('dsp-src').textContent + '\n' + glue;
        workerUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        worker = new Worker(workerUrl);
        worker.onmessage = function (e) {
          var m = e.data;
          gotAny = true;
          if (m.type === 'p') onProgress(m.p);
          else if (m.type === 'done') finish(resolve, m);
          else if (m.type === 'err') finish(reject, new Error(m.msg));
        };
        worker.onerror = function () {
          fallback();
        };
        // поток может молча не стартовать (запрет на blob-скрипты): если за 6 секунд не пришло ни одного ответа, считаем сами
        watchdog = setTimeout(function () {
          if (!gotAny) fallback();
        }, 6000);
        var mono = getMono();
        worker.postMessage({ mono: mono, sampleRate: sr }, [mono.buffer]);
      } catch (e) {
        fallback();
      }
    });
  }

  async function loadFile(file, metadata) {
    if (S.busy) return;
    S.busy = true;
    pause();
    $('pick').disabled = true;
    try {
      var metadataTitle = metadata && typeof metadata.title === 'string' ? metadata.title.trim().slice(0, 160) : '';
      var metadataArtist = metadata && typeof metadata.artist === 'string' ? metadata.artist.trim().slice(0, 120) : '';
      var metadataAlbum = metadata && typeof metadata.album === 'string' ? metadata.album.trim().slice(0, 120) : '';
      var fileName = metadataTitle || file.name || 'Трек';
      setStatus('Читаю файл…');
      setProgress(0.02);
      var ab = await file.arrayBuffer();
      file = null;
      setStatus('Декодирую звук…');
      setProgress(0.05);
      var buf;
      try {
        buf = await decode(ab);
      } catch (e) {
        throw new Error('Не удалось открыть этот файл. Попробуй MP3 или WAV.');
      }
      ab = null;
      if (buf.duration < 5) throw new Error('Трек слишком короткий: нужно хотя бы 5 секунд.');
      var chans = [];
      var limit = Math.min(buf.length, Math.floor(MAX_ANALYSE_SEC * buf.sampleRate));
      for (var c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c).subarray(0, limit));
      setStatus('Ищу барабаны и темп…');
      var res = await runAnalysis(function () {
        // Worker transfers this buffer; never detach the AudioBuffer channel used for playback.
        return chans.length === 1 ? Float32Array.from(chans[0]) : DSP.toMono(chans);
      }, buf.sampleRate, function (p) {
        setProgress(0.08 + 0.9 * p);
        setStatus('Ищу барабаны и темп: ' + Math.round(p * 100) + '%');
      });
      var ctx = ensureCtx();
      var pb = ctx.createBuffer(1, res.perc.length, res.fs);
      pb.copyToChannel(res.perc, 0);
      S.buffer = buf;
      S.perc = pb;
      S.env = res.env;
      S.duration = buf.duration;
      S.name = fileName;
      S.pausedPos = 0;
      S.loopOn = false;
      S.loopA = S.loopB = null;
      S.detected = res.tempo;
      if (res.tempo) {
        S.bpm = res.tempo.bpm;
        S.offset = res.tempo.offset;
        S.downbeat = res.tempo.downbeat % S.bpb;
      } else {
        S.bpm = 100;
        S.offset = 0;
        S.downbeat = 0;
      }
      buildOverview();
      $('tool').hidden = false;
      $('trackname').textContent = S.name;
      var long = buf.duration > MAX_ANALYSE_SEC;
      setStatus(
        'Готово: ' + fmtTime(buf.duration) + (metadataArtist ? ' · ' + metadataArtist : '') + (metadataAlbum ? ' · ' + metadataAlbum : '') + (long ? '. Барабаны найдены в первых 15 минутах.' : '') + (res.tempo ? '' : ' Темп найти не удалось, поставь его вручную.'),
        false
      );
      setProgress(null);
      syncUI();
      S.dirty = true;
    } catch (e) {
      setStatus(e && e.message ? e.message : 'Что-то пошло не так. Попробуй другой файл.', true);
      setProgress(null);
    } finally {
      S.busy = false;
      $('pick').disabled = false;
    }
  }

  /* ───────── сетка метронома ───────── */

  /** Сменить темп, оставив на месте ближайшую к текущей позиции долю и её номер в такте */
  function setBpm(newBpm) {
    newBpm = clamp(newBpm, 30, 300);
    var pos = currentPos();
    var T0 = period();
    var k = Math.round((pos - S.offset) / T0);
    var anchor = S.offset + k * T0;
    var q = mod(k - S.downbeat, S.bpb);
    S.bpm = newBpm;
    var T1 = period();
    S.offset = mod(anchor, T1);
    var k1 = Math.round((anchor - S.offset) / T1);
    S.downbeat = mod(k1 - q, S.bpb);
    rescheduleClicks();
    S.dirty = true;
    syncUI();
  }

  function nudgeOffset(ms) {
    S.offset = mod(S.offset + ms / 1000, period());
    rescheduleClicks();
    S.dirty = true;
    syncUI();
  }

  function setBpb(n) {
    var pos = currentPos();
    var k = Math.round((pos - S.offset) / period());
    var q = mod(k - S.downbeat, S.bpb);
    S.bpb = n;
    S.downbeat = mod(k - q, n);
    rescheduleClicks();
    S.dirty = true;
  }

  /* ───────── рисование ───────── */

  var colors = {};
  function readColors() {
    var cs = getComputedStyle(document.documentElement);
    ['--wave', '--drum', '--beat', '--fg', '--band', '--muted'].forEach(function (n) {
      colors[n] = cs.getPropertyValue(n).trim();
    });
  }

  var ov = { total: null, drums: null, w: 0 };
  function buildOverview() {
    var cv = $('overview');
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(10, Math.floor(cv.clientWidth * dpr));
    if (!S.env) return;
    var n = S.env.total.length;
    var tot = new Float32Array(w);
    var dr = new Float32Array(w);
    var max = 1e-6;
    for (var i = 0; i < n; i++) {
      var x = Math.min(w - 1, Math.floor((i / n) * w));
      if (S.env.total[i] > tot[x]) tot[x] = S.env.total[i];
      if (S.env.drums[i] > dr[x]) dr[x] = S.env.drums[i];
      if (S.env.total[i] > max) max = S.env.total[i];
    }
    for (var j = 0; j < w; j++) {
      tot[j] = Math.sqrt(tot[j] / max);
      dr[j] = Math.sqrt(dr[j] / max);
    }
    ov = { total: tot, drums: dr, w: w, max: max };
  }

  function fitCanvas(cv) {
    var dpr = window.devicePixelRatio || 1;
    var w = Math.floor(cv.clientWidth * dpr);
    var h = Math.floor(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      return true;
    }
    return false;
  }

  function drawOverview(pos) {
    var cv = $('overview');
    if (fitCanvas(cv) || ov.w !== cv.width) buildOverview();
    var g = cv.getContext('2d');
    var W = cv.width;
    var H = cv.height;
    g.clearRect(0, 0, W, H);
    if (!ov.total) return;
    var mid = H / 2;
    for (var x = 0; x < W; x++) {
      var hh = ov.total[Math.min(ov.w - 1, x)] * mid * 0.95;
      g.fillStyle = colors['--wave'];
      g.fillRect(x, mid - hh, 1, hh * 2);
      var dd = ov.drums[Math.min(ov.w - 1, x)] * mid * 0.95;
      g.fillStyle = colors['--drum'];
      g.fillRect(x, mid - dd, 1, dd * 2);
    }
    if (S.loopA !== null && S.loopB !== null) {
      g.fillStyle = colors['--beat'];
      g.globalAlpha = 0.18;
      g.fillRect((S.loopA / S.duration) * W, 0, ((S.loopB - S.loopA) / S.duration) * W, H);
      g.globalAlpha = 1;
    } else if (S.loopA !== null) {
      g.fillStyle = colors['--beat'];
      g.fillRect((S.loopA / S.duration) * W - 1, 0, 2, H);
    }
    g.fillStyle = colors['--fg'];
    g.fillRect(Math.round((pos / S.duration) * W) - 1, 0, 3 * (window.devicePixelRatio || 1), H);
  }

  var WINDOW = 6; // секунд в окне
  function drawDetail(pos) {
    var cv = $('detail');
    fitCanvas(cv);
    var g = cv.getContext('2d');
    var W = cv.width;
    var H = cv.height;
    var dpr = window.devicePixelRatio || 1;
    g.clearRect(0, 0, W, H);
    if (!S.env) return;
    var fps = S.env.fps;
    var t0 = pos - WINDOW / 2;
    var pps = W / WINDOW;
    var mid = H * 0.58;
    var max = ov.max || 1;
    for (var x = 0; x < W; x++) {
      var t = t0 + x / pps;
      var i = Math.floor(t * fps);
      if (i < 0 || i >= S.env.total.length) continue;
      var tot = Math.sqrt(S.env.total[i] / max);
      var dr = Math.sqrt(S.env.drums[i] / max);
      var ht = tot * (H * 0.4);
      var hd = dr * (H * 0.4);
      g.fillStyle = colors['--wave'];
      g.fillRect(x, mid - ht, 1, ht * 2);
      g.fillStyle = colors['--drum'];
      g.fillRect(x, mid - hd, 1, hd * 2);
    }
    // доли метронома
    var T = period();
    var k0 = Math.ceil((t0 - S.offset) / T);
    g.font = Math.round(11 * dpr) + 'px system-ui, sans-serif';
    g.textBaseline = 'top';
    for (var k = k0; ; k++) {
      var tau = S.offset + k * T;
      if (tau > t0 + WINDOW) break;
      if (tau < 0 || tau > S.duration) continue;
      var xx = Math.round((tau - t0) * pps);
      var first = mod(k - S.downbeat, S.bpb) === 0;
      g.fillStyle = first ? colors['--drum'] : colors['--beat'];
      g.globalAlpha = first ? 0.9 : 0.6;
      g.fillRect(xx - (first ? dpr : 0), 0, first ? 2 * dpr : dpr, H);
      g.globalAlpha = 1;
      g.fillText(String(mod(k - S.downbeat, S.bpb) + 1), xx + 3 * dpr, 2 * dpr);
    }
    g.fillStyle = colors['--fg'];
    g.fillRect(Math.round(W / 2) - dpr, 0, 2 * dpr, H);
  }

  var lastBeatShown = -1;
  function updateDots(pos) {
    var dots = $('dots').children;
    if (!S.playing || !S.clickOn) {
      if (lastBeatShown !== -2) {
        for (var i = 0; i < dots.length; i++) dots[i].className = '';
        lastBeatShown = -2;
      }
      return;
    }
    var k = Math.floor((pos - S.offset) / period() + 1e-9);
    if (k === lastBeatShown) return;
    lastBeatShown = k;
    var q = mod(k - S.downbeat, S.bpb);
    for (var j = 0; j < dots.length; j++) dots[j].className = j === q ? (q === 0 ? 'on first' : 'on') : '';
  }

  function frame() {
    requestAnimationFrame(frame);
    if (!S.buffer) return;
    var pos = currentPos();
    if (S.playing || S.dirty) {
      drawDetail(pos);
      drawOverview(pos);
      $('tcur').textContent = fmtTime(pos) + ' / ' + fmtTime(S.duration);
      S.dirty = false;
    }
    updateDots(pos);
  }

  /* ───────── интерфейс ───────── */

  function buildDots() {
    var d = $('dots');
    d.innerHTML = '';
    for (var i = 0; i < S.bpb; i++) d.appendChild(document.createElement('i'));
  }

  function syncUI() {
    $('bplay').textContent = S.playing ? 'Пауза' : 'Играть';
    $('bpmval').textContent = S.bpm.toFixed(1);
    var off = Math.round(S.offset * 1000);
    $('offval').textContent = off + ' мс';
    $('mtoggle').setAttribute('aria-checked', String(S.clickOn));
    $('countin').setAttribute('aria-pressed', String(S.countIn));
    var det = S.detected;
    $('detected').textContent = det
      ? 'Найдено автоматически: ' + det.bpm.toFixed(1) + ' уд/мин' + (det.conf < 12 ? ' (уверенность низкая, проверь на слух)' : '') + '. Если щелчки идут вдвое чаще или реже, нажми ×2 или ÷2.'
      : 'Темп не найден. Задай его вручную или нажми «Тап» в такт музыке.';
    var hasLoop = S.loopA !== null && S.loopB !== null && S.loopB - S.loopA >= 0.5;
    $('loopT').disabled = !hasLoop;
    $('loopR').disabled = S.loopA === null && S.loopB === null;
    $('loopT').setAttribute('aria-pressed', String(S.loopOn));
    $('loopInfo').textContent =
      S.loopA === null ? 'Отметь участок и повторяй его' : fmtTime(S.loopA) + (S.loopB !== null ? ' – ' + fmtTime(S.loopB) : ' – …');
    var g = S.solo ? 'solo' : String(S.drum);
    var chips = $('dmodes').children;
    for (var i = 0; i < chips.length; i++) {
      var v = chips[i].getAttribute('data-g');
      chips[i].setAttribute('aria-pressed', String(v === g || (v === '1.8' && !S.solo && Math.abs(S.drum - 1.8) < 0.011) || (v === '0' && !S.solo && S.drum === 0)));
    }
    $('dgain').value = String(Math.round(S.drum * 100));
    $('dval').textContent = S.solo ? 'соло' : Math.round(S.drum * 100) + '%';
    if ($('dots').children.length !== S.bpb) buildDots();
    S.dirty = true;
  }

  var taps = [];
  function tap() {
    var now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2200) taps = [];
    taps.push(now);
    if (taps.length > 8) taps.shift();
    if (taps.length >= 3) {
      var span = taps[taps.length - 1] - taps[0];
      var bpm = (60000 * (taps.length - 1)) / span;
      while (bpm < 80) bpm *= 2;
      while (bpm >= 165) bpm /= 2;
      setBpm(Math.round(bpm * 10) / 10);
    }
  }

  function hereBeat() {
    var pos = currentPos();
    S.offset = mod(pos, period());
    rescheduleClicks();
    syncUI();
  }
  function hereBar() {
    var pos = currentPos();
    var k = Math.round((pos - S.offset) / period());
    S.downbeat = mod(k, S.bpb);
    rescheduleClicks();
    syncUI();
  }

  function setDrum(v, solo) {
    S.drum = v;
    S.solo = !!solo;
    applyGains(false);
    syncUI();
  }

  function bind() {
    window.__nativeAudioReceive = (function () {
  var transfer = null;
  var maxBytes = Number.MAX_SAFE_INTEGER;
  function decodeChunk(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function fail(message) {
    transfer = null;
    setStatus(message, true);
  }
  function showProgress(message) {
    var total = message.total == null ? 0 : message.total;
    if (!Number.isSafeInteger(message.size) ||
        message.size < 0 ||
        message.size > maxBytes ||
        message.size !== transfer.bytes ||
        !Number.isSafeInteger(total) ||
        total < 0 ||
        total > maxBytes ||
        (transfer.size > 0 && total !== transfer.size) ||
        (total > 0 && message.size > total)) {
      fail('Некорректный прогресс импорта аудио.');
      return;
    }
    if (total > 0) {
      setStatus('Импорт аудио: ' + Math.min(100, Math.floor(message.size / total * 100)) + '%');
    } else {
      setStatus('Импорт аудио: ' + (message.size / (1024 * 1024)).toFixed(1) + ' МБ');
    }
  }
  return function (message) {
    if (!message || !message.t) return;
    if (message.t === 'aud-cancel') {
      if (!transfer || message.id === transfer.id) {
        transfer = null;
        setStatus('Выбор файла отменён.');
      }
      return;
    }
    if (message.t === 'aud-error') {
      if (!transfer || message.id === transfer.id) {
        transfer = null;
        setStatus(message.message || 'Не удалось загрузить файл.', true);
      }
      return;
    }
    if (message.t === 'aud-start') {
      if (typeof message.id !== 'string' || !message.id ||
          !Number.isSafeInteger(message.size) || message.size < 0 || message.size > maxBytes) {
        fail('Недопустимый размер аудиофайла.');
        return;
      }
      transfer = {
        id: message.id,
        name: message.name || 'audio-track',
        mime: message.mime || 'audio/mpeg',
        size: message.size,
        chunks: [],
        bytes: 0,
        next: 0
      };
      setStatus('Подготовка аудио к импорту…');
      return;
    }
    if (!transfer || message.id !== transfer.id) return;
    if (message.t === 'aud-chunk') {
      if (message.i !== transfer.next) {
        fail('Нарушен порядок частей аудиофайла.');
        return;
      }
      var part;
      try {
        part = decodeChunk(typeof message.b === 'string' ? message.b : '');
      } catch (error) {
        fail('Повреждена часть аудиофайла.');
        return;
      }
      var nextBytes = transfer.bytes + part.length;
      if (!part.length || !Number.isSafeInteger(nextBytes) || nextBytes > maxBytes ||
          (transfer.size > 0 && nextBytes > transfer.size)) {
        fail('Размер аудиофайла не совпадает.');
        return;
      }
      transfer.chunks.push(part);
      transfer.bytes = nextBytes;
      transfer.next++;
      return;
    }
    if (message.t === 'aud-progress') {
      showProgress(message);
      return;
    }
    if (message.t === 'aud-end') {
      var current = transfer;
      transfer = null;
      var finalSize = message.size;
      if (!Number.isSafeInteger(finalSize) || finalSize <= 0 ||
          finalSize > maxBytes || current.bytes !== finalSize ||
          (current.size > 0 && current.size !== finalSize) ||
          message.i !== current.next) {
        setStatus('Файл передан не полностью.', true);
        return;
      }
      loadFile(new File(current.chunks, current.name, { type: current.mime }), message.metadata);
    }
  };
})();
    $('pick').addEventListener('click', function () {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ t: 'aud-pick' }));
      } else {
        $('file').click();
      }
    });
    $('file').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) loadFile(f);
      e.target.value = '';
    });
    $('bplay').addEventListener('click', function () {
      if (S.playing) pause();
      else startPlay(S.pausedPos);
    });
    $('bback').addEventListener('click', function () {
      seek(currentPos() - 10);
    });
    $('bfwd').addEventListener('click', function () {
      seek(currentPos() + 10);
    });
    var ovEl = $('overview');
    function seekFromEvent(ev) {
      var r = ovEl.getBoundingClientRect();
      seek(((ev.clientX - r.left) / r.width) * S.duration);
    }
    ovEl.addEventListener('pointerdown', function (ev) {
      if (!S.buffer) return;
      ovEl.setPointerCapture(ev.pointerId);
      seekFromEvent(ev);
      ovEl._drag = true;
    });
    ovEl.addEventListener('pointermove', function (ev) {
      if (ovEl._drag && !S.playing) seekFromEvent(ev);
    });
    ovEl.addEventListener('pointerup', function (ev) {
      if (ovEl._drag && S.playing) seekFromEvent(ev);
      ovEl._drag = false;
    });
    $('mtoggle').addEventListener('click', function () {
      S.clickOn = !S.clickOn;
      if (!S.clickOn) cancelPending();
      else rescheduleClicks();
      syncUI();
    });
    $('bpmM1').addEventListener('click', function () {
      setBpm(S.bpm - 1);
    });
    $('bpmP1').addEventListener('click', function () {
      setBpm(S.bpm + 1);
    });
    $('bpmM01').addEventListener('click', function () {
      setBpm(S.bpm - 0.1);
    });
    $('bpmP01').addEventListener('click', function () {
      setBpm(S.bpm + 0.1);
    });
    $('bpmHalf').addEventListener('click', function () {
      setBpm(S.bpm / 2);
    });
    $('bpmDouble').addEventListener('click', function () {
      setBpm(S.bpm * 2);
    });
    $('tap').addEventListener('click', tap);
    $('redetect').addEventListener('click', function () {
      if (!S.detected) return;
      var wasPlaying = S.playing;
      S.bpm = S.detected.bpm;
      S.offset = S.detected.offset;
      S.downbeat = S.detected.downbeat % S.bpb;
      if (wasPlaying) rescheduleClicks();
      syncUI();
    });
    $('offM20').addEventListener('click', function () {
      nudgeOffset(-20);
    });
    $('offM5').addEventListener('click', function () {
      nudgeOffset(-5);
    });
    $('offP5').addEventListener('click', function () {
      nudgeOffset(5);
    });
    $('offP20').addEventListener('click', function () {
      nudgeOffset(20);
    });
    $('hereBeat').addEventListener('click', hereBeat);
    $('hereBar').addEventListener('click', hereBar);
    $('bpb').addEventListener('change', function (e) {
      setBpb(Number(e.target.value));
      buildDots();
      syncUI();
    });
    $('cvol').addEventListener('input', function (e) {
      S.clickVol = Number(e.target.value) / 100;
      applyGains(false);
    });
    $('countin').addEventListener('click', function () {
      S.countIn = !S.countIn;
      syncUI();
    });
    $('loopA').addEventListener('click', function () {
      S.loopA = currentPos();
      if (S.loopB !== null && S.loopB <= S.loopA + 0.4) S.loopB = null;
      S.loopOn = false;
      if (S.playing) startPlay(currentPos());
      syncUI();
    });
    $('loopB').addEventListener('click', function () {
      var p = currentPos();
      if (S.loopA === null) S.loopA = Math.max(0, p - 4);
      if (p <= S.loopA + 0.4) return;
      S.loopB = p;
      S.loopOn = true;
      if (S.playing) startPlay(S.loopA);
      syncUI();
    });
    $('loopT').addEventListener('click', function () {
      S.loopOn = !S.loopOn;
      var p = currentPos();
      if (S.loopOn && (p < S.loopA || p >= S.loopB)) p = S.loopA;
      if (S.playing) startPlay(p);
      else S.pausedPos = p;
      syncUI();
    });
    $('loopR').addEventListener('click', function () {
      var p = currentPos();
      S.loopOn = false;
      S.loopA = S.loopB = null;
      if (S.playing) startPlay(p);
      syncUI();
    });
    $('dmodes').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var v = b.getAttribute('data-g');
      if (v === 'solo') setDrum(1, true);
      else setDrum(Number(v), false);
    });
    $('dgain').addEventListener('input', function (e) {
      setDrum(Number(e.target.value) / 100, false);
    });
    window.addEventListener('resize', function () {
      buildOverview();
      S.dirty = true;
    });
    // перетаскивание файла на страницу (в браузере)
    window.addEventListener('dragover', function (e) {
      e.preventDefault();
    });
    window.addEventListener('drop', function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) loadFile(f);
    });
  }

  /** Оболочка приложения вызывает это при смене светлой/тёмной темы */
  window.__setTheme = function (t) {
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    setTimeout(function () {
      readColors();
      S.dirty = true;
    }, 0);
  };

  /* ───────── проверка без звуковой карты ───────── */

  /** Собирает звук так же, как при проигрывании, но в буфер (для проверок и будущего сохранения файла) */
  function renderOffline(startPos, seconds) {
    var sr = S.buffer.sampleRate;
    var oc = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
    var master = oc.createGain();
    master.gain.value = 0.9;
    master.connect(oc.destination);
    var g = gainsFor();
    var gx = oc.createGain();
    gx.gain.value = g.x;
    var gp = oc.createGain();
    gp.gain.value = g.p;
    var gc = oc.createGain();
    gc.gain.value = g.c;
    gx.connect(master);
    gp.connect(master);
    gc.connect(master);
    var x = oc.createBufferSource();
    x.buffer = S.buffer;
    x.connect(gx);
    if (S.loopOn) {
      x.loop = true;
      x.loopStart = S.loopA;
      x.loopEnd = S.loopB;
    }
    x.start(0, startPos);
    createPercussionSource(oc, gp, 0, startPos);
    var bufs = makeClickBuffers(oc);
    var geo = {
      startCtx: 0,
      startPos: startPos,
      preCount: 0,
      loop: { on: S.loopOn, a: S.loopA, b: S.loopB },
      bpm: S.bpm,
      offset: S.offset,
      downbeat: S.downbeat,
      bpb: S.bpb,
      duration: S.duration,
    };
    var times = [];
    if (S.clickOn)
      forEachClick(geo, 0, seconds, function (c, accent) {
        playClick(oc, gc, bufs.normal, bufs.accent, c, accent);
        times.push({ c: c, accent: accent });
      });
    return oc.startRendering().then(function (out) {
      return { buffer: out, clicks: times };
    });
  }

  window.TrackApp = { S: S, renderOffline: renderOffline, forEachClick: forEachClick, loadFile: loadFile, setBpm: setBpm, startPlay: startPlay, pause: pause, currentPos: currentPos };

  readColors();
  buildDots();
  bind();
  syncUI();
  requestAnimationFrame(frame);
})();
