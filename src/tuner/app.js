/* Тюнер: микрофон, определение ноты, стрелка, эталонные звуки. Алгоритм высоты — в pitch.js. */
(function () {
  'use strict';

  var RU_S = ['До', 'До♯', 'Ре', 'Ре♯', 'Ми', 'Фа', 'Фа♯', 'Соль', 'Соль♯', 'Ля', 'Ля♯', 'Си'];
  var EN_S = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  var RU_F = ['До', 'Ре♭', 'Ре', 'Ми♭', 'Ми', 'Фа', 'Соль♭', 'Соль', 'Ля♭', 'Ля', 'Си♭', 'Си'];
  var EN_F = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

  // Струны от самой низкой к самой высокой, в номерах MIDI (Ля первой октавы = 69)
  var TUNINGS = {
    gt: [
      { name: 'Стандартный: Ми Ля Ре Соль Си Ми', midi: [40, 45, 50, 55, 59, 64], flats: false },
      { name: 'Drop D: Ре Ля Ре Соль Си Ми', midi: [38, 45, 50, 55, 59, 64], flats: false },
      { name: 'Полтона ниже: Ми♭ Ля♭ Ре♭ Соль♭ Си♭ Ми♭', midi: [39, 44, 49, 54, 58, 63], flats: true },
    ],
    bs: [
      { name: '4 струны: Ми Ля Ре Соль', midi: [28, 33, 38, 43], flats: false },
      { name: '5 струн: Си Ми Ля Ре Соль', midi: [23, 28, 33, 38, 43], flats: false },
      { name: 'Drop D: Ре Ля Ре Соль', midi: [26, 33, 38, 43], flats: false },
    ],
  };

  var $ = function (id) {
    return document.getElementById(id);
  };
  var S = { inst: 'gt', tun: { gt: 0, bs: 0 }, chromatic: false, a4: 440, locked: null, done: {}, running: false, requesting: false };
  var micSession = window.TunerMicSession.create();
  var ctx = null;
  var stream = null;
  var analyser = null;
  var buf = null;
  var timer = null;
  var tone = null;
  var ignoreUntil = 0;
  var hist = [];
  var lastIdx = -2;
  var lastValid = 0;
  var okRun = 0;
  var needleCur = 0;
  var needleTarget = 0;
  var raf = 0;

  function save() {
    try {
      localStorage.setItem('mm.tuner', JSON.stringify({ inst: S.inst, tun: S.tun, chromatic: S.chromatic, a4: S.a4 }));
    } catch (e) {
      /* хранилище недоступно: настройки не запоминаем */
    }
  }
  function load() {
    try {
      var j = JSON.parse(localStorage.getItem('mm.tuner') || 'null');
      if (!j) return;
      if (j.inst === 'gt' || j.inst === 'bs') S.inst = j.inst;
      if (j.tun && typeof j.tun.gt === 'number' && typeof j.tun.bs === 'number') S.tun = j.tun;
      S.chromatic = !!j.chromatic;
      if (typeof j.a4 === 'number' && j.a4 >= 400 && j.a4 <= 480) S.a4 = Math.round(j.a4);
    } catch (e) {
      /* пустое хранилище */
    }
  }

  var tuning = function () {
    var list = TUNINGS[S.inst];
    return list[Math.min(S.tun[S.inst], list.length - 1)];
  };
  var freqOf = function (m) {
    return S.a4 * Math.pow(2, (m - 69) / 12);
  };
  function noteName(m, flats) {
    var k = ((m % 12) + 12) % 12;
    var oct = Math.floor(m / 12) - 1;
    return { ru: (flats ? RU_F : RU_S)[k], en: (flats ? EN_F : EN_S)[k] + oct };
  }

  // ---------------------------------------------------------------------------------------------------------
  // Вид
  // ---------------------------------------------------------------------------------------------------------

  function P(a, r) {
    var t = (a * Math.PI) / 180;
    return [150 + r * Math.sin(t), 150 - r * Math.cos(t)];
  }
  function drawGauge() {
    var g = '';
    var z0 = P(-7, 90);
    var z1 = P(-7, 112);
    var z2 = P(7, 112);
    var z3 = P(7, 90);
    g += '<path class="zone" d="M' + z0 + 'L' + z1 + 'A112 112 0 0 1 ' + z2 + 'L' + z3 + 'A90 90 0 0 0 ' + z0 + 'Z"/>';
    for (var c = -50; c <= 50; c += 10) {
      var a = (c / 50) * 70;
      var mid = c === 0;
      var p1 = P(a, mid ? 88 : 98);
      var p2 = P(a, 108);
      g += '<line class="tick' + (mid ? ' mid' : '') + '" x1="' + p1[0].toFixed(1) + '" y1="' + p1[1].toFixed(1) + '" x2="' + p2[0].toFixed(1) + '" y2="' + p2[1].toFixed(1) + '"/>';
    }
    $('ticks').innerHTML = g;
  }

  function setNeedle(deg) {
    $('needle').setAttribute('transform', 'rotate(' + deg.toFixed(2) + ' 150 150)');
  }
  function animate() {
    raf = 0;
    needleCur += (needleTarget - needleCur) * 0.3;
    setNeedle(needleCur);
    if (Math.abs(needleTarget - needleCur) > 0.05) raf = requestAnimationFrame(animate);
  }
  function aim(cents, active) {
    var c = Math.max(-55, Math.min(55, cents));
    needleTarget = (c / 50) * 70;
    $('needle').style.opacity = active ? '1' : '0.25';
    if (!raf) raf = requestAnimationFrame(animate);
  }

  function verdict(text, cls) {
    var v = $('verdict');
    v.textContent = text;
    v.className = cls || '';
  }
  function setStatus(text, isErr) {
    var s = $('status');
    s.hidden = !text;
    s.textContent = text || '';
    s.className = 'small' + (isErr ? ' err' : '');
  }

  function renderStrings() {
    var t = tuning();
    var n = t.midi.length;
    var html = '';
    for (var i = 0; i < n; i++) {
      var nm = noteName(t.midi[i], t.flats);
      var cls = (S.locked === i ? ' locked' : '') + (S.done[S.inst + S.tun[S.inst] + ':' + i] ? ' done' : '');
      html +=
        '<button type="button" data-i="' + i + '" class="' + cls.trim() + '" aria-label="Струна ' + (n - i) + ', ' + nm.ru + ', нажми, чтобы услышать ноту">' +
        '<b>' + nm.ru + '</b><span>' + (n - i) + ' · ' + nm.en + '</span></button>';
    }
    $('strings').innerHTML = html;
    $('auto').hidden = S.locked === null;
  }
  function markNear(idx) {
    var bs = $('strings').children;
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('near', i === idx);
  }

  function renderTop() {
    $('inst-gt').setAttribute('aria-pressed', String(S.inst === 'gt'));
    $('inst-bs').setAttribute('aria-pressed', String(S.inst === 'bs'));
    var sel = $('tuning');
    var list = TUNINGS[S.inst];
    var html = '';
    for (var i = 0; i < list.length; i++) html += '<option value="' + i + '">' + list[i].name + '</option>';
    sel.innerHTML = html;
    sel.value = String(S.tun[S.inst]);
    $('chromatic').setAttribute('aria-checked', String(S.chromatic));
    $('a4').textContent = S.a4 + ' Гц';
    renderStrings();
    idle();
  }

  function idle() {
    $('note').textContent = '—';
    $('cents').innerHTML = '&nbsp;';
    $('hz').innerHTML = '&nbsp;';
    aim(0, false);
    markNear(-1);
    hist = [];
    okRun = 0;
    lastIdx = -2;
    verdict(S.running ? (S.chromatic ? 'Сыграй любую ноту' : S.locked !== null ? 'Сыграй выбранную струну' : 'Сыграй открытую струну') : 'Нажми «Включить микрофон»');
  }

  // ---------------------------------------------------------------------------------------------------------
  // Показания
  // ---------------------------------------------------------------------------------------------------------

  function median(a) {
    var b = a.slice().sort(function (x, y) {
      return x - y;
    });
    return b[Math.floor(b.length / 2)];
  }

  function centWord(n) {
    var a = n % 100;
    var b = n % 10;
    return a >= 11 && a <= 14 ? 'центов' : b === 1 ? 'цент' : b >= 2 && b <= 4 ? 'цента' : 'центов';
  }

  function show(freq) {
    var t = tuning();
    var idx = -1;
    var cents;
    var nm;
    if (S.chromatic) {
      var mf = 69 + 12 * Math.log2(freq / S.a4);
      var m = Math.round(mf);
      cents = (mf - m) * 100;
      nm = noteName(m, false);
    } else {
      if (S.locked !== null) idx = S.locked;
      else {
        var best = 1e9;
        for (var i = 0; i < t.midi.length; i++) {
          var d = Math.abs(Math.log2(freq / freqOf(t.midi[i])));
          if (d < best) {
            best = d;
            idx = i;
          }
        }
      }
      cents = 1200 * Math.log2(freq / freqOf(t.midi[idx]));
      nm = noteName(t.midi[idx], t.flats);
    }
    if (idx !== lastIdx) {
      hist = [];
      okRun = 0;
      lastIdx = idx;
    }
    hist.push(cents);
    if (hist.length > 5) hist.shift();
    var c = median(hist);
    $('note').innerHTML = nm.ru + '<small>' + nm.en + '</small>';
    var rc = Math.round(c);
    $('cents').textContent = (rc > 0 ? '+' : rc < 0 ? '−' : '') + Math.abs(rc) + ' ' + centWord(Math.abs(rc));
    $('hz').textContent = freq.toFixed(1) + ' Гц';
    aim(c, true);
    markNear(idx);
    if (!S.chromatic && S.locked !== null && Math.abs(c) > 300) {
      verdict('Это другая струна. Сыграй «' + nm.ru + '»', 'err');
      okRun = 0;
      return;
    }
    if (Math.abs(c) <= 5) {
      verdict('Строй ✓', 'ok');
      okRun++;
      if (okRun >= 6 && idx >= 0) {
        var key = S.inst + S.tun[S.inst] + ':' + idx;
        if (!S.done[key]) {
          S.done[key] = true;
          var b = $('strings').children[idx];
          if (b) b.classList.add('done');
        }
      }
    } else {
      okRun = 0;
      verdict(c < 0 ? 'Низко: подтяни струну' : 'Высоко: ослабь струну', 'err');
    }
  }

  function range() {
    var t = tuning();
    var lo = freqOf(t.midi[0]);
    var hi = freqOf(t.midi[t.midi.length - 1]);
    if (S.chromatic) return S.inst === 'bs' ? [24, 600] : [60, 1400];
    return [lo * 0.75, hi * 2.2];
  }

  function tick() {
    if (!analyser) return;
    analyser.getFloatTimeDomainData(buf);
    var now = performance.now();
    var level = 0;
    // индикатор громкости: от −60 до −10 дБ
    var e = 0;
    for (var i = 0; i < buf.length; i += 4) e += buf[i] * buf[i];
    var rms = Math.sqrt(e / (buf.length / 4));
    level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-9) + 60) / 50));
    $('lvl').style.width = (level * 100).toFixed(0) + '%';
    if (now < ignoreUntil) return; // звучит эталон: микрофон слышит динамик
    var r = window.Pitch.detect(buf, ctx.sampleRate, range()[0], range()[1]);
    window.__lastReading = r;
    if (r.freq > 0 && r.clarity >= 0.85) {
      lastValid = now;
      show(r.freq);
    } else if (now - lastValid > 700 && lastIdx !== -2) {
      idle();
    }
  }

  // ---------------------------------------------------------------------------------------------------------
  // Микрофон
  // ---------------------------------------------------------------------------------------------------------

  function ensureCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    }
    return ctx.resume ? ctx.resume() : Promise.resolve();
  }

  function stopMic() {
    if (timer) clearInterval(timer);
    timer = null;
    /* Инвалидация выполняется даже во время системного диалога разрешения. */
    micSession.stop();
    stream = null;
    analyser = null;
    buf = null;
    S.requesting = false;
    S.running = false;
    $('mic').disabled = false;
    $('mic').textContent = 'Включить микрофон';
    $('mic').classList.add('primary');
    $('lvl').style.width = '0';
    idle();
  }

  function microphoneError(err) {
    var name = err && err.name;
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      setStatus('Нет доступа к микрофону. Разреши его для приложения в настройках телефона и нажми кнопку ещё раз.', true);
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      setStatus('Микрофон не найден.', true);
    } else {
      setStatus('Не удалось включить микрофон' + (err && err.message ? ': ' + err.message : '.'), true);
    }
  }

  function startMic() {
    if (micSession.isStarting() || micSession.isActive()) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus('Микрофон здесь недоступен: система или окно не разрешают доступ к нему.', true);
      return;
    }

    S.requesting = true;
    $('mic').disabled = true;
    $('mic').textContent = 'Запрашиваю доступ…';
    setStatus('Запрашиваю доступ к микрофону…', false);

    micSession.start(
      function () {
        return ensureCtx().then(function () {
          /* Не открываем системный запрос, если вкладка уже потеряла фокус. */
          if (!micSession.isStarting()) return null;
          return navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
          });
        });
      },
      function (s) {
        stream = s;
        try {
          var src = ctx.createMediaStreamSource(s);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 8192;
          analyser.smoothingTimeConstant = 0;
          src.connect(analyser);
          buf = new Float32Array(analyser.fftSize);
        } catch (error) {
          stream = null;
          analyser = null;
          buf = null;
          throw error;
        }

        S.requesting = false;
        S.running = true;
        $('mic').disabled = false;
        setStatus('', false);
        $('mic').textContent = 'Выключить микрофон';
        $('mic').classList.remove('primary');
        idle();
        timer = setInterval(tick, 50);

        if (typeof s.getAudioTracks === 'function') {
          s.getAudioTracks().forEach(function (track) {
            if (typeof track.addEventListener === 'function') {
              track.addEventListener('ended', function () {
                if (stream === s) {
                  stopMic();
                  setStatus('Система отключила микрофон. Нажми кнопку, чтобы подключить его снова.', true);
                }
              }, { once: true });
            }
          });
        }
      },
      function (err) {
        S.requesting = false;
        S.running = false;
        $('mic').disabled = false;
        $('mic').textContent = 'Включить микрофон';
        $('mic').classList.add('primary');
        microphoneError(err);
      },
    );
  }

  // ---------------------------------------------------------------------------------------------------------
  // Эталонный звук
  // ---------------------------------------------------------------------------------------------------------

  function stopTone() {
    if (!tone) return;
    try {
      tone.g.gain.cancelScheduledValues(ctx.currentTime);
      tone.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
      tone.oscs.forEach(function (o) {
        o.stop(ctx.currentTime + 0.2);
      });
    } catch (e) {
      /* звук уже закончился */
    }
    tone = null;
  }

  function playTone(freq, idx) {
    var same = tone && tone.idx === idx;
    stopTone();
    ignoreUntil = performance.now() + 400;
    if (same) return;
    ensureCtx().then(function () {
      var t = ctx.currentTime;
      var g = ctx.createGain();
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.04);
      g.gain.setValueAtTime(0.3, t + 2.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      // динамики телефона почти не воспроизводят низкие ноты: для них усиливаем верхние гармоники, высота слышна по ним
      var low = freq < 130;
      var amps = low ? [0.45, 1, 0.8, 0.5, 0.3] : [1, 0.3, 0.1];
      var oscs = [];
      for (var h = 0; h < amps.length; h++) {
        var o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq * (h + 1);
        var gh = ctx.createGain();
        gh.gain.value = amps[h] / (low ? 2.2 : 1.4);
        o.connect(gh);
        gh.connect(g);
        o.start(t);
        o.stop(t + 3.3);
        oscs.push(o);
      }
      tone = { g: g, oscs: oscs, idx: idx };
      ignoreUntil = performance.now() + 3600;
      setTimeout(function () {
        if (tone && tone.g === g) tone = null;
      }, 3400);
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // События
  // ---------------------------------------------------------------------------------------------------------

  function pickInst(i) {
    if (S.inst === i) return;
    S.inst = i;
    S.locked = null;
    save();
    renderTop();
  }

  function init() {
    load();
    drawGauge();
    renderTop();
    $('inst-gt').onclick = function () {
      pickInst('gt');
    };
    $('inst-bs').onclick = function () {
      pickInst('bs');
    };
    $('tuning').onchange = function () {
      S.tun[S.inst] = Number($('tuning').value);
      S.locked = null;
      save();
      renderTop();
    };
    $('chromatic').onclick = function () {
      S.chromatic = !S.chromatic;
      S.locked = null;
      save();
      renderTop();
    };
    $('mic').onclick = function () {
      if (S.running) stopMic();
      else startMic();
    };
    $('auto').onclick = function () {
      S.locked = null;
      renderStrings();
      idle();
    };
    $('strings').onclick = function (ev) {
      var b = ev.target.closest ? ev.target.closest('button') : null;
      if (!b) return;
      var i = Number(b.getAttribute('data-i'));
      if (S.chromatic) {
        S.chromatic = false;
        $('chromatic').setAttribute('aria-checked', 'false');
        save();
      }
      S.locked = i;
      renderStrings();
      lastIdx = -2;
      playTone(freqOf(tuning().midi[i]), i);
      verdict('Звучит эталон: ' + noteName(tuning().midi[i], tuning().flats).ru);
    };
    function a4(d) {
      S.a4 = Math.max(430, Math.min(450, S.a4 + d));
      $('a4').textContent = S.a4 + ' Гц';
      save();
    }
    $('a-dn').onclick = function () {
      a4(-1);
    };
    $('a-up').onclick = function () {
      a4(1);
    };
  }

  window.__setTheme = function (t) {
    document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
  };
  window.TunerApp = {
    /** Ушли с экрана: выключить микрофон и звук */
    pause: function () {
      stopTone();
      /* Отменяем и pending getUserMedia, иначе разрешение может прийти уже после ухода со вкладки. */
      stopMic();
    },
    state: S,
  };
  init();
})();
