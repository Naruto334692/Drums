/* Страница «Студия»: запись голоса, дорожки, микс, мастеринг, экспорт WAV.
   Звуковые расчёты делает движок (window.StudioEngine, исходники src/studio/dsp.ts и gen.ts). */
(function () {
  'use strict';
  var E = window.StudioEngine;
  var RATE = E.RATE;
  var MAX_PROJECT_SECONDS = Math.floor(Number.MAX_SAFE_INTEGER / RATE);
  var MAX_TRACKS = 64;
  var PEAK_PER = Math.round(RATE / 40);
  var $ = function (id) { return document.getElementById(id); };
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

  // The studio shell is already present in HTML. Keep startup-only device and
  // IndexedDB reads out of the first interactive frame on slower phones.
  function scheduleNonCriticalStartup(task, timeoutMs) {
    var timeout = Number.isFinite(timeoutMs) ? Math.max(250, timeoutMs) : 1400;
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(task, { timeout: timeout });
    } else {
      window.setTimeout(task, Math.min(timeout, 700));
    }
  }

  var KINDS = {
    voice: { label: 'Голос',       color: '#fcee0a' },   // желтый неон
    inst:  { label: 'Инструмент',  color: '#a8ff00' },   // лайм неон
    drums: { label: 'Барабаны',    color: '#00f5ff' },   // голубой неон
    sound: { label: 'Звук',        color: '#ff00e5' },   // пурпурный неон
    file:  { label: 'Файл',        color: '#c8c4a0' },   // нейтральный
  };
  var SOUND_NOTE = { sub: 40, bass: 40, stab: 57, pluck: 64 };
  var STEP_PRESETS = [
    ['Каждая доля', 'x---x---x---x---'],
    ['2 и 4', '----x-------x---'],
    ['Восьмые', 'x-x-x-x-x-x-x-x-'],
    ['Шестнадцатые', 'xxxxxxxxxxxxxxxx'],
    ['Синкопа', 'x--x--x---x--x--'],
    ['Очистить', '----------------'],
  ];

  var S = {
    bpm: 100, metro: true, countIn: true, latency: 0,
    tracks: [], nextId: 1, ver: 1, fxPresets: [],
    pos: 0, playing: false, t0: 0, src: null, metroSrc: null,
    mix: null, master: null, listen: 'mix',
    settings: Object.assign({}, E.MASTER_PRESETS[0].s), preset: 'std',
    panel: null, rec: null, preview: null, mixTimer: 0, saveTimer: 0, raf: 0, busy: false,
  };
  var ctx = null;
  var outGain = null;
  var meterL = null, meterR = null, meterDataL = null, meterDataR = null;
  var specNode = null, specData = null;        // спектральный анализатор
  var tapTimes = [];                           // тэп-темп
  var masterVolDb = 0;                         // громкость мастер-шины, дБ
  var workletReady = false;
  var voiceInput = { deviceId: '', gainDb: 0, monitor: false, noiseSuppression: false, echoCancellation: false, autoGainControl: false };

  // Последние три состояния проекта. PCM-буферы не копируются: редактирование неразрушающее.
  var undoStack = [], redoStack = [], historyLast = null, historyTimer = 0, historyApplying = false;
  function historySnapshot() {
    return { bpm:S.bpm, metro:S.metro, countIn:S.countIn, latency:S.latency,
      settings:Object.assign({},S.settings), preset:S.preset, nextId:S.nextId,
      tracks:S.tracks.map(function(t){ var c=Object.assign({},t); if(t.params){c.params=Object.assign({},t.params);if(Array.isArray(t.params.notes))c.params.notes=t.params.notes.map(function(n){return Object.assign({},n);});} if(t.fx)c.fx=Object.assign({},t.fx); if(t.automation)c.automation={gain:E.normalizeAutomationPoints(t.automation.gain,-40,6),pan:E.normalizeAutomationPoints(t.automation.pan,-1,1),delay:E.normalizeAutomationPoints(t.automation.delay,0,100),reverb:E.normalizeAutomationPoints(t.automation.reverb,0,100),low:E.normalizeAutomationPoints(t.automation.low,-12,12),mid:E.normalizeAutomationPoints(t.automation.mid,-12,12),high:E.normalizeAutomationPoints(t.automation.high,-12,12),comp:E.normalizeAutomationPoints(t.automation.comp,0,100)}; return c; }) };
  }
  function historyKey(s) {
    return JSON.stringify({bpm:s.bpm,metro:s.metro,countIn:s.countIn,latency:s.latency,settings:s.settings,preset:s.preset,
      tracks:s.tracks.map(function(t){return {id:t.id,kind:t.kind,name:t.name,gainDb:t.gainDb,pan:t.pan,mute:t.mute,solo:t.solo,offset:t.offset,sourceLength:t.L?t.L.length:(t.unit?t.unit.length:0),rightLength:t.R?t.R.length:0,fadeInMs:t.fadeInMs||0,fadeOutMs:t.fadeOutMs||0,fadeInCurve:Number.isFinite(t.fadeInCurve)?t.fadeInCurve:50,fadeOutCurve:Number.isFinite(t.fadeOutCurve)?t.fadeOutCurve:50,crossfadeMs:t.crossfadeMs||100,crossfadePeerId:t.crossfadePeerId||0,sourceId:t.L?audioSourceId(t):undefined,segmentStartSample:t.L?clipSegmentStartSample(t):undefined,segmentEndSample:t.L?clipSegmentEndSample(t):undefined,trimStartSample:t.L?clipStartSample(t):undefined,trimEndSample:t.L?clipEndSample(t):undefined,params:t.params,fx:t.fx,automation:t.automation,repeats:t.repeats,clean:t.clean};})});
  }
  function historyButtons() {
    ['undo1','undo2','undo3'].forEach(function(id,i){$(id).disabled=undoStack.length<i+1;});
    ['redo1','redo2','redo3'].forEach(function(id,i){$(id).disabled=redoStack.length<i+1;});
  }
  function recordHistory() {
    if(historyApplying)return;
    var now=historySnapshot();
    if(!historyLast){historyLast=now;historyButtons();return;}
    if(historyKey(now)!==historyKey(historyLast)){
      if(!historyTimer){undoStack.push(historyLast);if(undoStack.length>3)undoStack.shift();redoStack=[];}
      historyLast=now;clearTimeout(historyTimer);historyTimer=setTimeout(function(){historyTimer=0;},450);
    }
    historyButtons();
  }
  function applyHistoryState(s) {
    historyApplying=true;
    S.bpm=s.bpm;S.metro=s.metro;S.countIn=s.countIn;S.latency=s.latency;
    S.settings=Object.assign({},s.settings);S.preset=s.preset;S.nextId=s.nextId;
    trackAudioCache.clear();
    S.tracks=s.tracks.map(function(t){var c=Object.assign({},t);if(t.params){c.params=Object.assign({},t.params);if(Array.isArray(t.params.notes))c.params.notes=t.params.notes.map(function(n){return Object.assign({},n);});}if(t.fx)c.fx=Object.assign({},t.fx);c.automation={gain:E.normalizeAutomationPoints(t.automation&&t.automation.gain,-40,6),pan:E.normalizeAutomationPoints(t.automation&&t.automation.pan,-1,1),delay:E.normalizeAutomationPoints(t.automation&&t.automation.delay,0,100),reverb:E.normalizeAutomationPoints(t.automation&&t.automation.reverb,0,100),low:E.normalizeAutomationPoints(t.automation&&t.automation.low,-12,12),mid:E.normalizeAutomationPoints(t.automation&&t.automation.mid,-12,12),high:E.normalizeAutomationPoints(t.automation&&t.automation.high,-12,12),comp:E.normalizeAutomationPoints(t.automation&&t.automation.comp,0,100)};if(c.L)pendingAudio[String(c.id)]=true;return c;});
    $('bpm').value=S.bpm;$('lat').value=S.latency;
    $('metro').setAttribute('aria-pressed',String(S.metro));$('countin').setAttribute('aria-pressed',String(S.countIn));
    renderMasterControls();historyLast=historySnapshot();changed(true);historyApplying=false;
    historyLast=historySnapshot();historyButtons();status('История проекта восстановлена.');
  }
  function undoSteps(count) {
    clearTimeout(historyTimer);historyTimer=0;if(undoStack.length<count)return;
    var current=historySnapshot(),target=null;
    for(var i=0;i<count;i++){target=undoStack.pop();redoStack.push(current);current=target;}
    if(redoStack.length>3)redoStack=redoStack.slice(-3);applyHistoryState(target);
  }
  function redoSteps(count) {
    clearTimeout(historyTimer);historyTimer=0;if(redoStack.length<count)return;
    var current=historySnapshot(),target=null;
    for(var i=0;i<count;i++){target=redoStack.pop();undoStack.push(current);current=target;}
    if(undoStack.length>3)undoStack=undoStack.slice(-3);applyHistoryState(target);
  }

  // ---------------------------------------------------------------------------------------------- мелочи
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) for (var k in props) {
      var v = props[k];
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    var add = function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) { c.forEach(add); return; }
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    };
    for (var i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  }
  function fmt(sec) {
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function fmtInt(sec) {
    var m = Math.floor(sec / 60), s = Math.round(sec - m * 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function status(msg, err) {
    var el = $('status');
    el.textContent = msg || '';
    el.className = err ? 'err' : '';
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function noteLabel(m) { return E.NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }
  function post(msg) {
    try { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) { /* нет моста */ }
  }

  function ensureCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      try { ctx = new AC({ sampleRate: RATE }); } catch (e) { ctx = new AC(); }
      outGain = ctx.createGain();
      outGain.gain.value = E.fromDb(masterVolDb);
      // Разделяем стереосигнал на два анализатора и собираем его обратно без изменения аудио.
      var splitter = ctx.createChannelSplitter(2);
      var merger = ctx.createChannelMerger(2);
      meterL = ctx.createAnalyser();
      meterR = ctx.createAnalyser();
      meterL.fftSize = meterR.fftSize = 1024;
      meterL.smoothingTimeConstant = meterR.smoothingTimeConstant = 0;
      meterDataL = new Float32Array(meterL.fftSize);
      meterDataR = new Float32Array(meterR.fftSize);
      outGain.connect(splitter);
      splitter.connect(meterL, 0);
      splitter.connect(meterR, 1);
      meterL.connect(merger, 0, 0);
      meterR.connect(merger, 0, 1);
      merger.connect(ctx.destination);
      // спектральный анализатор (стерео сумма) для визуализации
      specNode = ctx.createAnalyser();
      specNode.fftSize = 2048;
      specNode.smoothingTimeConstant = 0.72;
      specData = new Float32Array(specNode.frequencyBinCount);
      outGain.connect(specNode);
      // задержка по умолчанию — оценка самого браузера, если он её сообщает; подстроить можно вручную
      if (!S.latencySet) {
        var est = Math.round(1000 * ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)));
        if (est > 0) { S.latency = Math.min(500, est); $('lat').value = S.latency; }
      }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function makeBuf(L, R) {
    var b;
    try { b = new AudioBuffer({ length: L.length, numberOfChannels: 2, sampleRate: RATE }); }
    catch (e) { b = ensureCtx().createBuffer(2, L.length, RATE); }
    b.copyToChannel(L, 0);
    b.copyToChannel(R, 1);
    return b;
  }
  function monoBuf(x) {
    var b = ensureCtx().createBuffer(1, Math.max(1, x.length), RATE);
    b.copyToChannel(x, 0);
    return b;
  }

  // ---------------------------------------------------------------------------------------------- дорожки
  function genKind(t) { return t.kind === 'inst' || t.kind === 'drums' || t.kind === 'sound'; }
  function unitSec(t) { return t.unit ? t.unit.length / RATE : 0; }
  function effectTailSec(t) {
    var fx = t.fx || {}, tail = 0;
    var automation = t.automation || {};
    var hasDelay = fx.delayMix > 0 || (automation.delay || []).some(function (p) { return p.value > 0; });
    var hasReverb = fx.reverb > 0 || (automation.reverb || []).some(function (p) { return p.value > 0; });
    if (hasDelay) {
      var fb = clamp(fx.delayFeedback || 0, 0, 80) / 100;
      var echoes = fb > 0.001 ? Math.min(12, Math.ceil(Math.log(0.001) / Math.log(fb))) : 1;
      tail += Math.min(8, clamp(fx.delayTimeMs || 260, 40, 700) * echoes / 1000);
    }
    if (hasReverb) tail += 2.5;
    return tail;
  }
  function audioSourceId(t) {
    return t && Number.isSafeInteger(t.sourceId) && t.sourceId > 0 ? t.sourceId : (t ? t.id : 0);
  }
  function audioStorageKey(t) {
    return 'a:' + audioSourceId(t);
  }
  function clipSegmentStartSample(t) {
    if (!t || !t.L) return 0;
    var value = Number(t.segmentStartSample);
    return Number.isSafeInteger(value) && value >= 0 && value < t.L.length ? value : 0;
  }
  function clipSegmentEndSample(t) {
    if (!t || !t.L) return 0;
    var start = clipSegmentStartSample(t);
    var value = Number(t.segmentEndSample);
    return Number.isSafeInteger(value) && value > start && value <= t.L.length ? value : t.L.length;
  }
  function clipStartSample(t) {
    if (!t || !t.L) return 0;
    var segmentStart = clipSegmentStartSample(t), segmentEnd = clipSegmentEndSample(t);
    var value = Number(t.trimStartSample);
    return Number.isSafeInteger(value) && value >= segmentStart && value < segmentEnd ? value : segmentStart;
  }
  function clipEndSample(t) {
    if (!t || !t.L) return 0;
    var segmentEnd = clipSegmentEndSample(t), start = clipStartSample(t);
    var value = Number(t.trimEndSample);
    return Number.isSafeInteger(value) && value > start && value <= segmentEnd ? value : segmentEnd;
  }
  function clipLengthSamples(t) {
    return Math.max(0, clipEndSample(t) - clipStartSample(t));
  }
  function trackStartSec(t) {
    return t.offset / 1000 + clipStartSample(t) / RATE;
  }
  function setClipRegion(t, startSample, endSample) {
    var region = E.normalizeClipRegion(t.L.length, startSample, endSample, RATE, 20,
      clipSegmentStartSample(t), clipSegmentEndSample(t));
    t.trimStartSample = region.startSample;
    t.trimEndSample = region.endSample;
    return region;
  }
  function trackDur(t) {
    var fx = t.fx || {};
    var baseSamples = genKind(t)
      ? (t.unit ? t.unit.length : 0) * (t.repeats || 1)
      : clipLengthSamples(t);
    var pitchSemitones = fx.pitchSemitones || 0;
    var pitchedSamples = E.pitchShiftLength(baseSamples, pitchSemitones);
    var base = pitchedSamples / RATE;
    return base + effectTailSec(t);
  }
  function trackEnd(t) { return trackStartSec(t) + trackDur(t); }
  function projDur() {
    var m = 4;
    S.tracks.forEach(function (t) {
      m = Math.max(m, trackEnd(t));
      // Оставляем на таймлайне место под скрытый хвост исходника, чтобы его можно было вернуть.
      if (t.L) m = Math.max(m, t.offset / 1000 + clipSegmentEndSample(t) / RATE);
    });
    return Math.ceil(m * 10) / 10;
  }
  function clampRepeats(t) {
    var u = unitSec(t);
    if (u > 0) t.repeats = clamp(Math.round(t.repeats || 1), 1, Math.max(1, Math.floor(MAX_PROJECT_SECONDS / u)));
  }
  function defaultRepeats(u) {
    var target = Math.max(16, S.tracks.length ? projDur() : 0);
    return Math.max(1, Math.ceil(target / u));
  }
  function renderUnit(t) {
    var p = t.params, u;
    if (t.kind === 'inst') u = E.renderInstrument(p.inst, p.n, S.bpm, p.timbre || 'piano');
    else if (t.kind === 'drums') u = E.renderGroove(p.groove, S.bpm);
    else if (p && p.sound === 'pianoRoll') u = E.renderPianoRoll(p.notes, p.bars, S.bpm, p.timbre, p.swing);
    else u = E.renderSound(p.sound, p.note, p.steps, S.bpm);
    if (!u) throw new Error('Нет такого упражнения');
    t.unit = u.pcm;
    t.pk = E.peaksOf(u.pcm, 40);
    clampRepeats(t);
  }
  function computePeaks(t) {
    if (t.L) t.pk = E.peaksOf(t.L, 40);
  }
  function nameFor(kind, p) {
    if (kind === 'inst') {
      var inst = E.INSTRUMENTS.filter(function (i) { return i.id === p.inst; })[0];
      return (inst ? inst.short : p.inst) + ' № ' + p.n;
    }
    if (kind === 'drums') return E.GROOVES[p.groove].name;
    if (p.sound === 'pianoRoll') {
      var timbre = E.TIMBRES.filter(function (x) { return x.id === p.timbre; })[0];
      return 'Piano Roll · ' + (timbre ? timbre.name : 'Пианино');
    }
    var s = E.SOUNDS.filter(function (x) { return x.id === p.sound; })[0];
    return s ? s.name + (s.tonal ? ' ' + noteLabel(p.note) : '') : 'Звуковая дорожка';
  }
  function createRackChannels() {
    return E.STEP_RACK_CHANNELS.map(function (channel) {
      return {
        id: channel.id,
        name: channel.name,
        sound: channel.sound,
        note: channel.note,
        steps: E.normalizeStepPattern(channel.steps),
        gainDb: channel.gainDb,
        enabled: true,
      };
    });
  }

  function addTrack(t) {
    t.id = S.nextId++;
    if (t.gainDb == null) t.gainDb = t.kind === 'voice' || t.kind === 'file' ? 0 : -3;
    t.pan = t.pan || 0; t.mute = !!t.mute; t.solo = !!t.solo; t.offset = t.offset || 0; t.fx = E.normalizeTrackFx(t.fx);
    t.automation = E.normalizeTrackAutomation(t.automation);
    t.fadeInCurve = Number.isFinite(t.fadeInCurve) ? clamp(t.fadeInCurve, 0, 100) : 50;
    t.fadeOutCurve = Number.isFinite(t.fadeOutCurve) ? clamp(t.fadeOutCurve, 0, 100) : 50;
    t.crossfadeMs = Number.isFinite(t.crossfadeMs) ? clamp(t.crossfadeMs, 20, 3000) : 100;
    t.crossfadePeerId = Number.isSafeInteger(t.crossfadePeerId) && t.crossfadePeerId > 0 ? t.crossfadePeerId : 0;
    if (t.L) {
      if (!Number.isSafeInteger(t.sourceId) || t.sourceId <= 0) t.sourceId = t.id;
      if (!Number.isSafeInteger(t.segmentStartSample)) t.segmentStartSample = 0;
      if (!Number.isSafeInteger(t.segmentEndSample)) t.segmentEndSample = t.L.length;
      if (!Number.isSafeInteger(t.trimStartSample)) t.trimStartSample = t.segmentStartSample;
      if (!Number.isSafeInteger(t.trimEndSample)) t.trimEndSample = t.segmentEndSample;
      var audioRegion = E.normalizeClipRegion(t.L.length, t.trimStartSample, t.trimEndSample, RATE, 20,
        t.segmentStartSample, t.segmentEndSample);
      t.trimStartSample = audioRegion.startSample;
      t.trimEndSample = audioRegion.endSample;
    }
    S.tracks.push(t);
    return t;
  }
  function changed(rerender, audioId) {
    recordHistory();
    S.ver++;
    if (rerender) renderTracks();
    scheduleMix();
    refreshMasterUi();
    saveSoon(audioId);
    updateClock();
  }

  // ---------------------------------------------------------------------------------------------- микс
  // Кэшируем DSP-результат отдельно на каждую дорожку. Перемещения, громкость,
  // mute/solo и баланс не меняют обработанный PCM, поэтому не запускают DSP повторно.
  // Map хранит сами PCM-буферы с жёстким лимитом; WeakMap не удерживает удалённые дорожки.
  function createTrackAudioCache(maxBytes) {
    var byTrack = new WeakMap();
    var entries = new Map();
    var usedBytes = 0;
    var nextId = 1;
    maxBytes = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 0;

    function byteLength(value) {
      var left = value && value.L && Number.isFinite(value.L.byteLength) ? value.L.byteLength : 0;
      var right = value && value.R && Number.isFinite(value.R.byteLength) ? value.R.byteLength : 0;
      return left + right;
    }
    function drop(track, record) {
      var current = record || byTrack.get(track);
      if (!current) return;
      var entry = entries.get(current.id);
      if (entry) {
        entries.delete(current.id);
        usedBytes = Math.max(0, usedBytes - entry.bytes);
      }
      byTrack.delete(track);
    }
    function get(track, key) {
      var record = byTrack.get(track);
      if (!record) return null;
      if (record.key !== key) {
        drop(track, record);
        return null;
      }
      var entry = entries.get(record.id);
      if (!entry) {
        byTrack.delete(track);
        return null;
      }
      // Перенос записи в конец Map обновляет её позицию в LRU.
      entries.delete(record.id);
      entries.set(record.id, entry);
      return entry.value;
    }
    function set(track, key, value) {
      var previous = byTrack.get(track);
      if (previous) drop(track, previous);
      var size = byteLength(value);
      if (size <= 0 || size > maxBytes) return false;
      var id = nextId++;
      entries.set(id, { value: value, bytes: size });
      byTrack.set(track, { key: key, id: id });
      usedBytes += size;
      while (usedBytes > maxBytes && entries.size) {
        var oldestId = entries.keys().next().value;
        var oldest = entries.get(oldestId);
        entries.delete(oldestId);
        usedBytes = Math.max(0, usedBytes - oldest.bytes);
      }
      return entries.has(id);
    }
    function remove(track) {
      var record = byTrack.get(track);
      if (!record) return false;
      drop(track, record);
      return true;
    }
    function clear() {
      byTrack = new WeakMap();
      entries.clear();
      usedBytes = 0;
    }
    function stats() {
      return { bytes: usedBytes, entries: entries.size, maxBytes: maxBytes };
    }
    return { get: get, set: set, delete: remove, clear: clear, stats: stats };
  }
  var trackAudioCache = createTrackAudioCache(48 * 1024 * 1024);
  var trackSourceIds = new WeakMap();
  var nextTrackSourceId = 1;
  function trackSourceId(buffer) {
    if (!buffer || (typeof buffer !== 'object' && typeof buffer !== 'function')) return 0;
    var id = trackSourceIds.get(buffer);
    if (!id) {
      id = nextTrackSourceId++;
      trackSourceIds.set(buffer, id);
    }
    return id;
  }
  function srcCacheKey(t) {
    var generated = genKind(t);
    var automation = t.automation || {};
    var sourceAutomation = {
      low: automation.low || [],
      mid: automation.mid || [],
      high: automation.high || [],
      comp: automation.comp || [],
      delay: automation.delay || [],
      reverb: automation.reverb || []
    };
    var hasTimedSourceAutomation = sourceAutomation.low.length || sourceAutomation.mid.length ||
      sourceAutomation.high.length || sourceAutomation.comp.length ||
      sourceAutomation.delay.length || sourceAutomation.reverb.length;
    return [
      generated ? 'generated' : 'imported',
      trackSourceId(generated ? t.unit : t.L),
      generated ? 0 : trackSourceId(t.R),
      generated ? 0 : clipStartSample(t),
      generated ? 0 : clipEndSample(t),
      generated ? S.bpm : 0,
      generated ? (t.repeats || 1) : 0,
      t.clean ? 1 : 0,
      generated ? 0 : (t.fadeInMs || 0),
      generated ? 0 : (t.fadeOutMs || 0),
      generated ? 50 : (Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50),
      generated ? 50 : (Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50),
      hasTimedSourceAutomation ? trackStartSec(t) : 0,
      JSON.stringify(t.fx || {}),
      JSON.stringify(sourceAutomation)
    ].join('|');
  }

  function srcOf(t) {
    var cacheKey = srcCacheKey(t);
    var cached = trackAudioCache.get(t, cacheKey);
    if (cached) return cached;
    var L, R = null, play;
    var fx = t.fx || {};
    if (genKind(t)) {
      var unit = t.unit || new Float32Array(0);
      play = unit.length * t.repeats;
      if (fx.delayMix > 0 || fx.reverb > 0 || (t.automation && ((t.automation.delay || []).length || (t.automation.reverb || []).length || (t.automation.low || []).length || (t.automation.mid || []).length || (t.automation.high || []).length || (t.automation.comp || []).length))) {
        // Для временных эффектов разворачиваем повтор в один непрерывный PCM-поток.
        L = new Float32Array(play);
        if (unit.length) for (var i = 0; i < play; i++) L[i] = unit[i % unit.length];
      } else {
        // Без delay/reverb оставляем компактный циклический источник: не выделяем до 32 МБ на дорожку.
        L = Float32Array.from(unit);
      }
    } else {
      var sourceStart = clipStartSample(t);
      var sourceEnd = clipEndSample(t);
      var activeL = t.L.subarray(sourceStart, sourceEnd);
      var activeR = t.R ? t.R.subarray(sourceStart, sourceEnd) : null;
      L = t.clean ? E.cleanVoice(activeL) : Float32Array.from(activeL);
      R = activeR ? Float32Array.from(activeR) : null;
      play = activeL.length;
    }
    // Транспозиция — самой первой, до любой обработки.
    // Для компактных циклических источников сохраняем число повторов после изменения длины PCM.
    if (fx.pitchSemitones) {
      var sourceLengthBeforePitch = L.length;
      var playbackLengthBeforePitch = play;
      var pitched = E.applyPitchShift(L, R, fx.pitchSemitones);
      L = pitched.L; R = pitched.R !== null ? pitched.R : R;
      play = E.scalePlaybackLength(sourceLengthBeforePitch, playbackLengthBeforePitch, L.length, Number.MAX_SAFE_INTEGER);
    }
    // Шумовой гейт — до EQ, чтобы убирать фоновый шум ещё до обработки
    if (fx.gateThreshold != null && fx.gateThreshold > -79) {
      E.applyGate(L, R, { threshold: fx.gateThreshold }, RATE);
    }
    var automation = t.automation || {};
    var eqAutomation = automation.low || automation.mid || automation.high;
    if (fx.low || fx.mid || fx.high || (eqAutomation && ((automation.low || []).length || (automation.mid || []).length || (automation.high || []).length))) {
      E.applyTrackEqAutomation(L, R, fx, automation, trackStartSec(t), RATE);
    }
    // 5-полосный параметрический EQ — после 3-полосного
    if (fx.eq5b1 || fx.eq5b2 || fx.eq5b3 || fx.eq5b4 || fx.eq5b5) {
      E.applyEq5(L, R, { b1: fx.eq5b1 || 0, b2: fx.eq5b2 || 0, b3: fx.eq5b3 || 0, b4: fx.eq5b4 || 0, b5: fx.eq5b5 || 0 }, RATE);
    }
    // Дисторшн / сатурация — до компрессора, после EQ
    if (fx.drive) {
      E.applyDrive(L, R, { drive: fx.drive }, RATE);
    }
    var compPoints = automation.comp || [];
    if (compPoints.length) E.applyTrackCompressorAutomation(L, R, compPoints, fx.comp || 0, trackStartSec(t), RATE);
    else if (fx.comp) E.applyTrackCompressor(L, R, fx.comp);
    var delayPoints = automation.delay || [];
    if (fx.delayMix > 0 || delayPoints.length) {
      if (delayPoints.length) {
        var dryDelayL = L, dryDelayR = R;
        var fullDelay = E.applyTrackDelay(L, R, 100, fx.delayTimeMs, fx.delayFeedback, RATE, Number.MAX_SAFE_INTEGER);
        var delayMix = E.mixAutomationEffect(dryDelayL, dryDelayR, fullDelay.L, fullDelay.R, delayPoints, fx.delayMix, trackStartSec(t), RATE);
        L = delayMix.L; R = delayMix.R;
      } else {
        var delayed = E.applyTrackDelay(L, R, fx.delayMix, fx.delayTimeMs, fx.delayFeedback, RATE, Number.MAX_SAFE_INTEGER);
        L = delayed.L; R = delayed.R;
      }
      play = L.length;
    }
    var reverbPoints = automation.reverb || [];
    if (fx.reverb > 0 || reverbPoints.length) {
      if (reverbPoints.length) {
        var dryReverbL = L, dryReverbR = R;
        var fullReverb = E.applyTrackReverb(L, R, 100, RATE, Number.MAX_SAFE_INTEGER);
        var reverbMix = E.mixAutomationEffect(dryReverbL, dryReverbR, fullReverb.L, fullReverb.R, reverbPoints, fx.reverb, trackStartSec(t), RATE);
        L = reverbMix.L; R = reverbMix.R;
      } else {
        var reverbed = E.applyTrackReverb(L, R, fx.reverb, RATE, Number.MAX_SAFE_INTEGER);
        L = reverbed.L; R = reverbed.R;
      }
      play = L.length;
    }
    // Хорус — после reverb
    if (fx.chorusDepth) {
      E.applyChorus(L, R, { depth: fx.chorusDepth }, RATE);
    }
    // Флэнджер — последним
    if (fx.flangerDepth) {
      E.applyFlanger(L, R, { depth: fx.flangerDepth }, RATE);
    }
    // Fade-out covers the complete rendered clip, including Delay/Reverb tails.
    if (!genKind(t)) E.applyClipFades(
      L, R, t.fadeInMs || 0, t.fadeOutMs || 0, RATE,
      Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50,
      Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50
    );
    var rendered = { L: L, R: R, play: play };
    trackAudioCache.set(t, cacheKey, rendered);
    return rendered;
  }
  function rebuildMix() {
    clearTimeout(S.mixTimer);
    S.mixTimer = 0;
    var total = Math.ceil(projDur() * RATE);
    var anySolo = S.tracks.some(function (t) { return t.solo; });
    var srcs = S.tracks.filter(function (t) { return anySolo ? t.solo : !t.mute; }).map(function (t) {
      var s = srcOf(t);
      return { L: s.L, R: s.R, gain: E.fromDb(t.gainDb), pan: t.pan, offset: trackStartSec(t), play: s.play,
        gainAutomation: t.automation && t.automation.gain, panAutomation: t.automation && t.automation.pan };
    });
    var m = E.mixdown(srcs, total);
    var cut = E.guardPeaks(m.L, m.R);
    S.mix = { buf: makeBuf(m.L, m.R), ver: S.ver, cut: cut };
    warnUi();
    return S.mix;
  }
  function mixFresh() { return S.mix && S.mix.ver === S.ver ? S.mix : rebuildMix(); }
  function scheduleMix() {
    clearTimeout(S.mixTimer);
    S.mixTimer = setTimeout(function () {
      S.mixTimer = 0;
      if (S.rec) return;
      var wasPlaying = S.playing, pos = curPos();
      rebuildMix();
      if (wasPlaying) startSrc(pos);
    }, 160);
  }
  function masterFresh() { return S.master && S.master.ver === S.ver; }
  function curBuf() {
    if (S.listen === 'master' && masterFresh()) return S.master.buf;
    return mixFresh().buf;
  }
  function warnUi() {
    var w = $('warn');
    if (S.mix && S.mix.cut > 0.05) {
      w.hidden = false;
      w.className = 'pill';
      w.textContent = 'Микс перегружен, −' + S.mix.cut.toFixed(1) + ' дБ';
    } else w.hidden = true;
  }

  // ---------------------------------------------------------------------------------------------- воспроизведение
  function beatSec() { return 60 / S.bpm; }
  var metroCache = { bpm: 0, buf: null };
  function metroBuf() {
    if (metroCache.bpm !== S.bpm) {
      var bar = Math.round(beatSec() * 4 * RATE);
      var x = new Float32Array(bar);
      for (var k = 0; k < 4; k++) {
        var c = E.clickSound(k === 0), at = Math.round(k * beatSec() * RATE);
        for (var i = 0; i < c.length && at + i < bar; i++) x[at + i] += c[i];
      }
      metroCache = { bpm: S.bpm, buf: monoBuf(x) };
    }
    return metroCache.buf;
  }
  function curPos() {
    if (S.playing && ctx) return clamp(ctx.currentTime - S.t0, 0, S.dur || 0);
    return S.pos;
  }
  function startMetro(T, pos) {
    var m = ctx.createBufferSource();
    m.buffer = metroBuf();
    m.loop = true;
    var g = ctx.createGain();
    g.gain.value = 0.45;
    m.connect(g); g.connect(outGain);
    m.start(T, pos % (beatSec() * 4));
    S.metroSrc = m;
  }
  function stopSrc() {
    if (S.src) { S.src.onended = null; try { S.src.stop(); } catch (e) { /* уже остановлен */ } S.src = null; }
    if (S.metroSrc) { try { S.metroSrc.stop(); } catch (e) { /* уже остановлен */ } S.metroSrc = null; }
  }
  function startSrc(pos, at, withMetro) {
    ensureCtx();
    var buf = curBuf();
    S.dur = buf.duration;
    if (pos >= buf.duration - 0.05) pos = 0;
    stopSrc();
    var T = at != null ? at : ctx.currentTime + 0.05;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(outGain);
    src.start(T, pos);
    S.src = src;
    S.t0 = T - pos;
    S.playing = true;
    if (withMetro !== false && S.metro) startMetro(T, pos);
    src.onended = function () {
      if (S.src !== src) return;
      S.src = null;
      S.playing = false;
      S.pos = 0;
      if (S.metroSrc) { try { S.metroSrc.stop(); } catch (e) { /* уже остановлен */ } S.metroSrc = null; }
      updatePlayUi();
      updateClock();
    };
    updatePlayUi();
    loop();
  }
  function pausePlay() {
    if (!S.playing) return;
    S.pos = curPos();
    stopSrc();
    S.playing = false;
    updatePlayUi();
    updateClock();
  }
  function togglePlay() {
    if (S.rec) return;
    if (S.playing) { pausePlay(); return; }
    if (!S.tracks.length) { status('Сначала добавь дорожку или запиши голос.'); return; }
    stopPreview();
    startSrc(S.pos);
  }
  function seekTo(sec) {
    S.pos = clamp(sec, 0, projDur());
    if (S.playing) startSrc(S.pos);
    updateClock();
  }
  function loop() {
    cancelAnimationFrame(S.raf);
    var f = function () {
      updateClock();
      if (S.playing || S.rec) S.raf = requestAnimationFrame(f);
    };
    S.raf = requestAnimationFrame(f);
  }
  function updatePlayUi() {
    $('play').textContent = S.playing ? '❚❚ Пауза' : '▶ Играть';
  }
  function updateOutputMeter() {
    if (!meterL || !meterR || !meterDataL || !meterDataR) return;
    meterL.getFloatTimeDomainData(meterDataL);
    meterR.getFloatTimeDomainData(meterDataR);
    function paint(data, fillId, valueId) {
      var peak = 0, sum = 0;
      for (var i = 0; i < data.length; i++) {
        var v = data[i], a = Math.abs(v);
        if (a > peak) peak = a;
        sum += v * v;
      }
      var rms = Math.sqrt(sum / data.length);
      var fill = $(fillId), value = $(valueId);
      fill.style.width = E.meterPercent(peak) + '%';
      fill.classList.toggle('hot', peak >= 0.999);
      value.textContent = (peak > 0 ? E.toDb(peak).toFixed(1) : '−∞') + ' dBFS';
      value.title = 'RMS: ' + (rms > 0 ? E.toDb(rms).toFixed(1) : '−∞') + ' dBFS';
    }
    paint(meterDataL, 'masterMeterLFill', 'masterMeterLValue');
    paint(meterDataR, 'masterMeterRFill', 'masterMeterRValue');
  }
  function drawSpectrum() {
    var cv = $('specCanvas');
    if (!cv || !specNode || !specData) return;
    // синхронизируем физический размер с CSS-размером
    var rect = cv.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = Math.round(rect.width * dpr), ch = Math.round(rect.height * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    specNode.getFloatFrequencyData(specData);
    var w = cv.width, h = cv.height;
    var g = cv.getContext('2d');
    g.clearRect(0, 0, w, h);
    var bins = specData.length;
    var barW = Math.max(1, Math.floor(w / 64));
    var barCount = Math.floor(w / (barW + 1));
    // логарифмический маппинг частот: 20 Гц — 20 кГц
    var nyq = RATE / 2;
    var logMin = Math.log10(20), logMax = Math.log10(nyq);
    for (var i = 0; i < barCount; i++) {
      var t = i / barCount;
      var freq = Math.pow(10, logMin + t * (logMax - logMin));
      var bin = Math.round((freq / nyq) * bins);
      if (bin >= bins) bin = bins - 1;
      var db = specData[bin];  // -Infinity ... 0 dBFS
      var norm = Math.max(0, (db + 90) / 90);  // 0..1 (нижняя граница -90 дБ)
      var barH = Math.round(norm * h);
      var x = i * (barW + 1);
      // цвет: лайм на низах, желтый выше
      var hue = t < 0.4 ? 'rgba(168,255,0,' : 'rgba(252,238,10,';
      g.fillStyle = hue + (0.3 + norm * 0.7).toFixed(2) + ')';
      g.fillRect(x, h - barH, barW, barH);
      // неоновый блик сверху
      if (barH > 2) {
        g.fillStyle = t < 0.4 ? 'rgba(200,255,100,0.9)' : 'rgba(255,248,80,0.9)';
        g.fillRect(x, h - barH, barW, 2);
      }
    }
  }
  function formatTimelineAutomationValue(mode, value) {
    value = Number.isFinite(value) ? value : 0;
    if (mode === 'pan') {
      if (Math.abs(value) < 0.025) return 'ЦЕНТР';
      return (value < 0 ? 'L ' : 'R ') + Math.round(Math.abs(value) * 100) + '%';
    }
    if (mode === 'gain' || mode === 'low' || mode === 'mid' || mode === 'high') {
      return (value > 0 ? '+' : '') + value.toFixed(1) + ' dB';
    }
    return Math.round(value) + '%';
  }

  function updateClock() {
    var dur = projDur();
    var pos = S.playing ? curPos() : S.pos;
    $('pos').textContent = fmt(pos);
    $('dur').textContent = fmtInt(dur);
    var sk = $('seek');
    if (document.activeElement !== sk) sk.value = String(Math.round((pos / dur) * 1000));
    var lanes = document.querySelectorAll('.lane');
    for (var i = 0; i < lanes.length; i++) {
      var ph = lanes[i].firstChild.nextSibling;
      if (ph) ph.style.transform = 'translateX(' + (pos / dur) * lanes[i].clientWidth + 'px)';
    }
    var automationReadouts = document.querySelectorAll('.automation-readout');
    for (var ri = 0; ri < automationReadouts.length; ri++) {
      var readout = automationReadouts[ri];
      var automationTrack = readout.__automationTrack;
      var automationMode = readout.__automationMode;
      var automationConfig = automationTrack
        ? timelineAutomationConfig(automationTrack, automationMode) : null;
      if (!automationConfig) {
        readout.hidden = true;
        continue;
      }
      var points = automationTrack.automation &&
        Array.isArray(automationTrack.automation[automationMode])
        ? automationTrack.automation[automationMode] : [];
      var value = E.evaluateAutomation(points, pos, automationConfig.fallback);
      var formatted = formatTimelineAutomationValue(automationMode, value);
      readout.hidden = false;
      readout.textContent = automationConfig.label + ' ' + formatted;
      readout.style.color = automationConfig.color;
      readout.setAttribute('aria-label', 'Текущее значение ' +
        automationConfig.description + ': ' + formatted);
      readout.title = 'Значение в позиции ' + fmt(pos) + ': ' + formatted;
    }
    if (S.rec) updateRecUi();
    updateOutputMeter();
    drawSpectrum();
    updateBeatLed(pos);
  }
  var lastBeatNum = -1;
  function updateBeatLed(pos) {
    var led = $('beatLed');
    if (!led) return;
    if (!S.playing && !S.rec) { led.className = 'beat-led'; return; }
    var beatSecs = beatSec();
    var beatNum = Math.floor(pos / beatSecs);
    var phase = (pos % beatSecs) / beatSecs; // 0..1 внутри такта
    var isDown = phase < 0.18;
    var isFirst = (beatNum % 4) === 0;
    led.className = 'beat-led' + (isDown ? (isFirst ? ' beat-led-1' : ' beat-led-n') : '');
    lastBeatNum = beatNum;
  }

  // ---------------------------------------------------------------------------------------------- предпрослушивание
  function stopPreview() {
    if (S.preview) { try { S.preview.stop(); } catch (e) { /* уже остановлен */ } S.preview = null; }
  }
  function playPreview(unit, times) {
    ensureCtx();
    stopPreview();
    if (S.playing) pausePlay();
    var n = Math.max(1, times || 1);
    var x = new Float32Array(unit.length * n);
    for (var i = 0; i < n; i++) x.set(unit, i * unit.length);
    var b = monoBuf(x);
    var s = ctx.createBufferSource();
    s.buffer = b;
    var g = ctx.createGain();
    g.gain.value = 0.8;
    s.connect(g); g.connect(outGain);
    s.start();
    S.preview = s;
  }

  // ---------------------------------------------------------------------------------------------- запись

  function persistVoiceInput() { idbPut('voice-input', voiceInput); }
  function renderVoiceInput() {
    var captureLocked = !!(S && S.rec);
    if ($('micGain')) $('micGain').value = String(voiceInput.gainDb);
    if ($('micGainValue')) $('micGainValue').textContent = (voiceInput.gainDb > 0 ? '+' : '') + voiceInput.gainDb + ' dB';
    if ($('micMonitor')) {
      $('micMonitor').setAttribute('aria-pressed', String(voiceInput.monitor));
      $('micMonitor').textContent = voiceInput.monitor ? 'Мониторинг включён' : 'Мониторинг выключен';
    }
    if ($('micNoise')) {
      $('micNoise').checked = voiceInput.noiseSuppression;
      $('micNoise').disabled = captureLocked;
    }
    if ($('micEcho')) {
      $('micEcho').checked = voiceInput.echoCancellation;
      $('micEcho').disabled = captureLocked;
    }
    if ($('micAgc')) {
      $('micAgc').checked = voiceInput.autoGainControl;
      $('micAgc').disabled = captureLocked;
    }
    if ($('micDevice')) $('micDevice').disabled = captureLocked;
    if ($('micRefresh')) $('micRefresh').disabled = captureLocked;
    if ($('micConfigStatus')) {
      $('micConfigStatus').textContent = captureLocked
        ? 'ИСТОЧНИК И СИСТЕМНЫЕ ФИЛЬТРЫ ЗАФИКСИРОВАНЫ ДО ОКОНЧАНИЯ ДУБЛЯ'
        : 'Источник и системные фильтры применяются при следующем дубле.';
    }
  }
  async function refreshMicDevices(showStatus) {
    var select = $('micDevice');
    if (!select || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      var devices = await navigator.mediaDevices.enumerateDevices();
      var inputs = devices.filter(function (device) { return device.kind === 'audioinput'; });
      var selected = voiceInput.deviceId;
      select.textContent = '';
      select.appendChild(h('option', { value: '', text: 'Системный микрофон по умолчанию' }));
      inputs.forEach(function (device, index) {
        select.appendChild(h('option', { value: device.deviceId, text: device.label || ('Микрофон ' + (index + 1)) }));
      });
      if (selected && inputs.some(function (device) { return device.deviceId === selected; })) select.value = selected;
      else { voiceInput.deviceId = ''; select.value = ''; }
      if ($('micStatus')) $('micStatus').textContent = inputs.length
        ? ('Доступно входов: ' + inputs.length + '. Метки появляются после разрешения микрофона.')
        : 'Разреши доступ к микрофону, затем обнови список входов.';
      if (showStatus) status('Список микрофонов обновлён.');
    } catch (error) {
      if ($('micStatus')) $('micStatus').textContent = 'Не удалось прочитать список микрофонов.';
      if (showStatus) status('Не удалось обновить список микрофонов.', true);
    }
  }
  function setVoiceInputValue(name, value) {
    if (S.rec && name !== 'gainDb' && name !== 'monitor') {
      status('Источник и системные фильтры можно менять после остановки записи.', true);
      renderVoiceInput();
      return;
    }
    voiceInput[name] = value;
    persistVoiceInput();
    renderVoiceInput();
    if (S.rec && name === 'gainDb' && S.rec.inputGain) {
      S.rec.inputGain.gain.setTargetAtTime(Math.pow(10, value / 20), ctx.currentTime, 0.015);
    }
    if (S.rec && name === 'monitor' && S.rec.monitorGain) {
      S.rec.monitorGain.gain.setTargetAtTime(value ? 0.22 : 0, ctx.currentTime, 0.015);
    }
  }

  function recWorkletCode() {
    return 'class MMRec extends AudioWorkletProcessor{constructor(){super();this.a=[];this.n=0;this.f0=0;}' +
      'process(i){var c=i[0]&&i[0][0];if(c){if(!this.n)this.f0=currentFrame;this.a.push(c.slice(0));this.n++;' +
      'if(this.n>=16){var o=new Float32Array(2048);for(var k=0;k<16;k++)o.set(this.a[k],k*128);this.port.postMessage({f:this.f0,d:o},[o.buffer]);this.a=[];this.n=0;}}return true;}}' +
      'registerProcessor("mm-rec",MMRec);';
  }
  async function ensureWorklet() {
    if (workletReady) return;
    if (!ctx.audioWorklet) throw new Error('нет AudioWorklet');
    var url = URL.createObjectURL(new Blob([recWorkletCode()], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    workletReady = true;
  }
  async function startRec() {
    if (S.rec || S.busy) return;
    ensureCtx();
    stopPreview();
    if (S.playing) pausePlay();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status('Здесь микрофон недоступен. В приложении на телефоне он работает.', true);
      return;
    }
    var stream;
    var audioConstraints = {
      echoCancellation: !!voiceInput.echoCancellation,
      noiseSuppression: !!voiceInput.noiseSuppression,
      autoGainControl: !!voiceInput.autoGainControl,
      channelCount: 1,
      sampleRate: { ideal: RATE }
    };
    if (voiceInput.deviceId) audioConstraints.deviceId = { exact: voiceInput.deviceId };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (e) {
      if (voiceInput.deviceId) {
        try {
          delete audioConstraints.deviceId;
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
          voiceInput.deviceId = '';
          persistVoiceInput();
          if ($('micStatus')) $('micStatus').textContent = 'Выбранный микрофон недоступен. Используется системный вход.';
        } catch (fallbackError) {
          status('Нет доступа к микрофону. Проверь разрешение и подключение устройства.', true);
          return;
        }
      } else {
        status('Нет доступа к микрофону. Разреши его в настройках телефона и нажми «Запись» ещё раз.', true);
        return;
      }
    }
    var sr = ctx.sampleRate;
    var r = { stream: stream, chunks: [], frame0: null, peak: 0, total: 0, sr: sr, mode: '', startFrame: 0, pos0: S.pos >= projDur() - 0.05 ? 0 : S.pos, cancelled: false };
    var src = ctx.createMediaStreamSource(stream);
    var inputGain = ctx.createGain();
    inputGain.gain.value = Math.pow(10, voiceInput.gainDb / 20);
    src.connect(inputGain);
    var monitorGain = ctx.createGain();
    monitorGain.gain.value = voiceInput.monitor ? 0.22 : 0;
    inputGain.connect(monitorGain);
    monitorGain.connect(outGain);
    var sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    r.inputGain = inputGain;
    r.monitorGain = monitorGain;
    refreshMicDevices(false);
    var onChunk = function (f, d) {
      if (r.frame0 == null) r.frame0 = f;
      r.chunks.push(d);
      r.total += d.length;
      var p = 0;
      for (var i = 0; i < d.length; i++) { var a = d[i] < 0 ? -d[i] : d[i]; if (a > p) p = a; }
      r.level = p;
      if (p > r.peak) r.peak = p;
      
    };
    try {
      await ensureWorklet();
      var node = new AudioWorkletNode(ctx, 'mm-rec', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      node.port.onmessage = function (ev) { onChunk(ev.data.f, ev.data.d); };
      inputGain.connect(node); node.connect(sink);
      r.node = node; r.mode = 'worklet';
    } catch (e) {
      var sp = ctx.createScriptProcessor(4096, 1, 1);
      var frames = 0;
      sp.onaudioprocess = function (ev) {
        var d = new Float32Array(ev.inputBuffer.getChannelData(0));
        if (r.frame0 == null) { frames = Math.round(ctx.currentTime * sr) - d.length; }
        onChunk(frames, d);
        frames += d.length;
      };
      inputGain.connect(sp); sp.connect(sink);
      r.node = sp; r.mode = 'script';
    }
    r.src = src; r.sink = sink;
    S.rec = r;
    renderVoiceInput();
    // отсчёт и подложка
    var T0 = ctx.currentTime + 0.2;
    var count = S.countIn ? 4 * beatSec() : 0;
    var Tmix = T0 + count;
    r.T0 = T0; r.Tmix = Tmix;
    r.startFrame = Math.round(Tmix * sr);
    if (S.countIn) {
      var cb = [];
      var x = new Float32Array(Math.round(count * RATE));
      for (var k = 0; k < 4; k++) {
        var c = E.clickSound(k === 0), at = Math.round(k * beatSec() * RATE);
        for (var i = 0; i < c.length; i++) x[at + i] += c[i];
      }
      var cs = ctx.createBufferSource();
      cs.buffer = monoBuf(x);
      var cg = ctx.createGain();
      cg.gain.value = 0.6;
      cs.connect(cg); cg.connect(outGain);
      cs.start(T0);
      r.countSrc = cs;
    }
    var audible = S.tracks.some(function (t) { return !t.mute; });
    if (audible) startSrc(r.pos0, Tmix, true);
    else if (S.metro) { startMetro(Tmix, r.pos0); }
    $('recbar').hidden = false;
    $('count').hidden = !S.countIn;
    var btn = $('rec');
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = '■ Стоп';
    $('play').disabled = true;
    document.body.classList.add('recording');
    $('tracks').style.pointerEvents = 'none';
    status('');
    loop();
  }
  function updateRecUi() {
    var r = S.rec;
    if (!r) return;
    var now = ctx.currentTime;
    var counting = now < r.Tmix;
    if (S.countIn) {
      $('count').hidden = !counting;
      if (counting) $('count').textContent = String(Math.min(4, Math.floor((now - r.T0) / beatSec()) + 1));
    }
    var secs = counting ? 0 : now - r.Tmix;
    $('recTime').textContent = fmt(Math.max(0, secs));
    var lv = Math.min(1, (r.level || 0) * 1.2);
    $('recLevel').firstChild.style.width = Math.round(lv * 100) + '%';
    var hot = (r.level || 0) > 0.98;
    $('recLevel').className = 'level' + (hot ? ' hot' : '');
    $('recWarn').hidden = !(r.peak > 0.98);
    if ($('micInputValue')) $('micInputValue').textContent = (r.level > 0 ? (20 * Math.log10(r.level)).toFixed(1) : '−∞') + ' dBFS';
    if ($('micInputMeter')) $('micInputMeter').firstChild.style.width = Math.round(Math.min(1, (r.level || 0) * 1.2) * 100) + '%';
  }
  async function stopRec() {
    var r = S.rec;
    if (!r) return;
    S.rec = null;
    renderVoiceInput();
    stopSrc();
    S.playing = false;
    if (r.countSrc) { try { r.countSrc.stop(); } catch (e) { /* уже остановлен */ } }
    try { r.src.disconnect(); r.inputGain.disconnect(); r.monitorGain.disconnect(); r.node.disconnect(); r.sink.disconnect(); } catch (e) { /* уже отключён */ }
    if (r.node && r.node.port) r.node.port.onmessage = null;
    if (r.node && r.node.onaudioprocess) r.node.onaudioprocess = null;
    r.stream.getTracks().forEach(function (t) { t.stop(); });
    $('recbar').hidden = true;
    var btn = $('rec');
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = '● Запись';
    $('play').disabled = false;
    $('tracks').style.pointerEvents = '';
    S.pos = r.pos0;
    updatePlayUi();
    var startIdx = r.startFrame - (r.frame0 || 0) + Math.round((S.latency / 1000) * r.sr);
    if (r.cancelled || r.frame0 == null || startIdx >= r.total - 1) {
      r.chunks.length = 0;
      status('Запись отменена.');
      changed(true);
      return;
    }
    var data;
    if (r.sr === RATE) {
      // При совпадающей частоте собираем сразу готовый буфер, без полной копии промежуточного PCM.
      data = E.collectPcmChunks(r.chunks, r.total, startIdx, Number.MAX_SAFE_INTEGER);
    } else {
      // Ресемплинг читает из исходных блоков напрямую и создаёт только итоговый PCM-буфер.
      var targetLength = Math.round((Math.max(0, startIdx < 0 ? r.total - startIdx : r.total - startIdx) * RATE) / r.sr);
      data = E.resamplePcmChunks(r.chunks, r.total, startIdx, targetLength, Number.MAX_SAFE_INTEGER);
    }
    // Блоки AudioWorklet больше не нужны после сборки итогового буфера.
    r.chunks.length = 0;
    if (data.length < RATE * 0.3) { status('Запись слишком короткая, дорожка не создана.', true); changed(true); return; }
    var n = S.tracks.filter(function (t) { return t.kind === 'voice'; }).length + 1;
    var t = addTrack({ kind: 'voice', name: 'Голос ' + n, L: data, R: null, offset: Math.round(r.pos0 * 1000), clean: false });
    computePeaks(t);
    var pk = E.samplePeak([data]);
    changed(true, t.id);
    if (pk < 0.01) status('Микрофон почти ничего не записал: проверь разрешение и громкость. Дорожка создана.', true);
    else if (pk > 0.98) status('В записи есть перегруз (звук «зашкалил»). Запиши ещё раз тише или дальше от микрофона.', true);
    else if (pk < 0.15) status('Запись тихая. Нажми «Выровнять уровень» на дорожке.');
    else status('Запись добавлена: «' + t.name + '». Режим «' + (r.mode === 'worklet' ? 'AudioWorklet' : 'совместимый') + '».');
  }

  // ---------------------------------------------------------------------------------------------- список дорожек
  function peakRange(t, ta, tb, sourceOffsetOverride) {
    var pk = t.pk;
    if (!pk || !pk.length) return 0;
    var per = genKind(t) ? t.unit.length / pk.length : PEAK_PER;
    var sourceOffset = genKind(t) ? 0 :
      (Number.isSafeInteger(sourceOffsetOverride) ? sourceOffsetOverride : clipStartSample(t));
    var sa = sourceOffset + ta * RATE, sb = sourceOffset + tb * RATE;
    var i0 = Math.floor(sa / per), i1 = Math.max(i0 + 1, Math.ceil(sb / per));
    var step = Math.max(1, Math.floor((i1 - i0) / 24));
    var m = 0;
    for (var k = i0; k < i1; k += step) {
      var idx = genKind(t) ? k % pk.length : k;
      if (idx >= 0 && idx < pk.length && pk[idx] > m) m = pk[idx];
    }
    return m;
  }
  // Преобразует #rrggbb → [r,g,b]
  function hexRgb(hex) {
    var v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function hexAlpha(hex, a) {
    var c = hexRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  // Общая схема диапазонов автоматизации для всех параметров DSP дорожки.
  var TIMELINE_AUTOMATION_LANES = [
    { value:'gain', optionLabel:'Авто: громкость', label:'ГРОМКОСТЬ', description:'громкости', min:-40, max:6, step:0.5, color:'#a8ff00', current:function(t){return t.gainDb;} },
    { value:'pan', optionLabel:'Авто: панорама', label:'ПАНОРАМА', description:'панорамы', min:-1, max:1, step:0.05, color:'#fcee0a', current:function(t){return t.pan;} },
    { value:'delay', optionLabel:'Авто: Delay', label:'DELAY', description:'уровня Delay', min:0, max:100, step:5, color:'#35d9ff', current:function(t){return t.fx && t.fx.delayMix;} },
    { value:'reverb', optionLabel:'Авто: Reverb', label:'REVERB', description:'уровня Reverb', min:0, max:100, step:5, color:'#9185ff', current:function(t){return t.fx && t.fx.reverb;} },
    { value:'low', optionLabel:'Авто: EQ НЧ', label:'EQ НЧ', description:'низких частот EQ', min:-12, max:12, step:0.5, color:'#ffb347', current:function(t){return t.fx && t.fx.low;} },
    { value:'mid', optionLabel:'Авто: EQ СЧ', label:'EQ СЧ', description:'средних частот EQ', min:-12, max:12, step:0.5, color:'#ff65ca', current:function(t){return t.fx && t.fx.mid;} },
    { value:'high', optionLabel:'Авто: EQ ВЧ', label:'EQ ВЧ', description:'высоких частот EQ', min:-12, max:12, step:0.5, color:'#45d6ff', current:function(t){return t.fx && t.fx.high;} },
    { value:'comp', optionLabel:'Авто: компрессор', label:'КОМПРЕССОР', description:'силы компрессора', min:0, max:100, step:5, color:'#ff67ca', current:function(t){return t.fx && t.fx.comp;} }
  ];
  function timelineAutomationConfig(t, mode) {
    for (var i = 0; i < TIMELINE_AUTOMATION_LANES.length; i++) {
      var lane = TIMELINE_AUTOMATION_LANES[i];
      if (lane.value !== mode) continue;
      var current = lane.current(t);
      return {
        min:lane.min, max:lane.max, step:lane.step,
        fallback:Number.isFinite(current) ? current : 0,
        color:lane.color, label:lane.label, description:lane.description
      };
    }
    return null;
  }

  function drawLane(t, cv) {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth, hh = cv.clientHeight;
    if (!w) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(hh * dpr);
    var g = cv.getContext('2d');
    g.scale(dpr, dpr);
    var dur = projDur(), pps = w / dur, color = KINDS[t.kind].color;

    // Фон таймлайна.
    var bgGrad = g.createLinearGradient(0, 0, 0, hh);
    bgGrad.addColorStop(0, hexAlpha(color, 0.04));
    bgGrad.addColorStop(0.5, hexAlpha(color, 0.10));
    bgGrad.addColorStop(1, hexAlpha(color, 0.04));
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, w, hh);

    // Тонкая музыкальная сетка и более заметные линии тактов.
    var gridMode = $('snapGrid') ? $('snapGrid').value : 'off';
    if (gridMode !== 'off') {
      var gridStep = E.timelineSnapMs(S.bpm, gridMode) / 1000;
      g.strokeStyle = hexAlpha(color, 0.055);
      g.lineWidth = 1;
      g.beginPath();
      for (var gi = 0, gt = 0; gt < dur; gi++, gt = gi * gridStep) {
        var gx = Math.round(gt * pps) + 0.5;
        g.moveTo(gx, 0);
        g.lineTo(gx, hh);
      }
      g.stroke();
    }
    var bar = beatSec() * 4;
    g.fillStyle = hexAlpha(color, 0.18);
    for (var b = 0; b * bar < dur; b++) g.fillRect(Math.round(b * bar * pps), 0, 1, hh);

    var drawStartSample = t.L && Number.isSafeInteger(t.previewTrimStartSample)
      ? t.previewTrimStartSample : clipStartSample(t);
    var drawEndSample = t.L && Number.isSafeInteger(t.previewTrimEndSample)
      ? t.previewTrimEndSample : clipEndSample(t);
    var clipOffsetSec = t.offset / 1000;
    var x0 = (clipOffsetSec + (t.L ? drawStartSample / RATE : 0)) * pps;
    var selectedEndX = (clipOffsetSec + (t.L ? drawEndSample / RATE : trackDur(t))) * pps;
    var selectedLength = t.L ? Math.max(0, drawEndSample - drawStartSample) : 0;
    var displayTail = t.L ? effectTailSec(t) : 0;
    var x1 = t.L
      ? (clipOffsetSec + drawStartSample / RATE + E.pitchShiftLength(selectedLength, t.fx && t.fx.pitchSemitones || 0) / RATE + displayTail) * pps
      : trackEnd(t) * pps;
    var a = Math.max(0, Math.floor(x0)), z = Math.min(w, Math.ceil(x1));
    var selectedA = Math.max(0, Math.floor(x0));
    var selectedZ = Math.min(w, Math.ceil(selectedEndX));
    var mid = hh / 2;

    // Скрытые края исходника остаются видимыми приглушённой волной.
    // Это даёт понять, какую часть аудио вернёт расширение границ.
    if (t.L && t.pk) {
      var segmentStart = clipSegmentStartSample(t);
      var segmentEnd = clipSegmentEndSample(t);
      var segmentX0 = (clipOffsetSec + segmentStart / RATE) * pps;
      var segmentX1 = (clipOffsetSec + segmentEnd / RATE) * pps;
      var ghostA = Math.max(0, Math.floor(segmentX0));
      var ghostZ = Math.min(w, Math.ceil(segmentX1));
      if (selectedA > ghostA) {
        g.fillStyle = 'rgba(0,0,0,.26)';
        g.fillRect(ghostA, 0, selectedA - ghostA, hh);
      }
      if (ghostZ > selectedZ) {
        g.fillStyle = 'rgba(0,0,0,.26)';
        g.fillRect(selectedZ, 0, ghostZ - selectedZ, hh);
      }
      g.globalAlpha = t.mute ? 0.10 : 0.24;
      g.fillStyle = color;
      g.shadowColor = color;
      g.shadowBlur = 1.5 * dpr;
      for (var gx = ghostA; gx < ghostZ; gx++) {
        if (gx >= selectedA && gx < selectedZ) continue;
        var sourceTimeA = (gx - segmentX0) / pps;
        var sourceTimeB = (gx + 1 - segmentX0) / pps;
        var hiddenPeak = peakRange(t, sourceTimeA, sourceTimeB, segmentStart);
        var hiddenAmp = Math.min(1, hiddenPeak * E.fromDb(t.gainDb)) * (mid - 5) * 0.62;
        if (hiddenAmp > 0) g.fillRect(gx, mid - hiddenAmp, 1, Math.max(1, hiddenAmp * 2));
      }
      g.shadowBlur = 0;
      g.globalAlpha = 1;
    }

    g.globalAlpha = t.mute ? 0.30 : 1;
    // Яркая волна выбранного участка.
    var waveGrad = g.createLinearGradient(0, 0, 0, hh);
    waveGrad.addColorStop(0,   hexAlpha(color, 0.08));
    waveGrad.addColorStop(0.3, hexAlpha(color, 0.65));
    waveGrad.addColorStop(0.5, color);
    waveGrad.addColorStop(0.7, hexAlpha(color, 0.65));
    waveGrad.addColorStop(1,   hexAlpha(color, 0.08));
    g.shadowColor = color;
    g.shadowBlur = 4 * dpr;
    g.fillStyle = waveGrad;
    for (var x = selectedA; x < selectedZ; x++) {
      var p = peakRange(t, (x - x0) / pps, (x + 1 - x0) / pps, t.L ? drawStartSample : undefined);
      var amp = Math.min(1, p * E.fromDb(t.gainDb)) * (mid - 2);
      g.fillRect(x, mid - amp, 1, Math.max(1, amp * 2));
    }
    g.shadowBlur = 0;

    // Fade-кривые совпадают с огибающими DSP и редактируются ручками на волне.
    if (t.L && selectedLength > 1) {
      var fadeInSamples = Math.min(Math.floor(selectedLength / 2),
        Math.round(clamp(Number(t.fadeInMs) || 0, 0, 3000) * RATE / 1000));
      var fadeOutSamples = Math.min(Math.floor(selectedLength / 2),
        Math.round(clamp(Number(t.fadeOutMs) || 0, 0, 3000) * RATE / 1000));
      function drawFadeCurve(startX, endX, incoming, curve, stroke) {
        if (endX - startX < 3) return;
        var steps = Math.max(8, Math.min(64, Math.ceil(endX - startX)));
        g.save();
        g.globalAlpha = 0.98;
        g.strokeStyle = stroke;
        g.lineWidth = 1.6;
        g.shadowColor = stroke;
        g.shadowBlur = 4;
        g.beginPath();
        for (var ci = 0; ci <= steps; ci++) {
          var progress = ci / steps;
          var level = E.evaluateClipFadeGain(progress, curve, incoming);
          var cy = hh - 4 - level * (hh - 10);
          var cx = startX + (endX - startX) * progress;
          if (ci === 0) g.moveTo(cx, cy); else g.lineTo(cx, cy);
        }
        g.stroke();
        g.restore();
      }
      if (fadeInSamples > 1) {
        drawFadeCurve(x0, x0 + (fadeInSamples / RATE) * pps, true,
          Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50, '#a8ff00');
      }
      if (fadeOutSamples > 1) {
        drawFadeCurve(selectedEndX - (fadeOutSamples / RATE) * pps, selectedEndX, false,
          Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50, '#fcee0a');
      }
    }

    // Выбранная огибающая DSP рисуется поверх волны дорожки.
    var automationMode = t.timelineAutomationLane;
    var automationRange = timelineAutomationConfig(t, automationMode);
    if (automationRange) {
      var automationPreview = t.timelineAutomationPreview &&
        t.timelineAutomationPreview.mode === automationMode
        ? t.timelineAutomationPreview.points : null;
      var automationPoints = automationPreview ||
        (t.automation && Array.isArray(t.automation[automationMode]) ? t.automation[automationMode] : []);
      var selectedAutomationPoint = timelineAutomationSelections[t.id];
      if (!selectedAutomationPoint || selectedAutomationPoint.mode !== automationMode) selectedAutomationPoint = null;
      var automationY = function (value) {
        var normalized = clamp((value - automationRange.min) /
          (automationRange.max - automationRange.min), 0, 1);
        return hh - 6 - normalized * (hh - 12);
      };
      g.save();
      g.globalAlpha = 0.92;
      g.strokeStyle = hexAlpha(automationRange.color, 0.2);
      g.lineWidth = 1;
      g.setLineDash([3, 4]);
      var baselineY = automationY(automationRange.fallback);
      g.beginPath();
      g.moveTo(0, baselineY);
      g.lineTo(w, baselineY);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = automationRange.color;
      g.lineWidth = 2;
      g.shadowColor = automationRange.color;
      g.shadowBlur = 5;
      g.beginPath();
      var automationSteps = Math.max(24, Math.min(240, Math.ceil(w / 3)));
      for (var ai = 0; ai <= automationSteps; ai++) {
        var ax = (ai / automationSteps) * w;
        var at = (ax / Math.max(1, w)) * dur;
        var av = E.evaluateAutomation(automationPoints, at, automationRange.fallback);
        var ay = automationY(av);
        if (ai === 0) g.moveTo(ax, ay); else g.lineTo(ax, ay);
      }
      g.stroke();
      g.shadowBlur = 0;
      automationPoints.forEach(function (point) {
        if (!point || !Number.isFinite(point.time) || point.time < 0 || point.time > dur) return;
        var pointX = (point.time / Math.max(0.1, dur)) * w;
        var pointY = automationY(point.value);
        g.beginPath();
        g.arc(pointX, pointY, 4.5, 0, Math.PI * 2);
        g.fillStyle = automationRange.color;
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = '#090909';
        g.stroke();
        if (selectedAutomationPoint &&
            Math.abs(selectedAutomationPoint.time - point.time) < 0.001 &&
            Math.abs(selectedAutomationPoint.value - point.value) < 0.001) {
          g.beginPath();
          g.arc(pointX, pointY, 7.5, 0, Math.PI * 2);
          g.lineWidth = 1.5;
          g.strokeStyle = '#ffffff';
          g.stroke();
        }
      });
      g.shadowBlur = 0;
      g.globalAlpha = 1;
      g.fillStyle = automationRange.color;
      g.font = '700 8px var(--mono,monospace)';
      g.fillText(automationRange.label + ' · ' + automationPoints.length + ' ТОЧЕК', 6, 10);
      g.restore();
    }

    // Центральная линия по выбранному фрагменту и хвостам эффектов.
    g.globalAlpha = 0.18;
    g.fillStyle = color;
    g.fillRect(a, mid - 1, z - a, 1);
    g.globalAlpha = 1;
  }
  function slider(label, min, max, step, value, fmtFn, onInput) {
    var out = h('output', { text: fmtFn(value) });
    var inp = h('input', { type: 'range', min: min, max: max, step: step, value: value, 'aria-label': label });
    inp.addEventListener('input', function () { var v = parseFloat(inp.value); out.textContent = fmtFn(v); onInput(v); });
    return h('div', { class: 'ctl' }, h('span', { text: label }), inp, out);
  }
  function persistFxPresets() {
    idbPut('fx-presets', S.fxPresets);
  }
  function fxPresetControls(t) {
    var select = h('select', { 'aria-label': 'Сохранённая цепочка эффектов' });
    if (!S.fxPresets.length) select.appendChild(h('option', { value: '', text: 'Нет сохранённых цепочек' }));
    S.fxPresets.forEach(function (p) {
      select.appendChild(h('option', { value: p.id, text: p.name }));
    });
    var name = h('input', { type: 'text', maxlength: 40, placeholder: 'Название цепочки', value: t.name + ' FX', 'aria-label': 'Название цепочки эффектов' });
    var save = h('button', { class: 'sm', type: 'button', text: 'Сохранить цепочку' });
    var apply = h('button', { class: 'sm', type: 'button', text: 'Применить', disabled: !S.fxPresets.length });
    var remove = h('button', { class: 'sm danger', type: 'button', text: 'Удалить', disabled: !S.fxPresets.length });
    function selectedPreset() {
      return S.fxPresets.filter(function (p) { return p.id === select.value; })[0] || null;
    }
    save.addEventListener('click', function () {
      var label = name.value.trim().slice(0, 40);
      if (!label) { status('Укажи название цепочки эффектов.', true); name.focus(); return; }
      var existing = S.fxPresets.filter(function (p) { return p.name.toLocaleLowerCase() === label.toLocaleLowerCase(); })[0];
      var preset = { id: existing ? existing.id : 'fx-' + Date.now().toString(36), name: label, fx: E.copyTrackFx(t.fx) };
      if (existing) S.fxPresets = S.fxPresets.map(function (p) { return p.id === existing.id ? preset : p; });
      else {
        if (S.fxPresets.length >= 30) { status('Достигнут лимит: 30 цепочек. Удали ненужную.', true); return; }
        S.fxPresets.push(preset);
      }
      persistFxPresets();
      renderTracks();
      status(existing ? 'Цепочка «' + label + '» обновлена.' : 'Цепочка «' + label + '» сохранена.');
    });
    apply.addEventListener('click', function () {
      var preset = selectedPreset();
      if (!preset) { status('Сначала выбери сохранённую цепочку.', true); return; }
      t.fx = E.copyTrackFx(preset.fx);
      changed(true);
      status('Цепочка «' + preset.name + '» применена к дорожке «' + t.name + '».');
    });
    remove.addEventListener('click', function () {
      var preset = selectedPreset();
      if (!preset) { status('Выбери цепочку для удаления.', true); return; }
      if (!window.confirm('Удалить сохранённую цепочку «' + preset.name + '»?')) return;
      S.fxPresets = S.fxPresets.filter(function (p) { return p.id !== preset.id; });
      persistFxPresets();
      renderTracks();
      status('Цепочка «' + preset.name + '» удалена.');
    });
    return h('div', { class: 'fx-presets' },
      h('div', { class: 'row' }, name, save),
      h('div', { class: 'row' }, select, apply, remove));
  }

  var automationClipboard = null;
  // Selection is UI-only state; it is deliberately not written into project files.
  var timelineAutomationSelections = Object.create(null);

  function automationControls(t) {
    var wrap = h('details', { class: 'track-eq' }, h('summary', { text: 'Автоматизация · громкость, панорама и эффекты' }));
    var lanes = [
      { id: 'gain', title: 'Громкость', min: -40, max: 6, step: 0.5, current: function () { return t.gainDb; }, unit: 'дБ' },
      { id: 'pan', title: 'Панорама', min: -1, max: 1, step: 0.05, current: function () { return t.pan; }, unit: 'L/R' },
      { id: 'delay', title: 'Delay · уровень', min: 0, max: 100, step: 5, current: function () { return t.fx.delayMix; }, unit: '%' },
      { id: 'reverb', title: 'Reverb · уровень', min: 0, max: 100, step: 5, current: function () { return t.fx.reverb; }, unit: '%' },
      { id: 'low', title: 'EQ · низкие', min: -12, max: 12, step: 0.5, current: function () { return t.fx.low; }, unit: 'дБ' },
      { id: 'mid', title: 'EQ · средние', min: -12, max: 12, step: 0.5, current: function () { return t.fx.mid; }, unit: 'дБ' },
      { id: 'high', title: 'EQ · высокие', min: -12, max: 12, step: 0.5, current: function () { return t.fx.high; }, unit: 'дБ' },
      { id: 'comp', title: 'Компрессор · сила', min: 0, max: 100, step: 5, current: function () { return t.fx.comp; }, unit: '%' }
    ];
    lanes.forEach(function (lane) {
      var points = t.automation[lane.id] || [];
      var add = h('button', { class: 'sm', type: 'button', text: '＋ ' + lane.title });
      add.addEventListener('click', function () {
        var time = Math.round(curPos() * 100) / 100;
        if (points.length >= 200) { status('Лимит автоматизации — 200 точек на параметр.', true); return; }
        points.push({ time: time, value: lane.current() });
        t.automation[lane.id] = E.normalizeAutomationPoints(points, lane.min, lane.max);
        changed(true);
        status(lane.title + ': точка добавлена на ' + time.toFixed(2) + ' с.');
      });
      var copyCurve = h('button', { class: 'sm', type: 'button', text: 'Копировать' });
      var pasteCurve = h('button', { class: 'sm', type: 'button', text: 'Вставить' });
      copyCurve.disabled = points.length === 0;
      copyCurve.addEventListener('click', function () {
        automationClipboard = { id: lane.id, points: points.map(function (p) { return { time: p.time, value: p.value }; }) };
        status('Кривая «' + lane.title + '» скопирована. Вставить можно в такую же полосу другой дорожки.');
      });
      pasteCurve.addEventListener('click', function () {
        if (!automationClipboard || automationClipboard.id !== lane.id) {
          status('Сначала скопируй кривую этого же параметра.', true); return;
        }
        if (automationClipboard.points.length > 200) { status('В буфере слишком много точек.', true); return; }
        points = E.normalizeAutomationPoints(automationClipboard.points.map(function (p) { return { time: p.time, value: p.value }; }), lane.min, lane.max);
        t.automation[lane.id] = points;
        changed(true);
        status('Кривая «' + lane.title + '» вставлена в дорожку «' + t.name + '».');
      });
      wrap.appendChild(h('div', { class: 'row' },
        h('span', { class: 'small', text: lane.title + ' · ' + points.length + ' точек' }),
        add, copyCurve, pasteCurve));

      var zoom = h('input', { type: 'range', min: 1, max: 4, step: 1, value: 1, 'aria-label': 'Масштаб временной шкалы: ' + lane.title });
      var zoomLabel = h('span', { class: 'small', text: '1×' });
      wrap.appendChild(h('div', { class: 'row' }, h('span', { class: 'small', text: 'Масштаб' }), zoom, zoomLabel));
      var curve = h('canvas', { class: 'automation-curve', width: 720, height: 76, role: 'img', 'aria-label': 'Кривая автоматизации: ' + lane.title + '. Коснись линии, чтобы добавить точку, и перетаскивай точки.' });
      var curveBox = h('div', { class: 'automation-curve-wrap' }, curve);
      wrap.appendChild(curveBox);
      function drawCurve() {
        var dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
        var width = Math.max(280, Math.round(curve.clientWidth * dpr));
        var height = Math.round(76 * dpr);
        if (curve.width !== width || curve.height !== height) { curve.width = width; curve.height = height; }
        var c = curve.getContext('2d');
        if (!c) return;
        c.clearRect(0, 0, width, height);
        c.strokeStyle = 'rgba(168,163,127,.22)'; c.lineWidth = dpr;
        for (var g = 1; g < 4; g++) { var gy = height * g / 4; c.beginPath(); c.moveTo(0, gy); c.lineTo(width, gy); c.stroke(); }
        var duration = Math.max(1, projDur() / Math.pow(2, Number(zoom.value) - 1));
        var sorted = points.filter(function (p) { return p.time <= duration; }).slice().sort(function (a, b) { return a.time - b.time; });
        function px(p) { return clamp(p.time / duration, 0, 1) * (width - 18 * dpr) + 9 * dpr; }
        function py(p) { return 7 * dpr + (1 - (p.value - lane.min) / (lane.max - lane.min)) * (height - 14 * dpr); }
        if (sorted.length) {
          c.strokeStyle = '#fcee0a'; c.lineWidth = 2.2 * dpr; c.beginPath();
          sorted.forEach(function (p, i) { var x = px(p), y = py(p); if (!i) c.moveTo(x, y); else c.lineTo(x, y); });
          c.stroke();
          sorted.forEach(function (p) {
            c.beginPath(); c.arc(px(p), py(p), 5 * dpr, 0, Math.PI * 2);
            c.fillStyle = '#fcee0a'; c.fill(); c.lineWidth = 1.5 * dpr; c.strokeStyle = '#17160e'; c.stroke();
          });
        } else {
          c.fillStyle = 'rgba(168,163,127,.85)'; c.font = (11 * dpr) + 'px sans-serif';
          c.fillText('Коснись графика, чтобы создать первую точку', 10 * dpr, height / 2 + 4 * dpr);
        }
      }
      var dragIndex = -1;
      function pointFromEvent(ev) {
        var rect = curve.getBoundingClientRect();
        var x = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        var y = clamp((ev.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
        var duration = Math.max(1, projDur() / Math.pow(2, Number(zoom.value) - 1));
        return { time: Math.round(x * duration * 100) / 100, value: Math.round((lane.max - y * (lane.max - lane.min)) / lane.step) * lane.step };
      }
      curve.addEventListener('pointerdown', function (ev) {
        if (ev.button !== undefined && ev.button !== 0) return;
        var rect = curve.getBoundingClientRect(), hit = -1, best = 18;
        points.forEach(function (p, i) {
          var duration = Math.max(1, projDur() / Math.pow(2, Number(zoom.value) - 1));
          var dx = (p.time / duration) * rect.width - (ev.clientX - rect.left);
          var dy = ((lane.max - p.value) / (lane.max - lane.min)) * rect.height - (ev.clientY - rect.top);
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < best) { best = dist; hit = i; }
        });
        if (hit < 0) {
          if (points.length >= 200) { status('Лимит автоматизации — 200 точек на параметр.', true); return; }
          points.push(pointFromEvent(ev)); hit = points.length - 1;
        }
        dragIndex = hit;
        if (curve.setPointerCapture) curve.setPointerCapture(ev.pointerId);
        ev.preventDefault(); drawCurve();
      });
      curve.addEventListener('pointermove', function (ev) {
        if (dragIndex < 0) return;
        var p = pointFromEvent(ev);
        points[dragIndex].time = p.time;
        points[dragIndex].value = clamp(p.value, lane.min, lane.max);
        drawCurve(); ev.preventDefault();
      });
      function finishDrag() {
        if (dragIndex < 0) return;
        dragIndex = -1;
        t.automation[lane.id] = E.normalizeAutomationPoints(points, lane.min, lane.max);
        points = t.automation[lane.id];
        changed(true);
      }
      curve.addEventListener('pointerup', finishDrag);
      curve.addEventListener('pointercancel', finishDrag);
      zoom.addEventListener('input', function () {
        zoomLabel.textContent = Math.pow(2, Number(zoom.value) - 1) + '×';
        drawCurve();
      });
      drawCurve();

      points.forEach(function (point, index) {
        var time = h('input', { type: 'number', min: 0, step: 0.01, value: point.time.toFixed(2), style: 'width:82px', 'aria-label': lane.title + ', время точки' });
        var value = h('input', { type: 'number', min: lane.min, max: lane.max, step: lane.step, value: point.value, style: 'width:76px', 'aria-label': lane.title + ', значение точки' });
        var remove = h('button', { class: 'sm danger', type: 'button', text: '✕', 'aria-label': 'Удалить точку ' + (index + 1) });
        function update() {
          point.time = Math.max(0, parseFloat(time.value) || 0);
          point.value = clamp(parseFloat(value.value) || 0, lane.min, lane.max);
          t.automation[lane.id] = E.normalizeAutomationPoints(points, lane.min, lane.max);
          changed(true);
        }
        time.addEventListener('change', update);
        value.addEventListener('change', update);
        remove.addEventListener('click', function () {
          t.automation[lane.id] = points.filter(function (_, i) { return i !== index; });
          changed(true);
        });
        wrap.appendChild(h('div', { class: 'row' },
          h('span', { class: 'small', text: lane.title + ' · ' + (index + 1) }),
          h('label', { class: 'small', text: 'сек.' }), time,
          h('label', { class: 'small', text: lane.unit }), value, remove));
      });
    });
    var clear = h('button', { class: 'sm danger', type: 'button', text: 'Сбросить автоматизацию' });
    clear.addEventListener('click', function () {
      if (!window.confirm('Удалить все точки автоматизации этой дорожки?')) return;
      t.automation = { gain: [], pan: [], delay: [], reverb: [], low: [], mid: [], high: [], comp: [] };
      changed(true);
    });
    wrap.appendChild(h('div', { class: 'row' }, clear));
    wrap.appendChild(h('p', { class: 'hint', text: 'Точки задаются по времени проекта. Между ними параметры меняются плавно; хвосты Delay и Reverb учитываются в миксе.' }));
    return wrap;
  }

  if ($('snapGrid')) {
    $('snapGrid').addEventListener('change', function () {
      renderTracks();
      var label = $('snapGrid').options[$('snapGrid').selectedIndex].text;
      status('Музыкальная привязка: ' + label + '.');
    });
  }

  function crossfadeDurationControl(track, pair) {
    var initial = pair.active ? pair.fadeMs : (Number(track.crossfadeMs) || pair.fadeMs || 100);
    var output = h('output', { text: Math.round(initial) + ' мс' });
    var input = h('input', {
      type: 'range', min: 20, max: 3000, step: 10, value: initial,
      'aria-label': 'Длительность кроссфейда, миллисекунды'
    });
    input.addEventListener('input', function () {
      output.textContent = Math.round(Number(input.value)) + ' мс';
    });
    input.addEventListener('change', function () {
      applyAdjacentCrossfade(track, Number(input.value));
    });
    return h('div', { class: 'ctl crossfade-duration' },
      h('span', { text: pair.active ? 'Длительность перехода' : 'Длина кроссфейда' }),
      input, output);
  }

  function renderTracks() {
    var box = $('tracks');
    box.textContent = '';
    $('empty').hidden = S.tracks.length > 0;
    var anySolo = S.tracks.some(function (t) { return t.solo; });
    S.tracks.forEach(function (t) {
      var k = KINDS[t.kind];
      var off = anySolo ? !t.solo : t.mute;
      var crossfadePair = t.L ? findCrossfadePair(t) : null;
      var cv = h('canvas', { 'aria-hidden': 'true' });
      var lane = h('div', { class: 'lane', role: 'slider', tabindex: '0', 'aria-label': 'Волна дорожки ' + t.name + ': нажми для перехода; перетащи аудиоклип для перемещения; тяни края, чтобы изменить длину' }, cv, h('div', { class: 'ph' }));
      var automationMode = 'off';
      var automationGesture = null;
      t.timelineAutomationLane = 'off';
      var automationModeSelect = h('select', {
        class: 'sm automation-mode',
        'aria-label': 'Режим редактирования автоматизации дорожки ' + t.name,
        title: 'Выбери кривую для редактирования прямо на волновой форме'
      });
      var automationReadout = h('span', {
        class: 'automation-readout',
        text: '—',
        hidden: true
      });
      automationReadout.__automationTrack = t;
      automationReadout.__automationMode = 'off';
      var automationDeleteButton = h('button', {
        class: 'sm automation-delete',
        type: 'button',
        text: 'Удалить точку',
        disabled: true,
        'aria-label': 'Удалить выбранную точку автоматизации дорожки ' + t.name,
        title: 'Сначала коснись точки кривой, затем нажми эту кнопку'
      });
      function deleteSelectedAutomationPoint() {
        var selected = timelineAutomationSelections[t.id];
        if (!selected || selected.mode !== automationMode || automationMode === 'off') return;
        var points = t.automation && Array.isArray(t.automation[automationMode])
          ? t.automation[automationMode].slice() : [];
        var index = -1;
        for (var i = 0; i < points.length; i++) {
          if (Math.abs(points[i].time - selected.time) < 0.001 &&
              Math.abs(points[i].value - selected.value) < 0.001) {
            index = i;
            break;
          }
        }
        if (index < 0) {
          delete timelineAutomationSelections[t.id];
          automationDeleteButton.disabled = true;
          return;
        }
        points.splice(index, 1);
        if (!t.automation) t.automation = E.normalizeTrackAutomation({});
        t.automation[automationMode] = points;
        delete timelineAutomationSelections[t.id];
        automationDeleteButton.disabled = true;
        changed(false);
        drawLane(t, cv);
        status('Точка автоматизации удалена. Изменение сохранено и доступно для отмены.');
      }
      var automationOptions = [{ value:'off', label:'Авто: выкл' }];
      TIMELINE_AUTOMATION_LANES.forEach(function (option) {
        automationOptions.push({ value:option.value, label:option.optionLabel });
      });
      automationOptions.forEach(function (option) {
        automationModeSelect.appendChild(h('option', { value: option.value, text: option.label }));
      });
      automationModeSelect.addEventListener('change', function () {
        automationMode = timelineAutomationConfig(t, automationModeSelect.value)
          ? automationModeSelect.value : 'off';
        var activeAutomation = timelineAutomationConfig(t, automationMode);
        t.timelineAutomationLane = automationMode;
        automationReadout.__automationMode = automationMode;
        delete timelineAutomationSelections[t.id];
        automationDeleteButton.disabled = true;
        lane.classList.toggle('is-automation-mode', automationMode !== 'off');
        lane.setAttribute('aria-label', activeAutomation
          ? 'Редактирование автоматизации ' + activeAutomation.description +
            ' дорожки ' + t.name + ': коснись, чтобы добавить точку, или перетащи существующую'
          : 'Волна дорожки ' + t.name + ': нажми для перехода');
        drawLane(t, cv);
        updateClock();
        status(activeAutomation
          ? 'Режим автоматизации ' + activeAutomation.description +
            ': коснись волны, чтобы добавить точку, и перетаскивай точки для редактирования.'
          : 'Автоматизация на таймлайне выключена. Нажатие по волне снова устанавливает курсор.');
      });
      var trimLeftHandle = null, trimRightHandle = null;
      var fadeInCurveHandle = null, fadeOutCurveHandle = null, fadeCurveGesture = null;
      var trimGesture = null;
      var laneGesture = null;
      var slipMode = false, slipGesture = null, slipModeButton = null;
      var suppressSeekClick = false;
      if (t.L && (t.kind === 'file' || t.kind === 'voice')) {
        trimLeftHandle = h('button', { class: 'clip-trim-handle left', type: 'button', 'aria-label': 'Изменить начало фрагмента ' + t.name, title: 'Потяни, чтобы обрезать начало' });
        trimRightHandle = h('button', { class: 'clip-trim-handle right', type: 'button', 'aria-label': 'Изменить конец фрагмента ' + t.name, title: 'Потяни, чтобы обрезать конец' });
        lane.appendChild(trimLeftHandle);
        lane.appendChild(trimRightHandle);
        fadeInCurveHandle = h('button', { class: 'clip-fade-curve-handle in', type: 'button',
          'aria-label': 'Изменить кривую Fade In ' + t.name, title: 'Потяни вверх или вниз, чтобы изменить форму Fade In' });
        fadeOutCurveHandle = h('button', { class: 'clip-fade-curve-handle out', type: 'button',
          'aria-label': 'Изменить кривую Fade Out ' + t.name, title: 'Потяни вверх или вниз, чтобы изменить форму Fade Out' });
        lane.appendChild(fadeInCurveHandle);
        lane.appendChild(fadeOutCurveHandle);
      }
      function positionTrimHandles(leftSample, rightSample) {
        if (!trimLeftHandle || !trimRightHandle) return;
        var duration = Math.max(0.1, projDur());
        var left = leftSample == null ? clipStartSample(t) : leftSample;
        var right = rightSample == null ? clipEndSample(t) : rightSample;
        trimLeftHandle.style.left = (((t.offset / 1000 + left / RATE) / duration) * 100) + '%';
        trimRightHandle.style.left = (((t.offset / 1000 + right / RATE) / duration) * 100) + '%';
        positionFadeCurveHandles();
      }
      function positionFadeCurveHandles() {
        if (!fadeInCurveHandle || !fadeOutCurveHandle) return;
        var duration = Math.max(0.1, projDur());
        var height = Math.max(16, lane.clientHeight || 48);
        var length = clipLengthSamples(t);
        var maxFade = Math.floor(length / 2);
        var fadeInSamples = Math.min(maxFade, Math.round(clamp(Number(t.fadeInMs) || 0, 0, 3000) * RATE / 1000));
        var fadeOutSamples = Math.min(maxFade, Math.round(clamp(Number(t.fadeOutMs) || 0, 0, 3000) * RATE / 1000));
        var fadeInCurve = Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50;
        var fadeOutCurve = Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50;
        fadeInCurveHandle.hidden = fadeInSamples <= 1;
        fadeOutCurveHandle.hidden = fadeOutSamples <= 1;
        if (fadeInSamples > 1) {
          var inTime = trackStartSec(t) + fadeInSamples / (2 * RATE);
          var inGain = E.evaluateClipFadeGain(0.5, fadeInCurve, true);
          fadeInCurveHandle.style.left = (inTime / duration * 100) + '%';
          fadeInCurveHandle.style.top = (height - 4 - inGain * (height - 10)) + 'px';
        }
        if (fadeOutSamples > 1) {
          var outTime = trackStartSec(t) + (length - fadeOutSamples / 2) / RATE;
          var outGain = E.evaluateClipFadeGain(0.5, fadeOutCurve, false);
          fadeOutCurveHandle.style.left = (outTime / duration * 100) + '%';
          fadeOutCurveHandle.style.top = (height - 4 - outGain * (height - 10)) + 'px';
        }
      }
      function attachFadeCurveHandle(handle, side) {
        if (!handle) return;
        handle.addEventListener('pointerdown', function (ev) {
          if (!ev.isPrimary || (ev.pointerType === 'mouse' && ev.button !== 0) || S.rec || S.busy) return;
          ev.preventDefault();
          ev.stopPropagation();
          var rect = lane.getBoundingClientRect();
          if (!rect.height) return;
          var field = side === 'in' ? 'fadeInCurve' : 'fadeOutCurve';
          fadeCurveGesture = {
            pointerId: ev.pointerId, field: field, side: side, startY: ev.clientY,
            height: rect.height, startValue: Number.isFinite(t[field]) ? t[field] : 50, moved: false
          };
          suppressSeekClick = true;
          try { handle.setPointerCapture(ev.pointerId); } catch (error) { /* pointer capture недоступен */ }
        });
        handle.addEventListener('pointermove', function (ev) {
          var gesture = fadeCurveGesture;
          if (!gesture || gesture.pointerId !== ev.pointerId || gesture.side !== side) return;
          var dy = gesture.startY - ev.clientY;
          if (Math.abs(dy) < 2 && !gesture.moved) return;
          gesture.moved = true;
          ev.preventDefault();
          t[gesture.field] = Math.round(clamp(gesture.startValue + (dy / Math.max(1, gesture.height)) * 100, 0, 100));
          drawLane(t, cv);
          positionFadeCurveHandles();
        });
        function finishFadeCurve(ev, cancelled) {
          var gesture = fadeCurveGesture;
          if (!gesture || gesture.pointerId !== ev.pointerId || gesture.side !== side) return;
          fadeCurveGesture = null;
          if (cancelled) {
            t[gesture.field] = gesture.startValue;
            drawLane(t, cv);
            positionFadeCurveHandles();
          } else if (gesture.moved) {
            trackAudioCache.delete(t);
            changed(false, t.id);
            status((side === 'in' ? 'Кривая Fade In' : 'Кривая Fade Out') +
              ' изменена. Огибающая обновлена без изменения PCM.');
          }
          setTimeout(function () { suppressSeekClick = false; }, 0);
        }
        handle.addEventListener('pointerup', function (ev) { finishFadeCurve(ev, false); });
        handle.addEventListener('pointercancel', function (ev) { finishFadeCurve(ev, true); });
      }
      attachFadeCurveHandle(fadeInCurveHandle, 'in');
      attachFadeCurveHandle(fadeOutCurveHandle, 'out');
      positionTrimHandles();
      if (t.L && (t.kind === 'file' || t.kind === 'voice')) {
        slipModeButton = h('button', {
          class: 'sm',
          type: 'button',
          'aria-pressed': 'false',
          'aria-label': 'Включить режим Slip: перемещать аудио внутри клипа',
          title: 'Slip: перемести содержимое внутри клипа, не меняя его позицию и длину',
          text: 'Slip'
        });
        slipModeButton.addEventListener('click', function () {
          if (S.rec || S.busy) return;
          slipMode = !slipMode;
          slipModeButton.setAttribute('aria-pressed', String(slipMode));
          lane.classList.toggle('is-slip-mode', slipMode);
          status(slipMode
            ? 'Slip включён: перетаскивай волну, чтобы сдвинуть звук внутри клипа без перемещения самого клипа.'
            : 'Slip выключен: перетаскивание волны снова перемещает клип целиком.');
        });
        function attachTrimHandle(handle, edge) {
          handle.addEventListener('pointerdown', function (ev) {
            if (!ev.isPrimary || (ev.pointerType === 'mouse' && ev.button !== 0) || S.rec || S.busy) return;
            ev.preventDefault();
            ev.stopPropagation();
            var rect = lane.getBoundingClientRect();
            if (!rect.width) return;
            trimGesture = {
              pointerId: ev.pointerId,
              edge: edge,
              startX: ev.clientX,
              laneWidth: rect.width,
              projectDuration: projDur(),
              startSample: clipStartSample(t),
              endSample: clipEndSample(t),
              segmentStartSample: clipSegmentStartSample(t),
              segmentEndSample: clipSegmentEndSample(t),
              sample: edge === 'left' ? clipStartSample(t) : clipEndSample(t),
              moved: false
            };
            try { handle.setPointerCapture(ev.pointerId); } catch (error) { /* pointer capture недоступен */ }
          });
          handle.addEventListener('pointermove', function (ev) {
            var g = trimGesture;
            if (!g || g.pointerId !== ev.pointerId || g.edge !== edge) return;
            var dx = ev.clientX - g.startX;
            if (Math.abs(dx) < 3 && !g.moved) return;
            g.moved = true;
            ev.preventDefault();
            lane.classList.add('is-trimming');
            var deltaSamples = Math.round((dx / Math.max(1, g.laneWidth)) * g.projectDuration * RATE);
            var minSamples = Math.round(RATE * 0.02);
            g.sample = edge === 'left'
              ? clamp(g.startSample + deltaSamples, g.segmentStartSample, Math.max(g.segmentStartSample, g.endSample - minSamples))
              : clamp(g.endSample + deltaSamples, g.startSample + minSamples, g.segmentEndSample);
            t.previewTrimStartSample = edge === 'left' ? g.sample : g.startSample;
            t.previewTrimEndSample = edge === 'right' ? g.sample : g.endSample;
            drawLane(t, cv);
            positionTrimHandles(t.previewTrimStartSample, t.previewTrimEndSample);
          });
          function finishTrim(ev, cancelled) {
            var g = trimGesture;
            if (!g || g.pointerId !== ev.pointerId || g.edge !== edge) return;
            trimGesture = null;
            lane.classList.remove('is-trimming');
            suppressSeekClick = true;
            if (!cancelled && g.moved) {
              var nextStart = edge === 'left' ? g.sample : g.startSample;
              var nextEnd = edge === 'right' ? g.sample : g.endSample;
              try {
                setClipRegion(t, nextStart, nextEnd);
                delete t.previewTrimStartSample;
                delete t.previewTrimEndSample;
                changed(true, t.id);
                status((edge === 'left' ? 'Начало' : 'Конец') + ' фрагмента изменено без удаления исходного аудио. Границы сохранятся после перезапуска.');
              } catch (error) {
                delete t.previewTrimStartSample;
                delete t.previewTrimEndSample;
                drawLane(t, cv);
                positionTrimHandles();
                status(error && error.message ? error.message : 'Не удалось изменить границы фрагмента.', true);
              }
            } else {
              delete t.previewTrimStartSample;
              delete t.previewTrimEndSample;
              drawLane(t, cv);
              positionTrimHandles();
            }
            setTimeout(function () { suppressSeekClick = false; }, 0);
          }
          handle.addEventListener('pointerup', function (ev) { finishTrim(ev, false); });
          handle.addEventListener('pointercancel', function (ev) { finishTrim(ev, true); });
        }
        attachTrimHandle(trimLeftHandle, 'left');
        attachTrimHandle(trimRightHandle, 'right');
        lane.addEventListener('pointerdown', function (ev) {
          if (!ev.isPrimary || (ev.pointerType === 'mouse' && ev.button !== 0) || S.rec || S.busy) return;
          if (automationMode !== 'off') return;
          var rect = lane.getBoundingClientRect();
          if (!rect.width) return;
          var duration = projDur();
          var timeAtPointer = ((ev.clientX - rect.left) / rect.width) * duration;
          var clipStart = trackStartSec(t);
          var clipEnd = clipStart + clipLengthSamples(t) / RATE;
          // Начинать перетаскивание можно только на самом клипе, а не на пустой области дорожки.
          if (timeAtPointer < clipStart || timeAtPointer > clipEnd) return;
          if (slipMode) {
            slipGesture = {
              pointerId: ev.pointerId,
              startX: ev.clientX,
              startY: ev.clientY,
              laneWidth: rect.width,
              projectDuration: duration,
              startOffset: t.offset,
              startSample: clipStartSample(t),
              endSample: clipEndSample(t),
              segmentStartSample: clipSegmentStartSample(t),
              segmentEndSample: clipSegmentEndSample(t),
              moved: false
            };
            ev.preventDefault();
            try { lane.setPointerCapture(ev.pointerId); } catch (error) { /* pointer capture недоступен */ }
            return;
          }
          laneGesture = {
            pointerId: ev.pointerId,
            startX: ev.clientX,
            startY: ev.clientY,
            startOffset: t.offset,
            laneWidth: rect.width,
            projectDuration: duration,
            moved: false
          };
          try { lane.setPointerCapture(ev.pointerId); } catch (error) { /* pointer capture недоступен */ }
        });
        lane.addEventListener('pointermove', function (ev) {
          var sg = slipGesture;
          if (sg && sg.pointerId === ev.pointerId) {
            var slipDx = ev.clientX - sg.startX;
            var slipDy = ev.clientY - sg.startY;
            if (!sg.moved && Math.abs(slipDx) > 7 && Math.abs(slipDx) > Math.abs(slipDy)) {
              sg.moved = true;
              suppressSeekClick = true;
              lane.classList.add('is-slipping');
            } else if (!sg.moved && Math.abs(slipDy) > 10 && Math.abs(slipDy) >= Math.abs(slipDx)) {
              slipGesture = null;
              return;
            }
            if (!sg.moved) return;
            ev.preventDefault();
            var requestedSamples = Math.round((slipDx / Math.max(1, sg.laneWidth)) * sg.projectDuration * RATE);
            var gridMode = $('snapGrid') ? $('snapGrid').value : 'off';
            var snapSamples = gridMode === 'off'
              ? 1
              : Math.max(1, Math.round(E.timelineSnapMs(S.bpm, gridMode) * RATE / 1000));
            requestedSamples = Math.round(requestedSamples / snapSamples) * snapSamples;
            try {
              var slip = E.slipClipRegion(
                sg.startSample, sg.endSample,
                sg.segmentStartSample, sg.segmentEndSample,
                requestedSamples, sg.startOffset, RATE, -2000, MAX_PROJECT_SECONDS * 1000
              );
              t.offset = slip.offsetMs;
              setClipRegion(t, slip.startSample, slip.endSample);
              drawLane(t, cv);
              positionTrimHandles();
            } catch (error) {
              status(error && error.message ? error.message : 'Не удалось сдвинуть содержимое клипа.', true);
            }
            return;
          }
          var g = laneGesture;
          if (!g || g.pointerId !== ev.pointerId) return;
          var dx = ev.clientX - g.startX;
          var dy = ev.clientY - g.startY;
          if (!g.moved && Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy)) {
            g.moved = true;
            suppressSeekClick = true;
            lane.classList.add('is-dragging');
          } else if (!g.moved && Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
            laneGesture = null;
            return;
          }
          if (!g.moved) return;
          ev.preventDefault();
          t.offset = E.moveTrackOffset(
            g.startOffset,
            (dx / Math.max(1, g.laneWidth)) * g.projectDuration * 1000,
            -2000,
            MAX_PROJECT_SECONDS * 1000,
            E.timelineSnapMs(S.bpm, $('snapGrid') ? $('snapGrid').value : 'off')
          );
          drawLane(t, cv);
          positionTrimHandles();
        });
        lane.addEventListener('pointerup', function (ev) {
          var sg = slipGesture;
          if (sg && sg.pointerId === ev.pointerId) {
            slipGesture = null;
            lane.classList.remove('is-slipping');
            if (sg.moved) {
              suppressSeekClick = true;
              if (t.offset !== sg.startOffset ||
                  clipStartSample(t) !== sg.startSample ||
                  clipEndSample(t) !== sg.endSample) {
                changed(false, t.id);
                if (trimStart) trimStart.value = (clipStartSample(t) / RATE).toFixed(3);
                if (trimEnd) trimEnd.value = (clipEndSample(t) / RATE).toFixed(3);
                drawLane(t, cv);
                positionTrimHandles();
                status('Содержимое перемещено внутри клипа. Позиция и длительность на таймлайне сохранены; действие можно отменить.');
              } else {
                drawLane(t, cv);
                positionTrimHandles();
              }
              setTimeout(function () { suppressSeekClick = false; }, 0);
            }
            return;
          }
          var g = laneGesture;
          if (!g || g.pointerId !== ev.pointerId) return;
          laneGesture = null;
          lane.classList.remove('is-dragging');
          if (g.moved) {
            suppressSeekClick = true;
            if (Math.abs(t.offset - g.startOffset) >= 0.01) {
              changed(false);
              status('Аудиоклип перемещён на ' + Math.round(t.offset) + ' мс. Перемещение можно отменить.');
            }
            // Сброс после возможного click-события, создаваемого браузером за pointerup.
            setTimeout(function () { suppressSeekClick = false; }, 0);
          }
        });
        lane.addEventListener('pointercancel', function (ev) {
          var sg = slipGesture;
          if (sg && sg.pointerId === ev.pointerId) {
            slipGesture = null;
            lane.classList.remove('is-slipping');
            if (sg.moved) {
              t.offset = sg.startOffset;
              setClipRegion(t, sg.startSample, sg.endSample);
              drawLane(t, cv);
              positionTrimHandles();
            }
            suppressSeekClick = false;
            return;
          }
          var g = laneGesture;
          if (!g || g.pointerId !== ev.pointerId) return;
          laneGesture = null;
          lane.classList.remove('is-dragging');
          if (g.moved) {
            t.offset = g.startOffset;
            drawLane(t, cv);
            positionTrimHandles();
          }
          suppressSeekClick = false;
        });
      }
      lane.addEventListener('pointerdown', function (ev) {
        if (automationMode === 'off' || !ev.isPrimary ||
            (ev.pointerType === 'mouse' && ev.button !== 0) || S.rec || S.busy) return;
        var definition = timelineAutomationConfig(t, automationMode);
        if (!definition) return;
        var rect = lane.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var duration = Math.max(0.1, projDur());
        var points = t.automation && Array.isArray(t.automation[automationMode])
          ? t.automation[automationMode] : [];
        var selectionBefore = timelineAutomationSelections[t.id]
          ? {
              mode: timelineAutomationSelections[t.id].mode,
              time: timelineAutomationSelections[t.id].time,
              value: timelineAutomationSelections[t.id].value
            } : null;
        var hit = -1, best = 15;
        points.forEach(function (point, index) {
          var px = (point.time / duration) * rect.width;
          var py = (1 - (point.value - definition.min) /
            (definition.max - definition.min)) * rect.height;
          var dx = px - (ev.clientX - rect.left);
          var dy = py - (ev.clientY - rect.top);
          var distance = Math.sqrt(dx * dx + dy * dy);
          if (distance < best) { best = distance; hit = index; }
        });
        if (hit < 0 && points.length >= 200) {
          status('Лимит автоматизации — 200 точек на параметр.', true);
          return;
        }
        var draft = points.map(function (point) { return { time: point.time, value: point.value }; });
        var added = hit < 0;
        var pointIndex = hit;
        var snapMode = $('snapGrid') ? $('snapGrid').value : 'off';
        var snapSeconds = snapMode === 'off' ? 0.01 : E.timelineSnapMs(S.bpm, snapMode) / 1000;
        var x = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
        var y = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
        var time = Math.max(0, x * duration);
        time = Math.max(0, Math.round(time / snapSeconds) * snapSeconds);
        var value = definition.max - y * (definition.max - definition.min);
        value = clamp(Math.round(value / definition.step) * definition.step, definition.min, definition.max);
        if (added) {
          draft.push({ time: time, value: value });
          pointIndex = draft.length - 1;
        }
        var selectedPoint = draft[pointIndex];
        if (selectedPoint) {
          timelineAutomationSelections[t.id] = {
            mode: automationMode, time: selectedPoint.time, value: selectedPoint.value
          };
          automationDeleteButton.disabled = false;
        }
        automationGesture = {
          pointerId: ev.pointerId,
          mode: automationMode,
          label: definition.description,
          min: definition.min,
          max: definition.max,
          step: definition.step,
          duration: duration,
          added: added,
          moved: false,
          pointIndex: pointIndex,
          selectionBefore: selectionBefore,
          originalPoints: points.map(function (point) { return { time: point.time, value: point.value }; }),
          points: draft
        };
        t.timelineAutomationPreview = { mode: automationMode, points: draft };
        suppressSeekClick = true;
        try { lane.focus({ preventScroll: true }); } catch (error) { lane.focus(); }
        try { lane.setPointerCapture(ev.pointerId); } catch (error) { /* pointer capture недоступен */ }
        drawLane(t, cv);
        ev.preventDefault();
      });
      lane.addEventListener('pointermove', function (ev) {
        var gesture = automationGesture;
        if (!gesture || gesture.pointerId !== ev.pointerId) return;
        var rect = lane.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var x = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
        var y = clamp((ev.clientY - rect.top) / rect.height, 0, 1);
        var snapMode = $('snapGrid') ? $('snapGrid').value : 'off';
        var snapSeconds = snapMode === 'off' ? 0.01 : E.timelineSnapMs(S.bpm, snapMode) / 1000;
        var time = Math.max(0, x * gesture.duration);
        time = Math.max(0, Math.round(time / snapSeconds) * snapSeconds);
        var value = gesture.max - y * (gesture.max - gesture.min);
        value = clamp(Math.round(value / gesture.step) * gesture.step, gesture.min, gesture.max);
        var point = gesture.points[gesture.pointIndex];
        if (!point) return;
        if (Math.abs(time - point.time) >= 0.001 || Math.abs(value - point.value) >= 0.001) {
          gesture.moved = true;
          point.time = time;
          point.value = value;
          timelineAutomationSelections[t.id] = {
            mode: gesture.mode, time: point.time, value: point.value
          };
          automationDeleteButton.disabled = false;
          t.timelineAutomationPreview = { mode: gesture.mode, points: gesture.points };
          drawLane(t, cv);
        }
        ev.preventDefault();
      });
      function finishAutomationGesture(ev, cancelled) {
        var gesture = automationGesture;
        if (!gesture || gesture.pointerId !== ev.pointerId) return;
        automationGesture = null;
        delete t.timelineAutomationPreview;
        if (cancelled) {
          if (gesture.selectionBefore) timelineAutomationSelections[t.id] = gesture.selectionBefore;
          else delete timelineAutomationSelections[t.id];
          automationDeleteButton.disabled = !timelineAutomationSelections[t.id];
          drawLane(t, cv);
        } else if (gesture.added || gesture.moved) {
          var normalized = E.normalizeAutomationPoints(
            gesture.points, gesture.min, gesture.max
          );
          if (!t.automation) t.automation = E.normalizeTrackAutomation({});
          t.automation[gesture.mode] = normalized;
          var committedPoint = gesture.points[gesture.pointIndex];
          var selectedCommittedPoint = committedPoint && normalized.filter(function (point) {
            return Math.abs(point.time - committedPoint.time) < 0.001 &&
              Math.abs(point.value - committedPoint.value) < 0.001;
          })[0];
          if (selectedCommittedPoint) {
            timelineAutomationSelections[t.id] = {
              mode: gesture.mode,
              time: selectedCommittedPoint.time,
              value: selectedCommittedPoint.value
            };
            automationDeleteButton.disabled = false;
          } else {
            delete timelineAutomationSelections[t.id];
            automationDeleteButton.disabled = true;
          }
          changed(false);
          drawLane(t, cv);
          status((gesture.added ? 'Точка добавлена: ' : 'Точка перемещена: ') +
            gesture.label + ', ' + normalized.length +
            ' точек. Изменение сохранено и доступно для отмены.');
        } else {
          drawLane(t, cv);
        }
        setTimeout(function () { suppressSeekClick = false; }, 0);
      }
      lane.addEventListener('pointerup', function (ev) { finishAutomationGesture(ev, false); });
      lane.addEventListener('pointercancel', function (ev) { finishAutomationGesture(ev, true); });
      lane.addEventListener('keydown', function (ev) {
        if (automationMode === 'off' || (ev.key !== 'Delete' && ev.key !== 'Backspace') ||
            !timelineAutomationSelections[t.id]) return;
        deleteSelectedAutomationPoint();
        ev.preventDefault();
        ev.stopPropagation();
      });
      automationDeleteButton.addEventListener('click', deleteSelectedAutomationPoint);
      lane.addEventListener('click', function (ev) {
        if (automationMode !== 'off') {
          ev.preventDefault();
          return;
        }
        if (suppressSeekClick) {
          suppressSeekClick = false;
          ev.preventDefault();
          return;
        }
        var r = lane.getBoundingClientRect();
        if (r.width) seekTo(((ev.clientX - r.left) / r.width) * projDur());
      });
      var metadataLabel = [t.artist, t.album].filter(function (value) {
        return typeof value === 'string' && value.trim();
      }).map(function (value) { return value.trim().slice(0, 120); }).join(' · ');
      var trackIdentity = metadataLabel
        ? h('div', { class: 'track-identity' },
            h('span', { class: 'name', text: t.name }),
            h('span', {
              class: 'track-meta',
              text: metadataLabel,
              title: metadataLabel,
              'aria-label': 'Исполнитель и альбом: ' + metadataLabel
            }))
        : h('span', { class: 'name', text: t.name });
      var metadataButton = null;
      var metadataEditor = null;
      var metadataEditorId = 'track-meta-editor-' + t.id;
      var card = null;
      function closeTrackMetadataEditor(restoreFocus) {
        if (metadataEditor && metadataEditor.parentNode) metadataEditor.parentNode.removeChild(metadataEditor);
        metadataEditor = null;
        if (metadataButton) {
          metadataButton.setAttribute('aria-expanded', 'false');
          metadataButton.removeAttribute('aria-controls');
          if (restoreFocus && typeof metadataButton.focus === 'function') metadataButton.focus();
        }
      }
      function toggleTrackMetadataEditor() {
        if (metadataEditor) {
          closeTrackMetadataEditor(true);
          return;
        }
        var artistInput = h('input', {
          type: 'text', maxLength: 120, value: t.artist || '', autocomplete: 'off',
          'aria-label': 'Исполнитель'
        });
        var albumInput = h('input', {
          type: 'text', maxLength: 120, value: t.album || '', autocomplete: 'off',
          'aria-label': 'Альбом'
        });
        var saveButton = h('button', {
          class: 'sm', type: 'button', text: 'Сохранить',
          onclick: function () {
            t.artist = E.normalizeTrackMetadataField(artistInput.value);
            t.album = E.normalizeTrackMetadataField(albumInput.value);
            var savedTrackId = t.id;
            closeTrackMetadataEditor(false);
            changed(true, t.id);
            window.requestAnimationFrame(function () {
              var nextButton = document.querySelector('[data-track-meta-id="' + savedTrackId + '"]');
              if (nextButton && typeof nextButton.focus === 'function') nextButton.focus();
            });
            status('Метаданные сохранены в проекте. Исходный аудиофайл не изменён.');
          }
        });
        var cancelButton = h('button', {
          class: 'sm', type: 'button', text: 'Отмена',
          onclick: function () { closeTrackMetadataEditor(true); }
        });
        metadataEditor = h('div', {
          id: metadataEditorId,
          class: 'track-meta-editor', role: 'group',
          'aria-label': 'Редактирование метаданных дорожки ' + t.name
        },
          h('label', { class: 'track-meta-field' }, h('span', { text: 'Исполнитель' }), artistInput),
          h('label', { class: 'track-meta-field' }, h('span', { text: 'Альбом' }), albumInput),
          h('div', { class: 'track-meta-actions' }, saveButton, cancelButton)
        );
        metadataEditor.addEventListener('keydown', function (ev) {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            closeTrackMetadataEditor(true);
          }
        });
        if (!card) {
          metadataEditor = null;
          return;
        }
        card.insertBefore(metadataEditor, lane);
        if (metadataButton) {
          metadataButton.setAttribute('aria-controls', metadataEditorId);
          metadataButton.setAttribute('aria-expanded', 'true');
        }
        artistInput.focus();
      }
      metadataButton = t.L && t.kind === 'file' ? h('button', {
        class: 'sm', type: 'button', text: 'Теги', 'aria-expanded': 'false',
        'data-track-meta-id': String(t.id),
        'aria-label': 'Редактировать исполнителя и альбом дорожки ' + t.name,
        onclick: toggleTrackMetadataEditor
      }) : null;
      var head = h('div', { class: 'head' },
        h('span', { class: 'kind', text: k.label }),
        trackIdentity,
        automationModeSelect,
        automationReadout,
        automationDeleteButton,
        h('button', { class: 'sm', type: 'button', 'aria-pressed': String(t.mute), 'aria-label': 'Выключить звук дорожки ' + t.name, text: 'M', onclick: function () { t.mute = !t.mute; changed(true); } }),
        h('button', { class: 'sm', type: 'button', 'aria-pressed': String(t.solo), 'aria-label': 'Слушать только дорожку ' + t.name, text: 'S', onclick: function () { t.solo = !t.solo; changed(true); } }),
        genKind(t) ? h('button', { class: 'sm', type: 'button', 'aria-label': 'Изменить дорожку ' + t.name, text: 'Изм.', onclick: function () { openPanel(t.kind === 'sound' && t.params && t.params.sound === 'pianoRoll' ? 'piano' : t.kind, t.id); } }) : null,
        slipModeButton,
        metadataButton,
        (t.L && (t.kind === 'file' || t.kind === 'voice')) ? h('button', {
          class: 'sm', type: 'button', text: 'WAV',
          'aria-label': 'Экспортировать обработанную дорожку ' + t.name + ' в WAV с тегами',
          onclick: function () { exportTrackWav(t); }
        }) : null,
        (t.L && (t.kind === 'file' || t.kind === 'voice')) ? h('button', { class: 'sm', type: 'button', 'aria-label': 'Создать копию аудиоклипа ' + t.name, text: 'Копия', onclick: function () { duplicateAudioClip(t); } }) : null,
        (t.L && (t.kind === 'file' || t.kind === 'voice')) ? h('button', { class: 'sm', type: 'button', 'aria-label': 'Разрезать аудиодорожку ' + t.name + ' в позиции курсора', text: 'Разрезать', onclick: function () { splitTrack(t); } }) : null,
        (t.L && findJoinableAudioPair(t)) ? h('button', { class: 'sm', type: 'button', 'aria-label': 'Объединить смежные аудиофрагменты с дорожкой ' + t.name, text: 'Объединить', onclick: function () { joinAdjacentTracks(t); } }) : null,
        (t.L && crossfadePair) ? h('button', { class: 'sm', type: 'button', 'aria-label': 'Создать или настроить кроссфейд с соседним аудиоклипом', text: crossfadePair.active ? 'Настроить переход' : 'Кроссфейд', onclick: function () { applyAdjacentCrossfade(t, crossfadePair.active ? crossfadePair.fadeMs : (Number(t.crossfadeMs) || crossfadePair.fadeMs || 100)); } }) : null,
        h('button', { class: 'sm danger', type: 'button', 'aria-label': 'Удалить дорожку ' + t.name, text: '✕', onclick: function () { removeTrack(t.id); } }));
      card = h('div', { class: 'track' + (off ? ' off' : '') }, head, lane,
        crossfadePair ? crossfadeDurationControl(t, crossfadePair) : null,
        slider('Громкость', -40, 6, 0.5, t.gainDb, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.gainDb = v; changed(false); drawLane(t, cv); }),
        slider('Панорама', -1, 1, 0.05, t.pan, function (v) { return Math.abs(v) < 0.03 ? 'центр' : (v < 0 ? 'Л ' : 'П ') + Math.round(Math.abs(v) * 100); }, function (v) { t.pan = v; changed(false); }),
        slider('Сдвиг', -2000, 8000, 10, t.offset + clipStartSample(t) / RATE * 1000, function (v) { return v + ' мс'; }, function (v) { t.offset = v - clipStartSample(t) / RATE * 1000; changed(false); drawLane(t, cv); positionTrimHandles(); }));
      var eq = h('details', { class: 'track-eq' },
        h('summary', { text: 'Обработка дорожки · EQ, компрессор, Delay и Reverb' }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// Транспозиция')),
        slider('Тон (полутоны)', -12, 12, 1, t.fx.pitchSemitones || 0, function (v) { return v === 0 ? '0 (оригинал)' : (v > 0 ? '+' : '') + v + ' пт'; }, function (v) { t.fx.pitchSemitones = v; changed(false); }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// EQ 3-полоса')),
        slider('Низ', -12, 12, 0.5, t.fx.low, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.low = v; changed(false); }),
        slider('Середина', -12, 12, 0.5, t.fx.mid, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.mid = v; changed(false); }),
        slider('Верх', -12, 12, 0.5, t.fx.high, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.high = v; changed(false); }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// EQ 5-полоса (параметрический)')),
        slider('80 Гц (суббас)', -15, 15, 0.5, t.fx.eq5b1 || 0, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.eq5b1 = v; changed(false); }),
        slider('250 Гц (бас)', -15, 15, 0.5, t.fx.eq5b2 || 0, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.eq5b2 = v; changed(false); }),
        slider('1 кГц (средние)', -15, 15, 0.5, t.fx.eq5b3 || 0, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.eq5b3 = v; changed(false); }),
        slider('4 кГц (верхние средние)', -15, 15, 0.5, t.fx.eq5b4 || 0, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.eq5b4 = v; changed(false); }),
        slider('12 кГц (воздух)', -15, 15, 0.5, t.fx.eq5b5 || 0, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; }, function (v) { t.fx.eq5b5 = v; changed(false); }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// Шумоподавление и динамика')),
        slider('Шумовой гейт (порог)', -80, -10, 1, t.fx.gateThreshold != null ? t.fx.gateThreshold : -80, function (v) { return v <= -79 ? 'выкл' : v + ' дБ'; }, function (v) { t.fx.gateThreshold = v; changed(false); }),
        slider('Компрессор', 0, 100, 5, t.fx.comp, function (v) { return v === 0 ? 'выключен' : v + '%'; }, function (v) { t.fx.comp = v; changed(false); }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// Дисторшн · хорус · флэнджер')),
        slider('Дисторшн · насыщение', 0, 100, 1, t.fx.drive || 0, function (v) { return v === 0 ? 'выкл' : v + '%'; }, function (v) { t.fx.drive = v; changed(false); }),
        slider('Хорус · глубина', 0, 100, 1, t.fx.chorusDepth || 0, function (v) { return v === 0 ? 'выкл' : v + '%'; }, function (v) { t.fx.chorusDepth = v; changed(false); }),
        slider('Флэнджер · глубина', 0, 100, 1, t.fx.flangerDepth || 0, function (v) { return v === 0 ? 'выкл' : v + '%'; }, function (v) { t.fx.flangerDepth = v; changed(false); }),
        h('div', { style: 'font:600 11px var(--mono,monospace);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:4px 0 2px' }, document.createTextNode('// Delay и Reverb')),
        slider('Delay · уровень эха', 0, 100, 5, t.fx.delayMix, function (v) { return v + '%'; }, function (v) { t.fx.delayMix = v; changed(false); }),
        slider('Delay · время', 40, 700, 10, t.fx.delayTimeMs, function (v) { return Math.round(v) + ' мс'; }, function (v) { t.fx.delayTimeMs = v; changed(false); }),
        slider('Delay · обратная связь', 0, 80, 5, t.fx.delayFeedback, function (v) { return v + '%'; }, function (v) { t.fx.delayFeedback = v; changed(false); }),
        slider('Reverb · пространство', 0, 100, 5, t.fx.reverb, function (v) { return v + '%'; }, function (v) { t.fx.reverb = v; changed(false); }));
      card.appendChild(eq);
      card.appendChild(automationControls(t));
      card.appendChild(fxPresetControls(t));
      card.style.setProperty('--tc', k.color);
      if (genKind(t)) {
        var rep = h('input', { type: 'number', min: 1, max: Number.MAX_SAFE_INTEGER, value: t.repeats, inputmode: 'numeric', style: 'width:72px', 'aria-label': 'Сколько раз повторить' });
        rep.addEventListener('change', function () {
          t.repeats = parseInt(rep.value, 10) || 1;
          clampRepeats(t);
          changed(true);
        });
        card.appendChild(h('div', { class: 'row' }, h('label', { text: 'Повторов' }), rep, h('span', { class: 'muted small', text: unitSec(t).toFixed(1) + ' с каждый, всего ' + (unitSec(t) * t.repeats).toFixed(1) + ' с' })));
      } else {
        var row = h('div', { class: 'row' });
        if (t.L && (t.kind === 'file' || t.kind === 'voice')) {
          var durationSec = t.L.length / RATE;
          var trimStart = h('input', { type: 'number', min: clipSegmentStartSample(t) / RATE, max: Math.max(clipSegmentStartSample(t), clipEndSample(t) - Math.round(RATE * 0.02)) / RATE, step: 0.001, value: (clipStartSample(t) / RATE).toFixed(3), inputmode: 'decimal', 'aria-label': 'Начало фрагмента, секунды', style: 'width:86px' });
          var trimEnd = h('input', { type: 'number', min: (clipStartSample(t) + Math.round(RATE * 0.02)) / RATE, max: clipSegmentEndSample(t) / RATE, step: 0.001, value: (clipEndSample(t) / RATE).toFixed(3), inputmode: 'decimal', 'aria-label': 'Конец фрагмента, секунды', style: 'width:86px' });
          var trimButton = h('button', { class: 'sm', type: 'button', text: 'Применить границы', onclick: function () {
            try {
              var fromSample = Math.round(Number(trimStart.value) * RATE);
              var toSample = Math.round(Number(trimEnd.value) * RATE);
              setClipRegion(t, fromSample, toSample);
              changed(true, t.id);
              status('Границы фрагмента обновлены. Исходный аудиофайл сохранён полностью; края можно вернуть.');
            } catch (error) {
              status(error && error.message ? error.message : 'Не удалось изменить границы фрагмента.', true);
            }
          } });
          var resetTrim = h('button', { class: 'sm', type: 'button', text: 'Сбросить обрезку', onclick: function () {
            try {
              setClipRegion(t, clipSegmentStartSample(t), clipSegmentEndSample(t));
              changed(true, t.id);
              status('Показан весь исходный сегмент. PCM не изменён.');
            } catch (error) {
              status(error && error.message ? error.message : 'Не удалось восстановить границы.', true);
            }
          } });
          card.appendChild(h('div', { class: 'row' },
            h('label', { text: 'Нарезка · с' }),
            trimStart,
            h('span', { class: 'muted small', text: 'до' }),
            trimEnd,
            trimButton,
            resetTrim
          ));
        }
        if (t.kind === 'voice') {
          row.appendChild(h('button', { class: 'sm', type: 'button', 'aria-pressed': String(!!t.clean), text: 'Чистка голоса', onclick: function () { t.clean = !t.clean; changed(true); } }));
        }
        row.appendChild(h('button', { class: 'sm', type: 'button', text: 'Выровнять уровень', onclick: function () {
          var pk = E.samplePeak([t.L.subarray(clipStartSample(t), clipEndSample(t))]);
          if (pk < 1e-4) { status('Дорожка пустая.', true); return; }
          t.gainDb = clamp(Math.round((-3 - E.toDb(pk)) * 2) / 2, -40, 6);
          changed(true);
          status('Уровень дорожки выровнен: пик около −3 дБ (' + t.gainDb.toFixed(1) + ' дБ).');
        } }));
        row.appendChild(h('span', { class: 'muted small', text: (trackDur(t)).toFixed(1) + ' с' + (t.R ? ', стерео' : ', моно') }));
        card.appendChild(row);
        if (t.L) {
          var fadeMaxMs = Math.max(10, Math.min(3000, Math.floor((clipLengthSamples(t) / RATE) * 500)));
          card.appendChild(slider('Плавный вход', 0, fadeMaxMs, 10,
            clamp(Number(t.fadeInMs) || 0, 0, fadeMaxMs),
            function (v) { return v ? Math.round(v) + ' мс' : 'выкл'; },
            function (v) { clearCrossfadeLink(t); t.fadeInMs = v; changed(false, t.id); drawLane(t, cv); positionTrimHandles(); }));
          card.appendChild(slider('Плавное затухание', 0, fadeMaxMs, 10,
            clamp(Number(t.fadeOutMs) || 0, 0, fadeMaxMs),
            function (v) { return v ? Math.round(v) + ' мс' : 'выкл'; },
            function (v) { clearCrossfadeLink(t); t.fadeOutMs = v; changed(false, t.id); drawLane(t, cv); positionTrimHandles(); }));
        }
      }
      box.appendChild(card);
      drawLane(t, cv);
      positionTrimHandles();
    });
    updateClock();
  }
  function duplicateAudioClip(t) {
    if (S.rec || S.busy) {
      status('Останови запись и текущую обработку перед копированием клипа.', true);
      return;
    }
    if (!isAudioLane(t)) {
      status('Копирование клипа доступно для аудиофайлов и записей голоса.', true);
      return;
    }
    if (S.tracks.length >= MAX_TRACKS) {
      status('Достигнут лимит: 64 дорожки. Удали ненужную дорожку перед копированием.', true);
      return;
    }

    try {
      var startSample = clipStartSample(t);
      var endSample = clipEndSample(t);
      var nextOffset = E.duplicateClipOffsetMs(t.offset, startSample, endSample, RATE);
      var duplicateEnd = nextOffset / 1000 + startSample / RATE + trackDur(t);
      if (!Number.isFinite(duplicateEnd) || duplicateEnd > MAX_PROJECT_SECONDS + 1e-6) {
        status('Копия выходит за пределы допустимой числовой точности временной шкалы.', true);
        return;
      }

      var copy = addTrack({
        kind: t.kind,
        name: (String(t.name || 'Аудио') + ' · копия').slice(0, 120),
        L: t.L,
        R: t.R || null,
        sourceId: audioSourceId(t),
        segmentStartSample: clipSegmentStartSample(t),
        segmentEndSample: clipSegmentEndSample(t),
        trimStartSample: startSample,
        trimEndSample: endSample,
        offset: nextOffset,
        gainDb: t.gainDb,
        pan: t.pan,
        mute: t.mute,
        solo: t.solo,
        fx: E.copyTrackFx(t.fx),
        automation: E.normalizeTrackAutomation(t.automation),
        clean: !!t.clean,
        fadeInMs: Number(t.fadeInMs) || 0,
        fadeOutMs: Number(t.fadeOutMs) || 0,
        fadeInCurve: Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50,
        fadeOutCurve: Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50,
        crossfadeMs: Number(t.crossfadeMs) || 100
      });
      // Полная волна и PCM общие; дублируется только метадата сегмента.
      copy.pk = t.pk;
      changed(true, copy.id);
      status('Создана копия «' + copy.name + '» сразу после исходного фрагмента. PCM не скопирован; копию можно переместить отдельно.');
    } catch (error) {
      status(error && error.message ? error.message : 'Не удалось создать копию аудиоклипа.', true);
    }
  }

  function splitTrack(t) {
    if (S.rec || S.busy) {
      status('Останови запись и текущую обработку перед разрезанием.', true);
      return;
    }
    if (!t || !t.L || (t.kind !== 'file' && t.kind !== 'voice')) {
      status('Разрезать можно только аудиофайл или запись голоса.', true);
      return;
    }
    if (S.tracks.length >= MAX_TRACKS) {
      status('Достигнут лимит: 64 дорожки. Удали ненужную дорожку перед разрезанием.', true);
      return;
    }
    clearCrossfadeLink(t);

    // Зафиксировать точный курсор воспроизведения перед изменением дорожки.
    if (S.playing) pausePlay();
    var position = S.pos;
    var activeStart = clipStartSample(t);
    var activeEnd = clipEndSample(t);
    var segmentStart = clipSegmentStartSample(t);
    var segmentEnd = clipSegmentEndSample(t);
    var clipStart = trackStartSec(t);
    var clipEnd = clipStart + (activeEnd - activeStart) / RATE;
    var splitSample = Math.round((position - clipStart) * RATE);
    var minimumSamples = Math.round(RATE * 0.02);
    if (!Number.isFinite(position) || position <= clipStart ||
        position >= clipEnd || splitSample < minimumSamples ||
        (activeEnd - activeStart) - splitSample < minimumSamples) {
      status('Поставь курсор внутри аудиоклипа так, чтобы с обеих сторон осталось не менее 20 мс.', true);
      return;
    }

    try {
      var splitAbsoluteSample = activeStart + splitSample;
      var originalSourceId = audioSourceId(t);
      var originalName = String(t.name || 'Аудио').slice(0, 100);
      var originalFadeIn = t.fadeInMs || 0;
      var originalFadeOut = t.fadeOutMs || 0;
      var originalFadeOutCurve = Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50;

      // Сбрасываем только DSP-кэш изменившегося исходника. Сэмплы не нормализуются и не перекодируются.
      trackAudioCache.delete(t);
      // Оба клипа сохраняют ссылки на полный исходный PCM; меняются только границы сегментов.
      t.sourceId = originalSourceId;
      t.segmentStartSample = segmentStart;
      t.segmentEndSample = splitAbsoluteSample;
      t.trimEndSample = splitAbsoluteSample;
      t.name = (originalName + ' · 1').slice(0, 120);
      t.fadeInMs = originalFadeIn;
      t.fadeOutMs = 0;

      if (!t.pk) computePeaks(t);
      var rightTrack = addTrack({
        kind: t.kind,
        name: (originalName + ' · 2').slice(0, 120),
        L: t.L,
        R: t.R,
        sourceId: originalSourceId,
        segmentStartSample: splitAbsoluteSample,
        segmentEndSample: segmentEnd,
        trimStartSample: splitAbsoluteSample,
        trimEndSample: activeEnd,
        offset: t.offset,
        gainDb: t.gainDb,
        pan: t.pan,
        mute: t.mute,
        solo: t.solo,
        fx: E.copyTrackFx(t.fx),
        automation: E.normalizeTrackAutomation(t.automation),
        clean: !!t.clean,
        fadeInMs: 0,
        fadeOutMs: originalFadeOut,
        fadeInCurve: 50,
        fadeOutCurve: originalFadeOutCurve,
        crossfadeMs: Number(t.crossfadeMs) || 100
      });
      // Waveform peaks refer to the unchanged full source, so both clips share them.
      rightTrack.pk = t.pk;

      // Сохраняем один полный PCM-исходник по sourceId, а две границы сегментов — в метаданных.
      changed(true, t.id);
      saveSoon(rightTrack.id);
      status('Дорожка разрезана на две части в позиции ' + position.toFixed(3) +
        ' с. Исходные PCM-отсчёты сохранены; действие можно отменить.');
    } catch (error) {
      status(error && error.message ? error.message : 'Не удалось разрезать аудиодорожку.', true);
    }
  }

  function isAudioLane(t) {
    return !!(t && t.L && (t.kind === 'file' || t.kind === 'voice'));
  }
  function clearCrossfadeLink(track) {
    if (!track || !track.crossfadePeerId) return;
    var peerId = track.crossfadePeerId;
    var peer = S.tracks.filter(function (candidate) { return candidate.id === peerId; })[0];
    track.crossfadePeerId = 0;
    if (peer && peer.crossfadePeerId === track.id) peer.crossfadePeerId = 0;
  }
  function audioTracksAreJoinable(left, right) {
    if (!isAudioLane(left) || !isAudioLane(right) || left.kind !== right.kind ||
        (!!left.R !== !!right.R) || left.L.length === 0 || right.L.length === 0 ||
        audioSourceId(left) !== audioSourceId(right) || left.L !== right.L || left.R !== right.R ||
        Math.abs(left.offset - right.offset) > 0.001) return false;
    if (clipSegmentEndSample(left) !== clipSegmentStartSample(right)) return false;
    // Смежные сегменты объединяются, только когда их видимые внутренние края соприкасаются.
    if (clipEndSample(left) !== clipSegmentEndSample(left) ||
        clipStartSample(right) !== clipSegmentStartSample(right)) return false;
    // Не убираем пользовательские огибающие на внутреннем стыке без его согласия.
    if ((Number(left.fadeOutMs) || 0) > 0 || (Number(right.fadeInMs) || 0) > 0) return false;
    if (left.gainDb !== right.gainDb || left.pan !== right.pan ||
        !!left.mute !== !!right.mute || !!left.solo !== !!right.solo ||
        !!left.clean || !!right.clean) return false;
    // Даже одинаковые FX/огибающие могут сбрасывать внутреннее состояние на границе сегмента.
    // Объединяем только сухие фрагменты без временной автоматизации, чтобы звук не изменился.
    var neutralFx = JSON.stringify(E.normalizeTrackFx({}));
    if (JSON.stringify(E.normalizeTrackFx(left.fx)) !== neutralFx ||
        JSON.stringify(E.normalizeTrackFx(right.fx)) !== neutralFx) return false;
    var emptyAutomation = JSON.stringify(E.normalizeTrackAutomation({}));
    if (JSON.stringify(E.normalizeTrackAutomation(left.automation)) !== emptyAutomation ||
        JSON.stringify(E.normalizeTrackAutomation(right.automation)) !== emptyAutomation) return false;
    return true;
  }
  function findJoinableAudioPair(track) {
    if (!isAudioLane(track)) return null;
    for (var i = 0; i < S.tracks.length; i++) {
      var other = S.tracks[i];
      if (!other || other.id === track.id) continue;
      if (audioTracksAreJoinable(track, other)) return { left: track, right: other };
      if (audioTracksAreJoinable(other, track)) return { left: other, right: track };
    }
    return null;
  }
  function hasNeutralClipProcessing(track) {
    if (!isAudioLane(track) || track.clean) return false;
    var neutralFx = JSON.stringify(E.normalizeTrackFx({}));
    if (JSON.stringify(E.normalizeTrackFx(track.fx)) !== neutralFx) return false;
    var emptyAutomation = JSON.stringify(E.normalizeTrackAutomation({}));
    return JSON.stringify(E.normalizeTrackAutomation(track.automation)) === emptyAutomation;
  }
  function findCrossfadePair(track) {
    if (!isAudioLane(track)) return null;
    var anySolo = S.tracks.some(function (candidate) { return candidate.solo; });
    var toleranceMs = 1000 / RATE + 0.01;
    for (var i = 0; i < S.tracks.length; i++) {
      var other = S.tracks[i];
      if (!isAudioLane(other) || other.id === track.id ||
          audioSourceId(track) === audioSourceId(other)) continue;

      var linked = track.crossfadePeerId === other.id && other.crossfadePeerId === track.id;
      if (linked) {
        var trackStartValue = trackStartSec(track);
        var otherStartValue = trackStartSec(other);
        var left = trackStartValue <= otherStartValue ? track : other;
        var right = left === track ? other : track;
        var leftEnd = trackStartSec(left) + clipLengthSamples(left) / RATE;
        var rightStart = trackStartSec(right);
        var overlapMs = (leftEnd - rightStart) * 1000;
        if (overlapMs >= 20 &&
            Math.abs((Number(left.fadeOutMs) || 0) - overlapMs) <= toleranceMs &&
            Math.abs((Number(right.fadeInMs) || 0) - overlapMs) <= toleranceMs &&
            !left.mute && !right.mute &&
            (!anySolo || (left.solo && right.solo)) &&
            hasNeutralClipProcessing(left) && hasNeutralClipProcessing(right)) {
          return { left: left, right: right, active: true, fadeMs: overlapMs };
        }
        continue;
      }

      var trackStart = trackStartSec(track);
      var otherStart = trackStartSec(other);
      var trackEnd = trackStart + clipLengthSamples(track) / RATE;
      var otherEnd = otherStart + clipLengthSamples(other) / RATE;
      var freshLeft = null, freshRight = null, freshLeftEnd = 0, freshRightStart = 0;
      if (Math.abs(trackEnd - otherStart) <= 1 / RATE) {
        freshLeft = track; freshRight = other; freshLeftEnd = trackEnd; freshRightStart = otherStart;
      } else if (Math.abs(otherEnd - trackStart) <= 1 / RATE) {
        freshLeft = other; freshRight = track; freshLeftEnd = otherEnd; freshRightStart = trackStart;
      } else {
        continue;
      }

      if ((Number(freshLeft.fadeOutMs) || 0) > 0 || (Number(freshRight.fadeInMs) || 0) > 0 ||
          freshLeft.mute || freshRight.mute || (anySolo && (!freshLeft.solo || !freshRight.solo)) ||
          !hasNeutralClipProcessing(freshLeft) || !hasNeutralClipProcessing(freshRight)) continue;
      try {
        var plan = E.planAdjacentCrossfade(
          freshRight.offset, freshLeftEnd * 1000, freshRightStart * 1000,
          clipLengthSamples(freshLeft), clipLengthSamples(freshRight),
          Number(track.crossfadeMs) || 100, RATE, -2000, MAX_PROJECT_SECONDS * 1000
        );
        return { left: freshLeft, right: freshRight, active: false, fadeMs: plan.fadeMs, plan: plan };
      } catch (error) {
        // Эта пара не подходит; проверяем следующую дорожку.
      }
    }
    return null;
  }
  function applyAdjacentCrossfade(track, requestedMs) {
    if (S.rec || S.busy) {
      status('Останови запись и текущую обработку перед созданием или настройкой кроссфейда.', true);
      return;
    }
    var pair = findCrossfadePair(track);
    if (!pair) {
      status('Кроссфейд доступен для подходящих соседних клипов без FX и чистки голоса.', true);
      return;
    }
    try {
      var desiredMs = clamp(Number(requestedMs) || pair.fadeMs || 100, 20, 3000);
      var plan;
      if (pair.active) {
        var requestedSamples = Math.round(desiredMs * RATE / 1000);
        var overlapSamples = Math.min(requestedSamples,
          Math.floor(Math.min(clipLengthSamples(pair.left), clipLengthSamples(pair.right)) / 2));
        if (overlapSamples < Math.round(RATE * 0.02)) {
          throw new Error('Оба клипа должны быть длиннее 40 мс для такого перехода.');
        }
        var actualFadeMs = overlapSamples * 1000 / RATE;
        var leftEnd = trackStartSec(pair.left) + clipLengthSamples(pair.left) / RATE;
        var nextRightStart = leftEnd - overlapSamples / RATE;
        var nextRightOffset = (nextRightStart - clipStartSample(pair.right) / RATE) * 1000;
        if (nextRightOffset < -2000 || nextRightOffset > MAX_PROJECT_SECONDS * 1000) {
          throw new Error('Переход выходит за границы временной шкалы проекта.');
        }
        plan = { rightOffsetMs: nextRightOffset, fadeMs: actualFadeMs, overlapSamples: overlapSamples };
      } else {
        plan = E.planAdjacentCrossfade(
          pair.right.offset,
          (trackStartSec(pair.left) + clipLengthSamples(pair.left) / RATE) * 1000,
          trackStartSec(pair.right) * 1000,
          clipLengthSamples(pair.left),
          clipLengthSamples(pair.right),
          desiredMs, RATE, -2000, MAX_PROJECT_SECONDS * 1000
        );
      }
      pair.right.offset = plan.rightOffsetMs;
      pair.left.fadeOutMs = plan.fadeMs;
      pair.right.fadeInMs = plan.fadeMs;
      pair.left.crossfadePeerId = pair.right.id;
      pair.right.crossfadePeerId = pair.left.id;
      pair.left.crossfadeMs = plan.fadeMs;
      pair.right.crossfadeMs = plan.fadeMs;
      trackAudioCache.delete(pair.left);
      trackAudioCache.delete(pair.right);
      changed(true, pair.left.id);
      saveSoon(pair.right.id);
      status((pair.active ? 'Кроссфейд обновлён: ' : 'Создан кроссфейд: ') +
        plan.fadeMs.toFixed(1) + ' мс. Длительность и кривые можно менять прямо на волновой форме.');
    } catch (error) {
      status(error && error.message ? error.message : 'Не удалось настроить кроссфейд.', true);
    }
  }

  function joinAdjacentTracks(track) {
    if (S.rec || S.busy) {
      status('Останови запись и текущую обработку перед объединением.', true);
      return;
    }
    var pair = findJoinableAudioPair(track);
    if (!pair) {
      status('Объединение доступно для смежных частей одного исходника без FX, чистки и автоматизации; проверь стык и внутренние Fade.', true);
      return;
    }
    var left = pair.left, right = pair.right;
    try {
      var leftSegmentStart = clipSegmentStartSample(left);
      var rightSegmentEnd = clipSegmentEndSample(right);
      var leftName = String(left.name || 'Аудио');
      var rightName = String(right.name || 'Аудио');
      // PCM остаётся общим исходным буфером; снимаем только внутреннюю границу сегментов.
      left.segmentStartSample = leftSegmentStart;
      left.segmentEndSample = rightSegmentEnd;
      left.trimEndSample = clipEndSample(right);
      left.fadeOutMs = Number(right.fadeOutMs) || 0;
      left.fadeOutCurve = Number.isFinite(right.fadeOutCurve) ? right.fadeOutCurve : 50;
      if (/\s·\s1$/.test(leftName) && /\s·\s2$/.test(rightName)) {
        left.name = leftName.replace(/\s·\s1$/, '').slice(0, 120);
      }
      trackAudioCache.delete(left);
      trackAudioCache.delete(right);
      S.tracks = S.tracks.filter(function (candidate) { return candidate.id !== right.id; });
      if (S.panel && S.panel.trackId === right.id) closePanel();
      // changed() сравнивает состояние с предыдущим history snapshot, поэтому undo вернёт обе части.
      changed(true, left.id);
      status('Смежные фрагменты объединены без изменения PCM-отсчётов. Действие можно отменить.');
    } catch (error) {
      status(error && error.message ? error.message : 'Не удалось объединить аудиофрагменты.', true);
    }
  }

  function removeTrack(id) {
    var removed = S.tracks.filter(function (t) { return t.id === id; })[0];
    if (removed) {
      clearCrossfadeLink(removed);
      trackAudioCache.delete(removed);
    }
    S.tracks = S.tracks.filter(function (t) { return t.id !== id; });
    if (S.panel && S.panel.trackId === id) closePanel();
    var sourceStillUsed = removed && removed.L && S.tracks.some(function (t) {
      return t.L && audioStorageKey(t) === audioStorageKey(removed);
    });
    if (!sourceStillUsed) idbDel(removed && removed.L ? audioStorageKey(removed) : 'a:' + id);
    changed(true);
  }

  // ---------------------------------------------------------------------------------------------- панель добавления
  function closePanel() { S.panel = null; stopPreview(); $('panel').textContent = ''; }
  function openPanel(kind, trackId) {
    var base = { kind: kind, trackId: trackId || 0 };
    var t = trackId ? S.tracks.filter(function (x) { return x.id === trackId; })[0] : null;
    if (kind === 'inst') base.p = t ? Object.assign({}, t.params) : { inst: 'gt', n: 1, timbre: 'piano' };
    else if (kind === 'drums') base.p = t ? Object.assign({}, t.params) : { groove: 0 };
    else if (kind === 'rack') { base.channels = createRackChannels(); base.name = 'Новый бит'; }
    else if (kind === 'piano') {
      base.p = t ? Object.assign({}, t.params) : { sound: 'pianoRoll', notes: [], bars: 1, timbre: 'piano' };
      base.p.sound = 'pianoRoll';
      base.p.bars = clamp(Math.round(Number(base.p.bars) || 1), 1, 4);
      base.p.timbre = base.p.timbre === 'organ' || base.p.timbre === 'pad' ? base.p.timbre : 'piano';
      base.p.swing = clamp(Math.round(Number(base.p.swing) || 50), 50, 66);
      base.p.notes = E.normalizePianoRollNotes(base.p.notes, base.p.bars).map(function (n) { return Object.assign({}, n); });
      base.viewMidi = 48; base.selected = null; base.defaultLength = 4; base.defaultVelocity = 96; base.clipboard = null;
    }
    else base.p = t ? Object.assign({}, t.params) : { sound: 'kick', note: 40, steps: E.SOUNDS[0].steps };
    base.repeats = t ? t.repeats : 0;
    S.panel = base;
    renderPanel();
    $('panel').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function panelUnit(p, kind) {
    if (kind === 'inst') return E.renderInstrument(p.inst, p.n, S.bpm, p.timbre || 'piano');
    if (kind === 'drums') return E.renderGroove(p.groove, S.bpm);
    if (kind === 'piano') return E.renderPianoRoll(p.notes, p.bars, S.bpm, p.timbre, p.swing);
    return E.renderSound(p.sound, p.note, p.steps, S.bpm);
  }
  function previewRack(channels) {
    var active = (channels || []).filter(function (channel) {
      return channel.enabled && E.normalizeStepPattern(channel.steps).indexOf('x') >= 0;
    });
    if (!active.length) { status('Включи хотя бы один канал и добавь в него удары.', true); return; }
    try {
      var units = active.map(function (channel) {
        var note = Number.isFinite(Number(channel.note)) ? Number(channel.note) : (SOUND_NOTE[channel.sound] || 45);
        var pcm = E.renderSound(channel.sound, note, E.normalizeStepPattern(channel.steps), S.bpm).pcm;
        return { pcm: pcm, gain: Math.pow(10, clamp(Number(channel.gainDb) || 0, -40, 6) / 20) };
      });
      var length = units.reduce(function (max, unit) { return Math.max(max, unit.pcm.length); }, 0);
      var mix = new Float32Array(length);
      var peak = 0;
      units.forEach(function (unit) {
        for (var i = 0; i < unit.pcm.length; i++) {
          mix[i] += unit.pcm[i] * unit.gain;
          peak = Math.max(peak, Math.abs(mix[i]));
        }
      });
      if (peak > 0.95) {
        var scale = 0.95 / peak;
        for (var j = 0; j < mix.length; j++) mix[j] *= scale;
      }
      playPreview(mix, 1);
      status('Предпрослушивание паттерна · ' + S.bpm + ' BPM.');
    } catch (e) {
      status('Не удалось прослушать паттерн: ' + e.message, true);
    }
  }

  function commitRackPanel() {
    var P = S.panel;
    if (!P || P.kind !== 'rack') return;
    var active = (P.channels || []).filter(function (channel) {
      return channel.enabled && E.normalizeStepPattern(channel.steps).indexOf('x') >= 0;
    });
    if (!active.length) { status('Паттерн пустой: включи канал и добавь хотя бы один шаг.', true); return; }
    if (S.tracks.length + active.length > 64) { status('В проекте достигнут лимит 64 дорожки. Удали лишние дорожки перед добавлением паттерна.', true); return; }

    var prepared;
    try {
      prepared = active.map(function (channel) {
        var sound = E.SOUNDS.filter(function (item) { return item.id === channel.sound; })[0];
        if (!sound) throw new Error('Не найден звук канала «' + channel.name + '».');
        var params = {
          sound: sound.id,
          note: clamp(Math.round(Number(channel.note) || SOUND_NOTE[sound.id] || 45), 24, 96),
          steps: E.normalizeStepPattern(channel.steps),
        };
        return { channel: channel, sound: sound, params: params, unit: E.renderSound(params.sound, params.note, params.steps, S.bpm) };
      });
    } catch (e) {
      status('Паттерн не добавлен: ' + e.message, true);
      return;
    }

    var repeats = P.repeats > 0
      ? clamp(Math.round(P.repeats), 1, 99)
      : defaultRepeats(prepared[0].unit.pcm.length / RATE);
    var rackName = String(P.name || 'Новый бит').trim().slice(0, 40) || 'Новый бит';
    prepared.forEach(function (entry) {
      var track = addTrack({
        kind: 'sound',
        params: entry.params,
        repeats: repeats,
        gainDb: clamp(Number(entry.channel.gainDb), -40, 6),
      });
      track.name = (rackName + ' · ' + entry.sound.name).slice(0, 120);
      track.unit = entry.unit.pcm;
      track.pk = E.peaksOf(entry.unit.pcm, 40);
      track.repeats = repeats;
      clampRepeats(track);
    });

    closePanel();
    changed(true);
    status('Step Sequencer добавлен: ' + prepared.length + ' отдельных синхронных дорожек.');
  }


  function commitPianoPanel() {
    var P = S.panel;
    if (!P || P.kind !== 'piano') return;
    var params = {
      sound: 'pianoRoll',
      bars: clamp(Math.round(Number(P.p.bars) || 1), 1, 4),
      timbre: P.p.timbre === 'organ' || P.p.timbre === 'pad' ? P.p.timbre : 'piano',
      swing: clamp(Math.round(Number(P.p.swing) || 50), 50, 66),
      notes: E.normalizePianoRollNotes(P.p.notes, P.p.bars).map(function (note) { return Object.assign({}, note); }),
    };
    if (!params.notes.length) { status('Добавь хотя бы одну ноту в Piano Roll.', true); return; }
    var unit;
    try { unit = E.renderPianoRoll(params.notes, params.bars, S.bpm, params.timbre, params.swing); }
    catch (e) { status('Не удалось собрать мелодию: ' + e.message, true); return; }
    var track = P.trackId ? S.tracks.filter(function (item) { return item.id === P.trackId; })[0] : null;
    var isNew = !track;
    if (!track) track = addTrack({ kind: 'sound', params: params, repeats: 1 });
    else track.params = params;
    track.kind = 'sound';
    track.name = nameFor('sound', params);
    track.unit = unit.pcm;
    track.pk = E.peaksOf(unit.pcm, 40);
    track.repeats = P.repeats > 0 ? clamp(Math.round(P.repeats), 1, 99) : (isNew ? defaultRepeats(unit.pcm.length / RATE) : track.repeats || 1);
    clampRepeats(track);
    closePanel();
    changed(true);
    status(isNew ? 'Мелодия добавлена в Playlist.' : 'Мелодия обновлена.');
  }


  function previewPianoKey(midi, timbre) {
    try {
      var unit = E.renderPianoRoll([{ midi: midi, step: 0, length: 4, velocity: 112 }], 1, S.bpm, timbre || 'piano');
      playPreview(unit.pcm, 1);
    } catch (e) {
      status('Не удалось прослушать клавишу: ' + e.message, true);
    }
  }

  function attachPianoNoteGesture(P, p, cell, note, originMidi, originStep, maxSteps) {
    function cleanup() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
    }
    function onMove(event) {
      if (!P.drag) return;
      var target = document.elementFromPoint(event.clientX, event.clientY);
      var targetCell = target && target.closest ? target.closest('.piano-cell') : null;
      if (!targetCell) return;
      var targetMidi = Number(targetCell.getAttribute('data-midi'));
      var targetStep = Number(targetCell.getAttribute('data-step'));
      if (!Number.isFinite(targetMidi) || !Number.isFinite(targetStep)) return;
      if (targetMidi !== P.drag.startMidi || targetStep !== P.drag.startCellStep) P.drag.moved = true;
      P.drag.targetMidi = targetMidi;
      P.drag.targetStep = targetStep;
      if (P.drag.moved && event.cancelable) event.preventDefault();
    }
    function onUp() {
      var drag = P.drag;
      cleanup();
      P.drag = null;
      if (!drag || !drag.moved) return;
      P.suppressClick = true;
      setTimeout(function () { if (S.panel === P) P.suppressClick = false; }, 0);
      if (drag.mode === 'resize') {
        p.notes = E.resizePianoRollNote(p.notes, p.bars, drag.noteMidi, drag.noteStep, drag.targetStep - drag.noteStep + 1);
        P.selected = { midi: drag.noteMidi, step: drag.noteStep };
      } else {
        var nextStep = drag.noteStep + drag.targetStep - drag.startCellStep;
        var moved = E.movePianoRollNote(p.notes, p.bars, drag.noteMidi, drag.noteStep, drag.targetMidi, nextStep);
        var found = moved.filter(function (n) { return n.midi === drag.targetMidi && n.step === clamp(nextStep, 0, maxSteps - drag.noteLength); })[0];
        if (found) {
          P.selected = { midi: found.midi, step: found.step };
          p.notes = moved;
        } else {
          status('Нельзя наложить две ноты одинаковой высоты друг на друга.', true);
        }
      }
      renderPanel();
    }
    function onCancel() {
      cleanup();
      P.drag = null;
    }
    cell.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary || (event.button !== undefined && event.button !== 0)) return;
      var rect = cell.getBoundingClientRect();
      var isTail = originStep === note.step + note.length - 1;
      var edge = isTail && event.clientX >= rect.left + rect.width * 0.62;
      P.drag = {
        noteMidi: note.midi,
        noteStep: note.step,
        noteLength: note.length,
        startMidi: originMidi,
        startCellStep: originStep,
        targetMidi: originMidi,
        targetStep: originStep,
        mode: edge ? 'resize' : 'move',
        moved: false,
      };
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp, { once: true });
      document.addEventListener('pointercancel', onCancel, { once: true });
    });
  }

  function renderPianoPanel(P, p, panel) {
    var maxSteps = clamp(Math.round(Number(p.bars) || 1), 1, 4) * 16;
    p.bars = maxSteps / 16;
    p.notes = E.normalizePianoRollNotes(p.notes, p.bars);
    var barsSelect = h('select', { 'aria-label': 'Количество тактов' }, [1, 2, 4].map(function (count) {
      return h('option', { value: count, text: count + (count === 1 ? ' такт' : ' такта'), selected: count === p.bars });
    }));
    barsSelect.addEventListener('change', function () {
      p.bars = clamp(parseInt(barsSelect.value, 10) || 1, 1, 4);
      p.notes = E.normalizePianoRollNotes(p.notes, p.bars);
      if (P.selected && !p.notes.some(function (n) { return n.midi === P.selected.midi && n.step === P.selected.step; })) P.selected = null;
      renderPanel();
    });
    var timbreSelect = h('select', { 'aria-label': 'Тембр Piano Roll' }, E.TIMBRES.map(function (item) {
      return h('option', { value: item.id, text: item.name, selected: item.id === p.timbre });
    }));
    timbreSelect.addEventListener('change', function () { p.timbre = timbreSelect.value; });

    panel.appendChild(h('div', { class: 'row piano-toolbar' },
      h('label', { text: 'Такты' }), barsSelect,
      h('label', { text: 'Тембр' }), timbreSelect
    ));
    var quantizeSelect = h('select', { 'aria-label': 'Шаг квантования MIDI' }, [
      { value: 1, name: '1/16' }, { value: 2, name: '1/8' }, { value: 4, name: '1/4' },
    ].map(function (item) {
      return h('option', { value: item.value, text: item.name, selected: item.value === (P.quantizeGrid || 1) });
    }));
    quantizeSelect.addEventListener('change', function () { P.quantizeGrid = clamp(parseInt(quantizeSelect.value, 10) || 1, 1, 4); });
    var swingControl = h('input', { type: 'range', min: 50, max: 66, step: 1, value: p.swing, 'aria-label': 'Swing 50–66 процентов' });
    var swingOut = h('output', { class: 'piano-swing-value', text: p.swing + '%' });
    swingControl.addEventListener('input', function () {
      p.swing = clamp(parseInt(swingControl.value, 10) || 50, 50, 66);
      swingOut.textContent = p.swing + '%';
    });
    panel.appendChild(h('div', { class: 'row piano-edit-tools' },
      h('label', { text: 'Сетка' }), quantizeSelect,
      h('button', { class: 'sm', type: 'button', text: 'Квантовать', onclick: function () {
        p.notes = E.quantizePianoRollNotes(p.notes, p.bars, P.quantizeGrid || 1);
        P.selected = null;
        renderPanel();
        status('Ноты привязаны к сетке ' + (P.quantizeGrid === 2 ? '1/8' : P.quantizeGrid === 4 ? '1/4' : '1/16') + '.');
      } }),
      h('label', { text: 'Swing' }), swingControl, swingOut
    ));

    panel.appendChild(h('div', { class: 'row piano-octave' },
      h('span', { class: 'hint', text: 'Диапазон нот' }),
      h('button', { class: 'sm', type: 'button', text: '− Октава', onclick: function () { P.viewMidi = clamp((P.viewMidi || 48) - 12, 24, 72); renderPanel(); } }),
      h('button', { class: 'sm', type: 'button', text: '+ Октава', onclick: function () { P.viewMidi = clamp((P.viewMidi || 48) + 12, 24, 72); renderPanel(); } }),
      h('span', { class: 'hint', text: '24 клавиши' })
    ));

    var scroll = h('div', { class: 'piano-scroll', 'aria-label': 'Сетка Piano Roll' });
    var grid = h('div', { class: 'piano-grid' });
    var ruler = h('div', { class: 'piano-ruler' },
      h('span', { class: 'piano-ruler-key', text: 'НОТА' }),
      h('div', { class: 'piano-ruler-steps', style: 'grid-template-columns:repeat(' + maxSteps + ',28px)' },
        Array.from({ length: maxSteps }, function (_, step) {
          var beat = step % 4 === 0;
          var label = beat ? String((Math.floor(step / 16) * 4) + (Math.floor(step % 16 / 4) + 1)) : '·';
          return h('span', { class: 'piano-ruler-step' + (beat ? ' beat' : ''), text: label });
        })
      )
    );
    grid.appendChild(ruler);

    var baseMidi = clamp(Math.round(Number(P.viewMidi) || 48), 24, 72);
    for (var midi = baseMidi + 23; midi >= baseMidi; midi--) {
      var row = h('div', { class: 'piano-row' });
      var isBlack = [1, 3, 6, 8, 10].indexOf(midi % 12) >= 0;
      row.appendChild(h('button', { type: 'button', class: 'piano-key' + (isBlack ? ' black' : ''), text: noteLabel(midi), 'aria-label': 'Прослушать ноту ' + noteLabel(midi), title: 'Прослушать ' + noteLabel(midi), onclick: function () { previewPianoKey(midi, p.timbre); } }));
      var cells = h('div', { class: 'piano-row-grid', style: 'grid-template-columns:repeat(' + maxSteps + ',28px)' });
      for (var step = 0; step < maxSteps; step++) {
        (function (pitch, stepIndex, blackRow) {
          var activeNote = p.notes.filter(function (n) {
            return n.midi === pitch && stepIndex >= n.step && stepIndex < n.step + n.length;
          })[0] || null;
          var atStart = !!activeNote && activeNote.step === stepIndex;
          var selected = !!activeNote && !!P.selected && activeNote.midi === P.selected.midi && activeNote.step === P.selected.step;
          var cell = h('button', {
            type: 'button',
            class: 'piano-cell' + (blackRow ? ' black-row' : '') + (activeNote ? (atStart ? ' note-start' : ' note-tail') + (stepIndex === activeNote.step + activeNote.length - 1 ? ' note-tail-end' : '') : ''),
            'data-midi': pitch,
            'data-step': stepIndex,
            'aria-pressed': String(!!activeNote),
            'aria-label': noteLabel(pitch) + ', шаг ' + (stepIndex + 1) + (activeNote ? ', длина ' + activeNote.length + ', velocity ' + activeNote.velocity : ', добавить ноту'),
            title: activeNote ? noteLabel(pitch) + ' · ' + activeNote.length + ' шаг. Velocity ' + activeNote.velocity : 'Добавить ' + noteLabel(pitch),
            text: atStart ? '●' : '',
          });
          if (selected) cell.className += ' selected';
          if (activeNote) attachPianoNoteGesture(P, p, cell, activeNote, pitch, stepIndex, maxSteps);
          cell.addEventListener('click', function () {
            if (P.suppressClick) { P.suppressClick = false; return; }
            var existing = p.notes.filter(function (n) {
              return n.midi === pitch && stepIndex >= n.step && stepIndex < n.step + n.length;
            })[0];
            if (existing) {
              P.selected = { midi: existing.midi, step: existing.step };
            } else {
              if (p.notes.length >= 128) { status('В одном паттерне можно разместить не более 128 нот.', true); return; }
              var length = clamp(Math.round(P.defaultLength || 4), 1, maxSteps - stepIndex);
              p.notes.push({ midi: pitch, step: stepIndex, length: length, velocity: clamp(Math.round(P.defaultVelocity || 96), 1, 127) });
              p.notes = E.normalizePianoRollNotes(p.notes, p.bars);
              P.selected = { midi: pitch, step: stepIndex };
            }
            renderPanel();
          });
          cells.appendChild(cell);
        })(midi, step, isBlack);
      }
      row.appendChild(cells);
      grid.appendChild(row);
    }
    scroll.appendChild(grid);
    panel.appendChild(scroll);

    var selectedNote = P.selected ? p.notes.filter(function (n) {
      return n.midi === P.selected.midi && n.step === P.selected.step;
    })[0] : null;
    var lengthControl = h('select', { 'aria-label': 'Длительность ноты' },
      [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].map(function (value) {
        return h('option', {
          value: value,
          text: value + ' / 16',
          selected: value === (selectedNote ? selectedNote.length : P.defaultLength || 4),
        });
      })
    );
    lengthControl.addEventListener('change', function () {
      var value = parseInt(lengthControl.value, 10) || 4;
      if (selectedNote) selectedNote.length = clamp(value, 1, maxSteps - selectedNote.step);
      else P.defaultLength = clamp(value, 1, maxSteps);
      renderPanel();
    });

    var velocityControl = h('input', { type: 'range', min: 1, max: 127, step: 1, value: selectedNote ? selectedNote.velocity : (P.defaultVelocity || 96), 'aria-label': 'Velocity — сила ноты' });
    var velocityOut = h('output', { class: 'piano-velocity', text: String(selectedNote ? selectedNote.velocity : (P.defaultVelocity || 96)) });
    velocityControl.addEventListener('input', function () {
      var value = parseInt(velocityControl.value, 10) || 1;
      if (selectedNote) selectedNote.velocity = value;
      else P.defaultVelocity = value;
      velocityOut.textContent = String(value);
    });
    function envelopeControl(label, field, min, max, step, fallback, suffix, decimals) {
      var value = selectedNote && typeof selectedNote[field] === 'number' ? selectedNote[field] : fallback;
      var input = h('input', {
        type: 'range', min: min, max: max, step: step, value: value,
        disabled: !selectedNote, 'aria-label': label,
      });
      var output = h('output', { class: 'piano-envelope-value', text: Number(value).toFixed(decimals || 0) + suffix });
      input.addEventListener('input', function () {
        if (!selectedNote) return;
        var next = Number(input.value);
        selectedNote[field] = next;
        output.textContent = next.toFixed(decimals || 0) + suffix;
      });
      return h('div', { class: 'piano-envelope-control' },
        h('label', { text: label }), input, output
      );
    }
    var envelope = h('div', { class: 'piano-envelope' },
      h('div', { class: 'piano-inspector-title', text: 'Огибающая выбранной ноты' }),
      h('div', { class: 'piano-envelope-grid' },
        envelopeControl('Громкость · начало', 'gainStart', 0, 100, 1, 100, '%'),
        envelopeControl('Громкость · конец', 'gainEnd', 0, 100, 1, 100, '%'),
        envelopeControl('Высота · начало', 'pitchStart', -12, 12, 0.5, 0, ' st', 1),
        envelopeControl('Высота · конец', 'pitchEnd', -12, 12, 0.5, 0, ' st', 1)
      )
    );
    var noteInfo = selectedNote
      ? 'Выбрана ' + noteLabel(selectedNote.midi) + ' · шаг ' + (selectedNote.step + 1)
      : 'Нота не выбрана · новые ноты добавятся со стандартными параметрами';
    var inspector = h('div', { class: 'piano-inspector' },
      h('div', { class: 'piano-inspector-title', text: noteInfo }),
      h('div', { class: 'row piano-inspector-controls' },
        h('label', { text: 'Длина' }), lengthControl,
        h('label', { text: 'Velocity' }), velocityControl,
        velocityOut,
        h('button', { class: 'sm', type: 'button', text: 'Копировать', disabled: !selectedNote, onclick: function () {
          P.clipboard = selectedNote ? E.copyPianoRollNote(p.notes, p.bars, selectedNote.midi, selectedNote.step) : null;
          if (P.clipboard) {
            status('Нота скопирована. Выбери ноту-якорь и нажми «Вставить».');
            renderPanel();
          }
        } }),
        h('button', { class: 'sm', type: 'button', text: 'Вставить', disabled: !selectedNote || !P.clipboard, onclick: function () {
          if (!selectedNote || !P.clipboard) return;
          var pasteStep = selectedNote.step + selectedNote.length;
          var before = p.notes.length;
          var pasted = E.pastePianoRollNote(p.notes, p.bars, P.clipboard, pasteStep);
          if (pasted.length === before) {
            status('Не удалось вставить: за выбранной нотой нет свободного места или возникло наложение.', true);
            return;
          }
          p.notes = pasted;
          P.selected = { midi: P.clipboard.midi, step: pasteStep };
          renderPanel();
          status('Копия ноты вставлена после выбранной.');
        } }),
        h('button', { class: 'sm danger', type: 'button', text: 'Удалить ноту', disabled: !selectedNote, onclick: function () {
          p.notes = p.notes.filter(function (n) { return !selectedNote || n.midi !== selectedNote.midi || n.step !== selectedNote.step; });
          P.selected = null;
          renderPanel();
        } })
      )
    );
    panel.appendChild(inspector);
    panel.appendChild(envelope);
    panel.appendChild(h('p', { class: 'hint', text: 'Огибающая линейно изменяет громкость и высоту от начала до конца выбранной ноты. Старая MIDI-нота без этих параметров звучит как раньше.' }));
  }

  function commitPanel() {
    var P = S.panel;
    if (!P) return;
    if (P.kind === 'piano') { commitPianoPanel(); return; }
    if (P.kind === 'rack') { commitRackPanel(); return; }
    var unit;
    try { unit = panelUnit(P.p, P.kind); } catch (e) { status('Не получилось создать звук: ' + e.message, true); return; }
    if (!unit) { status('Такого упражнения нет.', true); return; }
    var t = P.trackId ? S.tracks.filter(function (x) { return x.id === P.trackId; })[0] : null;
    var isNew = !t;
    if (isNew) t = addTrack({ kind: P.kind, params: Object.assign({}, P.p), repeats: 1 });
    else t.params = Object.assign({}, P.p);
    t.name = nameFor(P.kind, t.params);
    renderUnit(t);
    var u = unitSec(t);
    t.repeats = P.repeats > 0 ? P.repeats : defaultRepeats(u);
    clampRepeats(t);
    closePanel();
    changed(true);
    status(isNew ? 'Дорожка «' + t.name + '» добавлена.' : 'Дорожка обновлена.');
  }
  function renderPanel() {
    var P = S.panel, box = $('panel');
    box.textContent = '';
    if (!P) return;
    var p = P.p;
    var panel = h('div', { class: 'panel' });
    var editing = !!P.trackId;
    var repIn = h('input', { type: 'number', min: 1, max: 99, value: P.repeats || '', placeholder: 'авто', inputmode: 'numeric', style: 'width:84px', 'aria-label': 'Сколько раз повторить' });
    repIn.addEventListener('change', function () { P.repeats = parseInt(repIn.value, 10) || 0; });
    var preview = h('button', { type: 'button', text: '▶ Прослушать', onclick: function () {
      if (P.kind === 'rack') { previewRack(P.channels); return; }
      try { var u = panelUnit(p, P.kind); if (u) playPreview(u.pcm, u.pcm.length / RATE < 3 ? 2 : 1); } catch (e) { status('Не получилось: ' + e.message, true); }
    } });
    var chipsOf = function (items, cur, onPick) {
      return h('div', { class: 'chips' }, items.map(function (it, i) {
        return h('button', { type: 'button', 'aria-pressed': String(cur(it, i)), text: it.name, onclick: function () { onPick(it, i); renderPanel(); } });
      }));
    };
    if (P.kind === 'piano') {
      renderPianoPanel(P, p, panel);
    } else if (P.kind === 'rack') {
      panel.appendChild(h('p', { class: 'hint', text: 'Каждая строка — отдельный канал. Включай шаги, выбирай звук и уровень. При добавлении каналы станут синхронными дорожками Playlist.' }));
      var nameIn = h('input', { type: 'text', maxlength: 40, value: P.name || 'Новый бит', placeholder: 'Название паттерна', 'aria-label': 'Название паттерна', style: 'flex:1 1 160px' });
      nameIn.addEventListener('input', function () { P.name = nameIn.value.slice(0, 40); });
      panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Паттерн' }), nameIn));

      var rack = h('div', { class: 'rack-channels' });
      P.channels.forEach(function (channel) {
        var sound = E.SOUNDS.filter(function (item) { return item.id === channel.sound; })[0] || E.SOUNDS[0];
        var soundSel = h('select', { 'aria-label': 'Звук канала ' + channel.name }, E.SOUNDS.map(function (item) {
          return h('option', { value: item.id, text: item.name, selected: item.id === channel.sound });
        }));
        soundSel.addEventListener('change', function () {
          channel.sound = soundSel.value;
          var nextSound = E.SOUNDS.filter(function (item) { return item.id === channel.sound; })[0];
          if (nextSound && nextSound.tonal) channel.note = SOUND_NOTE[channel.sound] || channel.note || 45;
          renderPanel();
        });

        var enable = h('button', { class: 'sm', type: 'button', 'aria-pressed': String(!!channel.enabled), text: channel.enabled ? 'ВКЛ' : 'ВЫКЛ', 'aria-label': 'Включить канал ' + channel.name });
        enable.addEventListener('click', function () {
          channel.enabled = !channel.enabled;
          enable.setAttribute('aria-pressed', String(channel.enabled));
          enable.textContent = channel.enabled ? 'ВКЛ' : 'ВЫКЛ';
        });

        var head = h('div', { class: 'rack-channel-head' },
          h('span', { class: 'rack-channel-name', text: channel.name }),
          soundSel,
          enable
        );

        var gain = h('input', { type: 'range', min: -24, max: 6, step: 1, value: channel.gainDb, 'aria-label': 'Громкость канала ' + channel.name });
        var gainOut = h('output', { text: Number(channel.gainDb).toFixed(0) + ' дБ' });
        gain.addEventListener('input', function () {
          channel.gainDb = clamp(Number(gain.value), -24, 6);
          gainOut.textContent = channel.gainDb.toFixed(0) + ' дБ';
        });
        var controls = h('div', { class: 'rack-channel-controls' },
          h('label', { text: 'Уровень' }),
          gain,
          gainOut
        );
        if (sound.tonal) {
          var noteOptions = [];
          for (var midi = 24; midi <= 84; midi++) {
            noteOptions.push(h('option', { value: midi, text: noteLabel(midi), selected: midi === Number(channel.note) }));
          }
          var noteSel = h('select', { 'aria-label': 'Нота канала ' + channel.name }, noteOptions);
          noteSel.addEventListener('change', function () { channel.note = clamp(parseInt(noteSel.value, 10) || 36, 24, 84); });
          controls.appendChild(h('label', { text: 'Нота' }));
          controls.appendChild(noteSel);
        }

        var steps = h('div', { class: 'rack-steps' });
        for (var step = 0; step < 16; step++) {
          (function (stepIndex) {
            var activeStep = channel.steps[stepIndex] === 'x';
            var cell = h('button', {
              type: 'button',
              'aria-pressed': String(activeStep),
              'aria-label': channel.name + ', шаг ' + (stepIndex + 1),
              text: String(stepIndex + 1),
            });
            cell.addEventListener('click', function () {
              var chars = E.normalizeStepPattern(channel.steps).split('');
              chars[stepIndex] = chars[stepIndex] === 'x' ? '-' : 'x';
              channel.steps = chars.join('');
              cell.setAttribute('aria-pressed', String(chars[stepIndex] === 'x'));
            });
            steps.appendChild(cell);
          })(step);
        }

        rack.appendChild(h('div', { class: 'rack-channel' },
          head,
          controls,
          h('div', { class: 'rack-step-scroll' }, steps)
        ));
      });
      panel.appendChild(rack);
      panel.appendChild(h('div', { class: 'chips' }, E.STEP_RACK_PRESETS.map(function (preset) {
        return h('button', { type: 'button', text: preset.name, onclick: function () {
          P.channels.forEach(function (channel) {
            if (preset.patterns[channel.id]) channel.steps = E.normalizeStepPattern(preset.patterns[channel.id], channel.steps);
          });
          renderPanel();
        } });
      })));
      panel.appendChild(h('p', { class: 'hint', text: '16 шагов = один такт 4/4. Шаги синхронизированы с BPM. После добавления каждый канал можно отдельно перемещать, отключать, обрабатывать и регулировать в Playlist.' }));
    } else if (P.kind === 'inst') {
      var instSel = h('select', { 'aria-label': 'Инструмент' }, E.INSTRUMENTS.map(function (i) { return h('option', { value: i.id, text: i.name, selected: i.id === p.inst }); }));
      instSel.addEventListener('change', function () { p.inst = instSel.value; p.n = clamp(p.n, 1, E.pieceCount(p.inst)); renderPanel(); });
      var numIn = h('input', { type: 'number', min: 1, max: E.pieceCount(p.inst), value: p.n, inputmode: 'numeric', style: 'width:92px', 'aria-label': 'Номер упражнения' });
      var setN = function (v) { p.n = clamp(Math.round(v) || 1, 1, E.pieceCount(p.inst)); renderPanel(); };
      numIn.addEventListener('change', function () { setN(parseInt(numIn.value, 10)); });
      var info = E.pieceInfo(p.inst, p.n);
      panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Инструмент' }), instSel));
      panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Номер' }),
        h('button', { class: 'sm', type: 'button', 'aria-label': 'Предыдущее', text: '◀', onclick: function () { setN(p.n - 1); } }), numIn,
        h('button', { class: 'sm', type: 'button', 'aria-label': 'Следующее', text: '▶', onclick: function () { setN(p.n + 1); } }),
        h('button', { class: 'sm', type: 'button', text: 'Случайное', onclick: function () { setN(1 + Math.floor(Math.random() * E.pieceCount(p.inst))); } })));
      if (info) {
        panel.appendChild(h('p', { class: 'small', text: info.title + ' · ' + info.sub }));
        panel.appendChild(h('p', { class: 'hint', text: info.bars + ' тактов, ' + info.beats + ' доли в такте, уровень ' + info.level + ' из 5. Рекомендуемый темп ' + info.bpm + ' BPM.' }));
        if (info.bpm !== S.bpm) panel.appendChild(h('div', { class: 'row' }, h('button', { class: 'sm', type: 'button', text: 'Поставить темп ' + info.bpm, onclick: function () { setBpm(info.bpm); renderPanel(); } })));
      }
      if (p.inst === 'sy') {
        panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Тембр' }), h('div', { class: 'seg', style: 'flex:1 1 0' }, E.TIMBRES.map(function (tb) {
          return h('button', { type: 'button', 'aria-pressed': String((p.timbre || 'piano') === tb.id), text: tb.name, onclick: function () { p.timbre = tb.id; renderPanel(); } });
        }))));
      }
    } else if (P.kind === 'drums') {
      panel.appendChild(chipsOf(E.GROOVES, function (g, i) { return i === p.groove; }, function (g, i) { p.groove = i; }));
      var gr = E.GROOVES[p.groove];
      panel.appendChild(h('p', { class: 'hint', text: 'Один такт 4/4, повторяется. Обычно такой ритм играют около ' + gr.bpm + ' BPM.' }));
      if (gr.bpm !== S.bpm) panel.appendChild(h('div', { class: 'row' }, h('button', { class: 'sm', type: 'button', text: 'Поставить темп ' + gr.bpm, onclick: function () { setBpm(gr.bpm); renderPanel(); } })));
    } else if (P.kind === 'sound') {
      panel.appendChild(chipsOf(E.SOUNDS, function (s) { return s.id === p.sound; }, function (s) {
        p.sound = s.id; p.steps = s.steps;
        if (s.tonal) p.note = SOUND_NOTE[s.id] || 45;
      }));
      var def = E.SOUNDS.filter(function (s) { return s.id === p.sound; })[0];
      if (def.tonal) {
        var lo = def.id === 'sub' || def.id === 'bass' ? 28 : 48, hi = lo + 31;
        var noteSel = h('select', { 'aria-label': 'Нота' }, (function () { var a = []; for (var m = lo; m <= hi; m++) a.push(h('option', { value: m, text: noteLabel(m), selected: m === p.note })); return a; })());
        noteSel.addEventListener('change', function () { p.note = parseInt(noteSel.value, 10); });
        panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Нота' }), noteSel));
      }
      panel.appendChild(h('p', { class: 'hint', text: 'Рисунок такта: 16 шестнадцатых. Подсвечены удары.' }));
      var grid = h('div', { class: 'grid16' }, p.steps.split('').map(function (c, i) {
        return h('button', { type: 'button', 'aria-pressed': String(c === 'x'), 'aria-label': 'Шаг ' + (i + 1), text: String(i + 1), onclick: function () {
          p.steps = p.steps.slice(0, i) + (c === 'x' ? '-' : 'x') + p.steps.slice(i + 1);
          renderPanel();
        } });
      }));
      panel.appendChild(grid);
      panel.appendChild(h('div', { class: 'chips' }, STEP_PRESETS.map(function (sp) {
        return h('button', { type: 'button', text: sp[0], onclick: function () { p.steps = sp[1]; renderPanel(); } });
      })));
    }
    panel.appendChild(h('div', { class: 'row' }, h('label', { text: 'Повторов' }), repIn, preview));
    panel.appendChild(h('div', { class: 'row' },
      h('button', { class: 'primary grow', type: 'button', text: editing ? 'Применить' : (P.kind === 'rack' ? 'Добавить каналы в Playlist' : P.kind === 'piano' ? 'Добавить мелодию в Playlist' : 'Добавить на дорожку'), onclick: commitPanel }),
      h('button', { type: 'button', text: 'Отмена', onclick: closePanel })));
    box.appendChild(panel);
  }

  // ---------------------------------------------------------------------------------------------- файл
  async function loadFile(file, metadata) {
    if (!file) return;
    status('Читаю файл…');
    var metadataTitle = metadata && typeof metadata.title === 'string' ? metadata.title.trim().slice(0, 160) : '';
    var metadataArtist = metadata && typeof metadata.artist === 'string' ? metadata.artist.trim().slice(0, 120) : '';
    var metadataAlbum = metadata && typeof metadata.album === 'string' ? metadata.album.trim().slice(0, 120) : '';
    var name = (metadataTitle || file.name || 'Файл').replace(/\.[^.]+$/, '').slice(0, 32);
    var ab = null;
    var buf = null;
    try {
      ensureCtx();
      ab = await file.arrayBuffer();
      file = null;
      buf = await ctx.decodeAudioData(ab);
      // Сжатые байты не нужны после декодирования; освобождаем ссылку до обработки PCM.
      ab = null;
      var sr = buf.sampleRate;
      var cut = false;
      var take = function (ch) {
        var prepared = E.prepareImportedAudioChannel(
          buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1)),
          sr,
          RATE,
          buf.duration + 1 / sr
        );
        cut = cut || prepared.cut;
        return prepared.samples;
      };
      var L = take(0);
      var R = buf.numberOfChannels > 1 ? take(1) : null;
      // После получения самостоятельных PCM-каналов больше не удерживаем AudioBuffer.
      buf = null;
      var t = addTrack({ kind: 'file', name: name, artist: metadataArtist || undefined, album: metadataAlbum || undefined, L: L, R: R, offset: 0 });
      computePeaks(t);
      changed(true, t.id);
      closePanel();
      status('Файл «' + name + '»' + (metadataArtist ? ' · ' + metadataArtist : '') + (metadataAlbum ? ' · ' + metadataAlbum : '') + ' добавлен' + (cut ? ' (импорт был ограничен доступной памятью)' : '') + '.');
    } catch (e) {
      // Не оставляем большие временные буферы достижимыми после ошибки.
      ab = null;
      buf = null;
      status('Не получилось открыть этот файл. Подойдут WAV, MP3, M4A, OGG.', true);
    }
  }

  // ---------------------------------------------------------------------------------------------- темп
  async function regenAll() {
    var gens = S.tracks.filter(genKind);
    if (!gens.length) { changed(true); return; }
    var wasPlaying = S.playing, pos = curPos();
    if (wasPlaying) pausePlay();
    S.busy = true;
    status('Пересчитываю дорожки под новый темп…');
    for (var i = 0; i < gens.length; i++) {
      await tick();
      try { renderUnit(gens[i]); } catch (e) { /* оставляем прежний звук */ }
    }
    S.busy = false;
    status('');
    changed(true);
    if (wasPlaying) startSrc(Math.min(pos, projDur()));
  }
  function setBpm(v) {
    v = clamp(Math.round(v) || 100, 40, 240);
    if (v === S.bpm) { $('bpm').value = v; return; }
    S.bpm = v;
    $('bpm').value = v;
    regenAll();
  }

  // ---------------------------------------------------------------------------------------------- мастеринг
  var SLIDERS = [
    { k: 'lufs', label: 'Громкость', min: -23, max: -8, step: 0.5, f: function (v) { return v.toFixed(1) + ' LUFS'; } },
    { k: 'ceiling', label: 'Потолок пика', min: -3, max: -0.1, step: 0.1, f: function (v) { return v.toFixed(1) + ' dBTP'; } },
    { k: 'hp', label: 'Срез низа', min: 0, max: 120, step: 5, f: function (v) { return v ? Math.round(v) + ' Гц' : 'выкл'; } },
    { k: 'low', label: 'Низ', min: -6, max: 6, step: 0.5, f: function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; } },
    { k: 'mid', label: 'Середина', min: -6, max: 6, step: 0.5, f: function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; } },
    { k: 'high', label: 'Верх', min: -6, max: 6, step: 0.5, f: function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' дБ'; } },
    { k: 'comp', label: 'Сжатие', min: 0, max: 100, step: 5, f: function (v) { return Math.round(v) + ' %'; } },
    { k: 'width', label: 'Ширина стерео', min: 0, max: 200, step: 5, f: function (v) { return Math.round(v) + ' %'; } },
    { k: 'noiseGate', label: 'Шумоподавление пауз', min: 0, max: 100, step: 5, f: function (v) { return Math.round(v) + ' %'; } },
  ];
  function renderMasterControls() {
    S.settings = E.normalizeMasterSettings(S.settings);
    var pr = $('presets');
    pr.textContent = '';
    E.MASTER_PRESETS.forEach(function (p) {
      pr.appendChild(h('button', { type: 'button', 'aria-pressed': String(S.preset === p.id), text: p.name, onclick: function () {
        S.preset = p.id;
        S.settings = Object.assign({}, p.s);
        renderMasterControls();
        saveSoon();
      } }));
    });
    var cur = E.MASTER_PRESETS.filter(function (p) { return p.id === S.preset; })[0];
    $('presetHint').textContent = cur ? cur.hint : 'Свои настройки';
    var box = $('msliders');
    box.textContent = '';
    SLIDERS.forEach(function (d) {
      box.appendChild(slider(d.label, d.min, d.max, d.step, S.settings[d.k], d.f, function (v) {
        S.settings[d.k] = v;
        S.preset = '';
        $('presetHint').textContent = 'Свои настройки';
        var all = $('presets').querySelectorAll('button');
        for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', 'false');
        saveSoon();
      }));
    });
  }
  function refreshMasterUi() {
    var fresh = masterFresh();
    var m = S.master;
    $('listenMaster').disabled = !fresh;
    $('expMaster').disabled = !fresh;
    if (!fresh && S.listen === 'master') S.listen = 'mix';
    $('listenMix').setAttribute('aria-pressed', String(S.listen === 'mix'));
    $('listenMaster').setAttribute('aria-pressed', String(S.listen === 'master'));
    if (m && !fresh) $('mstatus').textContent = 'Дорожки изменились: нажми «Обработать» ещё раз.';
  }
  function fnum(v, d) { return Number.isFinite(v) ? v.toFixed(d) : '—'; }
  function showReport(rep) {
    $('report').hidden = false;
    $('rb1').textContent = fnum(rep.before.lufs, 1);
    $('ra1').textContent = fnum(rep.after.lufs, 1);
    $('rb2').textContent = fnum(rep.before.peak, 1);
    $('ra2').textContent = fnum(rep.after.peak, 1);
    $('rb3').textContent = fnum(rep.before.plr, 1);
    $('ra3').textContent = fnum(rep.after.plr, 1);
    $('ra1').className = rep.reached ? 'good' : '';
    var notes = $('notes');
    notes.textContent = '';
    if (rep.reached) notes.appendChild(h('span', { class: 'pill ok', text: 'Цель достигнута' }));
    rep.notes.forEach(function (n) { notes.appendChild(h('div', { class: 'note', text: n })); });
  }
  async function doMaster() {
    if (S.busy || S.rec) return;
    if (!S.tracks.length) { $('mstatus').textContent = 'Сначала добавь дорожки.'; return; }
    S.busy = true;
    var wasPlaying = S.playing;
    if (wasPlaying) pausePlay();
    $('doMaster').disabled = true;
    try {
      var mix = mixFresh();
      var ver = S.ver;
      var res = await E.master(mix.buf.getChannelData(0), mix.buf.getChannelData(1), Object.assign({}, S.settings), function (name, k) {
        $('mstatus').textContent = name + '… ' + Math.round(k * 100) + ' %';
      });
      S.master = { buf: makeBuf(res.L, res.R), ver: ver, report: res.report };
      showReport(res.report);
      $('mstatus').textContent = 'Готово. Переключайся между «Микс» и «Мастер» и сравнивай.';
      S.listen = S.ver === ver ? 'master' : 'mix';
      refreshMasterUi();
      saveSoon();
    } catch (e) {
      $('mstatus').textContent = 'Мастеринг не получился: ' + (e && e.message ? e.message : e);
    }
    $('doMaster').disabled = false;
    S.busy = false;
    if (wasPlaying) startSrc(S.pos);
  }
  function listen(which) {
    if (which === 'master' && !masterFresh()) return;
    var wasPlaying = S.playing, pos = curPos();
    S.listen = which;
    refreshMasterUi();
    if (wasPlaying) startSrc(pos);
  }

  // ---------------------------------------------------------------------------------------------- экспорт
  var ackWait = null;
  var nativeExportBusy = false;
  var nativeExportSequence = 0;
  window.__ack = function (i) {
    if (ackWait && ackWait.i === i) {
      var pending = ackWait;
      ackWait = null;
      clearTimeout(pending.timer);
      pending.resolve();
    }
  };
  window.__exportError = function (msg) {
    var message = String(msg || 'Ошибка передачи файла.');
    if (ackWait) {
      var pending = ackWait;
      ackWait = null;
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    } else {
      status(message, true);
    }
  };
  window.__exportDone = function (ok, msg) { status(msg || (ok ? 'Готово.' : 'Не получилось сохранить файл.'), !ok); };
  function b64(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
    return btoa(s);
  }
  function waitNativeAck(index, send) {
    return new Promise(function (resolve, reject) {
      if (ackWait) {
        reject(new Error('Предыдущая операция экспорта ещё ожидается.'));
        return;
      }
      var pending = { i: index, resolve: resolve, reject: reject, timer: 0 };
      ackWait = pending;
      pending.timer = setTimeout(function () {
        if (ackWait === pending) {
          ackWait = null;
          reject(new Error(index === -1 ? 'телефон не подготовил файл' : 'телефон не ответил'));
        }
      }, 20000);
      try {
        send();
      } catch (error) {
        if (ackWait === pending) {
          ackWait = null;
          clearTimeout(pending.timer);
        }
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  async function sendNative(name, bytes, mimeType, kind, totalBytes, totalChunks) {
    if (nativeExportBusy) throw new Error('Уже выполняется другой экспорт.');
    nativeExportBusy = true;
    var transferId = Date.now().toString(36) + '-' + (++nativeExportSequence).toString(36);
    var started = false, completed = false;
    try {
      var CH = 96 * 1024;
      var MAX_BYTES = Number.MAX_SAFE_INTEGER;
      var streaming = bytes && typeof bytes.next === 'function';
      var size = Number.isSafeInteger(totalBytes) ? totalBytes : bytes.length;
      var n = Number.isSafeInteger(totalChunks) ? totalChunks : Math.ceil(size / CH);
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_BYTES ||
          !Number.isSafeInteger(n) || n <= 0 || n !== Math.ceil(size / CH)) {
        throw new Error('Некорректный размер файла или число блоков экспорта.');
      }
      started = true;
      await waitNativeAck(-1, function () {
        post({ t: 'exp-start', id: transferId, name: name, size: size, chunks: n, mime: mimeType || 'audio/wav', kind: kind || 'track' });
      });
      var sent = 0, sentBytes = 0;
      async function sendChunk(chunk, index) {
        var requiredBytes = Math.min(CH, size - index * CH);
        if (!(chunk instanceof Uint8Array) || chunk.length !== requiredBytes) {
          throw new Error('Размер блока экспорта не совпадает с ожидаемым.');
        }
        await waitNativeAck(index, function () {
          post({ t: 'exp-chunk', id: transferId, i: index, b: b64(chunk) });
        });
        sent++;
        sentBytes += chunk.length;
        if (index % 8 === 0) status('Передаю файл: ' + Math.round((sent / n) * 100) + ' %');
      }
      if (streaming) {
        var item;
        while (!(item = bytes.next()).done) await sendChunk(item.value, sent);
      } else {
        for (var i = 0; i < n; i++) await sendChunk(bytes.subarray(i * CH, Math.min(size, (i + 1) * CH)), i);
      }
      if (sent !== n || sentBytes !== size) throw new Error('Размер или число частей файла не совпадает с объявленным.');
      await waitNativeAck(-2, function () { post({ t: 'exp-end', id: transferId }); });
      completed = true;
      status('Файл готов. Выбери, куда его сохранить или отправить.');
    } finally {
      if (started && !completed) {
        try { post({ t: 'exp-cancel', id: transferId }); } catch (_) { /* WebView уже закрыт */ }
      }
      nativeExportBusy = false;
      if (ackWait) {
        var pending = ackWait;
        ackWait = null;
        clearTimeout(pending.timer);
        pending.reject(new Error('Передача файла прервана.'));
      }
    }
  }
  function downloadBlob(name, bytes, mimeType) {
    var parts = Array.isArray(bytes) ? bytes : [bytes];
    var url = URL.createObjectURL(new Blob(parts, { type: mimeType || 'audio/wav' }));
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
    status('Файл «' + name + '» отправлен на скачивание. Если ничего не скачалось, открой студию в приложении.');
  }

  function shiftedAutomation(points, startSec) {
    if (!Array.isArray(points)) return [];
    return points.filter(function (point) { return point && typeof point === 'object'; }).map(function (point) {
      return { time: Number(point.time) - startSec, value: Number(point.value) };
    }).filter(function (point) { return Number.isFinite(point.time) && Number.isFinite(point.value); });
  }

  function exportTrackWav(track) {
    if (S.busy || S.rec) { status('Дождись завершения текущей обработки.', true); return; }
    if (nativeExportBusy) { status('Уже выполняется другой экспорт.', true); return; }
    if (!track || !track.L || (track.kind !== 'file' && track.kind !== 'voice')) {
      status('Для экспорта WAV выбери импортированную аудиодорожку.', true);
      return;
    }
    try {
      status('Собираю WAV дорожки «' + track.name + '»…');
      var rendered = srcOf(track);
      // Export every sample in the clip; MAX_PROJECT_SECONDS is only an analysis/recording guard.
      var frames = Math.min(Math.floor(rendered.play), rendered.L.length);
      if (!Number.isSafeInteger(frames) || frames < 1) throw new Error('В дорожке нет аудиоданных для экспорта.');
      var tags = { title: track.name, artist: track.artist, album: track.album };
      var infoBytes = E.wavInfoChunkByteLength(tags);
      var exportLayout = E.wav16Layout(frames, infoBytes);
      var exportBytes = exportLayout.totalBytes;
      var startSec = trackStartSec(track);
      var stereo = E.mixdown([{
        L: rendered.L,
        R: rendered.R,
        gain: E.fromDb(track.gainDb),
        pan: track.pan,
        offset: 0,
        play: frames,
        gainAutomation: shiftedAutomation(track.automation && track.automation.gain, startSec),
        panAutomation: shiftedAutomation(track.automation && track.automation.pan, startSec)
      }], frames);
      E.guardPeaks(stereo.L, stereo.R);
      var chunkBytes = 96 * 1024;
      var totalBytes = exportBytes;
      var totalChunks = Math.ceil(totalBytes / chunkBytes);
      var wavChunks = E.encodeWav16InfoChunks(stereo.L, stereo.R, RATE, chunkBytes, tags);
      var stem = String(track.name || 'audio-track')
        .replace(/[\\\\/:*?"<>|\\u0000-\\u001f]/g, '-')
        .replace(/\\s+/g, ' ').slice(0, 64).replace(/[ .]+$/g, '') || 'audio-track';
      var date = new Date().toISOString().slice(0, 10);
      var name = stem + '-' + date + '.wav';
      if (window.ReactNativeWebView) {
        sendNative(name, wavChunks, 'audio/wav', 'track', totalBytes, totalChunks)
          .catch(function (error) { status('Ошибка экспорта дорожки: ' + (error && error.message ? error.message : String(error)), true); });
      } else {
        downloadBlob(name, Array.from(wavChunks), 'audio/wav');
      }
    } catch (error) {
      status('Не удалось экспортировать дорожку: ' + (error && error.message ? error.message : String(error)), true);
    }
  }

  function exportWav(which) {
    if (S.busy) { status('Дождись конца обработки.', true); return; }
    if (!S.tracks.length) { status('Нет дорожек для экспорта.', true); return; }
    status('Собираю ' + (which === 'master' ? 'мастер' : 'микс') + '…');
    var buf = (which === 'master' && masterFresh()) ? S.master.buf : mixFresh().buf;
    var L = buf.getChannelData(0);
    var R = buf.getChannelData(1);
    var date = new Date();
    var stamp = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    var label = which === 'master' ? 'master' : 'mix';
    var name = 'music-master-' + label + '-' + stamp + '.wav';
    var chunkBytes = 96 * 1024;
    var layout = E.wav16Layout(L.length, 0);
    var headerBytes = layout.dataOffset;
    var firstFrames = Math.max(1, Math.floor((chunkBytes - headerBytes) / 4));
    var nextFrames = Math.floor(chunkBytes / 4);
    var totalBytes = layout.totalBytes;
    var totalChunks = 1 + Math.ceil(Math.max(0, L.length - firstFrames) / nextFrames);
    var wavChunks = E.encodeWav16Chunks(L, R, RATE, chunkBytes);
    if (window.ReactNativeWebView) {
      sendNative(name, wavChunks, 'audio/wav', label, totalBytes, totalChunks)
        .catch(function (error) { status('Ошибка экспорта WAV: ' + (error && error.message ? error.message : String(error)), true); });
    } else {
      downloadBlob(name, Array.from(wavChunks), 'audio/wav');
    }
  }

  function projectMeta() {
    return {
      v:1,bpm:S.bpm,nextId:S.nextId,latency:S.latency,metro:S.metro,countIn:S.countIn,
      settings:S.settings,preset:S.preset,
      tracks:S.tracks.map(function (t) {
        return {
          id:t.id,kind:t.kind,name:t.name,artist:t.artist||undefined,album:t.album||undefined,gainDb:t.gainDb,pan:t.pan,mute:t.mute,solo:t.solo,
          offset:t.offset,params:t.params||null,
          fx:t.fx||{low:0,mid:0,high:0,comp:0,delayMix:0,delayTimeMs:260,delayFeedback:30,reverb:0},
          automation:E.normalizeTrackAutomation(t.automation),repeats:t.repeats||0,clean:!!t.clean,fadeInMs:t.fadeInMs||0,fadeOutMs:t.fadeOutMs||0,fadeInCurve:Number.isFinite(t.fadeInCurve)?t.fadeInCurve:50,fadeOutCurve:Number.isFinite(t.fadeOutCurve)?t.fadeOutCurve:50,crossfadeMs:t.crossfadeMs||100,crossfadePeerId:t.crossfadePeerId||undefined,sourceId:t.L?audioSourceId(t):undefined,segmentStartSample:t.L?clipSegmentStartSample(t):undefined,segmentEndSample:t.L?clipSegmentEndSample(t):undefined,trimStartSample:t.L?clipStartSample(t):undefined,trimEndSample:t.L?clipEndSample(t):undefined
        };
      })
    };
  }
  function projectAudioSources() {
    var sources = [];
    var seen = Object.create(null);
    for (var i = 0; i < S.tracks.length; i++) {
      var track = S.tracks[i];
      if (genKind(track) || !track.L) continue;
      var sourceId = audioSourceId(track);
      if (seen[sourceId]) continue;
      seen[sourceId] = true;
      sources.push({ id: sourceId, L: track.L, R: track.R || null });
    }
    return sources;
  }
  function base64EncodedLength(byteLength) { return Math.ceil(byteLength / 3) * 4; }
  function makeProjectJsonTransfer(meta, exportedAt) {
    var CH = 96 * 1024;
    var RAW_BASE64_CHUNK = 48 * 1024;
    var encoder = new TextEncoder();
    var sources = projectAudioSources();
    var prefix = '{"format":"music-master-ai-studio-project","version":2,"exportedAt":' +
      JSON.stringify(exportedAt) + ',"meta":' + JSON.stringify(meta) + ',"audio":{';
    var suffix = '}}';
    var size = encoder.encode(prefix).length + encoder.encode(suffix).length;
    var entries = [];
    for (var i = 0; i < sources.length; i++) {
      var source = sources[i];
      var head = (i ? ',' : '') + JSON.stringify(String(source.id)) + ':{"L":"';
      size += head.length + base64EncodedLength(source.L.byteLength) + 6 +
        (source.R ? 2 + base64EncodedLength(source.R.byteLength) : 4) + 1;
      entries.push({ source: source, head: head });
    }
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new Error('Размер резервной копии превышает точность счётчика JavaScript.');
    }
    function* chunks() {
      var pending = new Uint8Array(CH);
      var used = 0;
      function* appendText(value) {
        var bytes = encoder.encode(value);
        var offset = 0;
        while (offset < bytes.length) {
          var take = Math.min(CH - used, bytes.length - offset);
          pending.set(bytes.subarray(offset, offset + take), used);
          used += take;
          offset += take;
          if (used === CH) {
            yield pending;
            pending = new Uint8Array(CH);
            used = 0;
          }
        }
      }
      function* appendAudioBase64(data) {
        var bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        for (var offset = 0; offset < bytes.length; offset += RAW_BASE64_CHUNK) {
          yield* appendText(b64(bytes.subarray(offset, Math.min(bytes.length, offset + RAW_BASE64_CHUNK))));
        }
      }
      yield* appendText(prefix);
      for (var i = 0; i < entries.length; i++) {
        var source = entries[i].source;
        yield* appendText(entries[i].head);
        yield* appendAudioBase64(source.L);
        yield* appendText('","R":');
        if (source.R) {
          yield* appendText('"');
          yield* appendAudioBase64(source.R);
          yield* appendText('"');
        } else yield* appendText('null');
        yield* appendText('}');
      }
      yield* appendText(suffix);
      if (used) yield pending.slice(0, used);
    }
    return { size: size, chunks: chunks() };
  }
  async function exportProject() {
    if (S.busy || S.rec) { status('Останови запись перед созданием копии проекта.',true); return; }
    if (!S.tracks.length) { status('В проекте пока нет дорожек.',true); return; }
    S.busy = true;
    try {
      status('Подготавливаю потоковую резервную копию проекта…');
      await tick();
      var transfer = makeProjectJsonTransfer(projectMeta(), new Date().toISOString());
      var date = new Date();
      var stamp = date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
      var name='music-master-project-'+stamp+'.mmproj';
      var chunkCount = Math.ceil(transfer.size / (96 * 1024));
      if (window.ReactNativeWebView) {
        await sendNative(name,transfer.chunks,'application/vnd.music-master.project+json','project',transfer.size,chunkCount);
      } else {
        downloadBlob(name,Array.from(transfer.chunks),'application/vnd.music-master.project+json');
      }
    } catch (error) {
      status('Не удалось создать копию проекта: '+(error&&error.message?error.message:error),true);
    }
    S.busy = false;
  }



  // ---------------------------------------------------------------------------------------------- импорт .mmproj
  var nativeImport = null;
  var nativeImportSeen = {};
  var pendingImportedProject = null;

  function prettyBytes(bytes) {
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' КБ';
    return (bytes / (1024 * 1024)).toFixed(2) + ' МБ';
  }
  function showImportPreview(meta) {
    var summary = E.summarizeStudioProject(meta);
    var kinds = [
      ['voice', 'вокал'], ['file', 'аудиофайлы'], ['inst', 'инструменты'],
      ['drums', 'барабаны'], ['sound', 'звуки']
    ];
    var parts = kinds.filter(function (entry) { return summary.counts[entry[0]] > 0; })
      .map(function (entry) { return entry[1] + ': ' + summary.counts[entry[0]]; });
    $('importPreviewText').textContent =
      summary.trackCount + ' дорожек · ' + meta.bpm + ' BPM · ' +
      summary.audioTrackCount + ' аудиодорожек с исходным звуком';
    $('importPreviewStats').textContent =
      parts.join(' / ') + (parts.length ? ' · ' : '') +
      'PCM: ' + prettyBytes(summary.audioBytes) +
      (summary.audioDurationSeconds > 0 ? ' · до ' + summary.audioDurationSeconds.toFixed(1) + ' с' : '');
    $('importPreviewNames').textContent = 'Дорожки: ' +
      summary.trackNames.join(' · ') +
      (summary.trackCount > summary.trackNames.length ? ' · и ещё ' + (summary.trackCount - summary.trackNames.length) : '');
    $('importPreviewWarning').hidden = S.tracks.length === 0;
    $('importPreviewWarning').textContent = S.tracks.length
      ? 'В текущем проекте ' + S.tracks.length + ' дорожек. После подтверждения они будут заменены новым проектом.'
      : 'Текущая сессия пуста. Файл будет сохранён в локальную базу студии.';
    $('importConfirm').textContent = S.tracks.length ? 'Заменить проект и открыть' : 'Открыть этот проект';
    $('importPreview').hidden = false;
    $('importConfirm').disabled = false;
  }

  async function importProjectText(raw) {
    if (S.busy || S.rec) { status('Останови запись и текущую обработку перед открытием проекта.', true); return false; }
    S.busy = true;
    try {
      var meta = E.parseStudioProjectText(raw).meta;
      var previousBpm = S.bpm;
      var staged = [];
      try {
        S.bpm = meta.bpm;
        for (var i = 0; i < meta.tracks.length; i++) {
          var m = meta.tracks[i];
          var t = {
            id:m.id,kind:m.kind,name:m.name,artist:m.artist,album:m.album,gainDb:m.gainDb,pan:m.pan,mute:m.mute,solo:m.solo,
            offset:m.offset,params:m.params,fx:E.normalizeTrackFx(m.fx),automation:E.normalizeTrackAutomation(m.automation),
            repeats:m.repeats,clean:m.clean,fadeInMs:Number.isFinite(m.fadeInMs)?clamp(m.fadeInMs,0,3000):0,fadeOutMs:Number.isFinite(m.fadeOutMs)?clamp(m.fadeOutMs,0,3000):0,fadeInCurve:Number.isFinite(m.fadeInCurve)?clamp(m.fadeInCurve,0,100):50,fadeOutCurve:Number.isFinite(m.fadeOutCurve)?clamp(m.fadeOutCurve,0,100):50,crossfadeMs:Number.isFinite(m.crossfadeMs)?clamp(m.crossfadeMs,20,3000):100,crossfadePeerId:Number.isSafeInteger(m.crossfadePeerId)&&m.crossfadePeerId>0?m.crossfadePeerId:0,sourceId:Number.isSafeInteger(m.sourceId)&&m.sourceId>0?m.sourceId:m.id,segmentStartSample:Number.isSafeInteger(m.segmentStartSample)?m.segmentStartSample:0,segmentEndSample:Number.isSafeInteger(m.segmentEndSample)?m.segmentEndSample:undefined,trimStartSample:Number.isSafeInteger(m.trimStartSample)?m.trimStartSample:undefined,trimEndSample:Number.isSafeInteger(m.trimEndSample)?m.trimEndSample:undefined
          };
          if (genKind(t)) {
            await tick();
            renderUnit(t);
            t.repeats = m.repeats;
            clampRepeats(t);
          } else {
            t.L = m.L;
            t.R = m.R || null;
            var importedSegment = E.normalizeClipRegion(t.L.length,
              Number.isSafeInteger(t.segmentStartSample) ? t.segmentStartSample : 0,
              Number.isSafeInteger(t.segmentEndSample) ? t.segmentEndSample : t.L.length, RATE);
            t.segmentStartSample = importedSegment.startSample;
            t.segmentEndSample = importedSegment.endSample;
            var importedRegion = E.normalizeClipRegion(t.L.length,
              Number.isSafeInteger(t.trimStartSample) ? t.trimStartSample : t.segmentStartSample,
              Number.isSafeInteger(t.trimEndSample) ? t.trimEndSample : t.segmentEndSample,
              RATE, 20, t.segmentStartSample, t.segmentEndSample);
            t.trimStartSample = importedRegion.startSample;
            t.trimEndSample = importedRegion.endSample;
            computePeaks(t);
          }
          staged.push(t);
        }
      } finally {
        S.bpm = previousBpm;
      }
      pendingImportedProject = { meta: meta, tracks: staged };
      showImportPreview(meta);
      status('Копия проверена. Просмотри состав проекта и подтверди открытие.');
      return true;
    } catch (error) {
      pendingImportedProject = null;
      $('importPreview').hidden = true;
      status('Не удалось подготовить проект: ' + (error && error.message ? error.message : String(error)), true);
      return false;
    } finally {
      S.busy = false;
      refreshMasterUi();
    }
  }

  async function confirmImportProject() {
    if (!pendingImportedProject || S.busy || S.rec) return;
    clearTimeout(S.saveTimer);
    S.saveTimer = 0;
    S.busy = true;
    $('importConfirm').disabled = true;
    try {
      var pending = pendingImportedProject;
      // IndexedDB transaction completes before the current in-memory session is replaced.
      await idbCommitProject(pending.meta, pending.tracks);
      stopPreview();
      stopSrc();
      S.playing = false;
      S.pos = 0;
      trackAudioCache.clear();
      S.tracks = pending.tracks;
      S.nextId = pending.meta.nextId;
      S.bpm = pending.meta.bpm;
      S.latency = pending.meta.latency;
      S.latencySet = true;
      S.metro = pending.meta.metro !== false;
      S.countIn = pending.meta.countIn !== false;
      S.settings = E.normalizeMasterSettings(Object.assign({}, S.settings, pending.meta.settings || {}));
      S.preset = pending.meta.preset || 'std';
      S.listen = 'mix';
      S.mix = null;
      S.master = null;
      S.dur = 0;
      $('bpm').value = S.bpm;
      $('lat').value = S.latency;
      $('metro').setAttribute('aria-pressed', String(S.metro));
      $('countin').setAttribute('aria-pressed', String(S.countIn));
      renderMasterControls();
      pendingAudio = {};
      historyApplying = true;
      changed(true);
      historyApplying = false;
      undoStack = [];
      redoStack = [];
      historyLast = historySnapshot();
      historyButtons();
      pendingImportedProject = null;
      $('importPreview').hidden = true;
      status('Проект открыт и сохранён локально: ' + S.tracks.length + ' дорожек, ' + S.bpm + ' BPM.');
      return true;
    } catch (error) {
      historyApplying = false;
      $('importConfirm').disabled = false;
      status('Не удалось сохранить проект. Текущая сессия не заменена: ' +
        (error && error.message ? error.message : String(error)), true);
      return false;
    } finally {
      S.busy = false;
      refreshMasterUi();
      updateClock();
    }
  }

  function cancelImportProject() {
    pendingImportedProject = null;
    $('importPreview').hidden = true;
    $('importConfirm').disabled = false;
    status('Импорт отменён. Текущая сессия не изменена.');
  }

  function abortNativeImport(message) {
    nativeImport = null;
    status(message || 'Не удалось прочитать файл проекта.', true);
  }
  function onNativeProjectMessage(event) {
    var raw = event && event.data;
    if (typeof raw !== 'string') return;
    var m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string' || m.t.indexOf('imp-') !== 0) return;
    var key = m.t + ':' + String(m.id || '') + ':' + String(m.i == null ? '' : m.i);
    if (nativeImportSeen[key]) return;
    nativeImportSeen[key] = true;
    if (m.t === 'imp-start') {
      nativeImportSeen = {};
      nativeImportSeen[key] = true;
      nativeImport = { id:String(m.id), parts:[], next:0, chars:0, size:Number(m.size) || 0 };
      status('Читаю резервную копию проекта…');
    } else if (m.t === 'imp-chunk') {
      if (!nativeImport || nativeImport.id !== String(m.id)) return;
      if (typeof m.s !== 'string' || !Number.isInteger(m.i)) return abortNativeImport('Передача проекта повреждена.');
      if (m.i < nativeImport.next) return;
      if (m.i !== nativeImport.next) return abortNativeImport('Части файла пришли не по порядку. Повтори импорт.');
      nativeImport.parts.push(m.s);
      nativeImport.chars += m.s.length;
      nativeImport.next++;
      if (!Number.isSafeInteger(nativeImport.chars)) return abortNativeImport('Размер резервной копии превышает точность счётчика JavaScript.');
    } else if (m.t === 'imp-end') {
      if (!nativeImport || nativeImport.id !== String(m.id)) return;
      if (nativeImport.next !== Number(m.chunks)) return abortNativeImport('Не все части проекта были переданы.');
      var text = nativeImport.parts.join('');
      nativeImport = null;
      importProjectText(text);
    } else if (m.t === 'imp-cancel') {
      nativeImport = null;
      status('Открытие проекта отменено. Текущая сессия не изменена.');
    } else if (m.t === 'imp-error') {
      abortNativeImport(String(m.message || 'Ошибка чтения файла.'));
    }
  }
  window.addEventListener('message', onNativeProjectMessage);
  document.addEventListener('message', onNativeProjectMessage);

  // ---------------------------------------------------------------------------------------------- сохранение проекта (IndexedDB)
  var dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      try {
        var rq = indexedDB.open('music-master-studio', 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function idbPut(k, v) { return idb().then(function (db) { return new Promise(function (res, rej) { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; }); }).catch(function () { /* без сохранения */ }); }
  function idbGet(k) { return idb().then(function (db) { return new Promise(function (res, rej) { var rq = db.transaction('kv').objectStore('kv').get(k); rq.onsuccess = function () { res(rq.result); }; rq.onerror = function () { rej(rq.error); }; }); }).catch(function () { return undefined; }); }
  function idbDel(k) {
    return enqueueIdbWrite(function () {
      return idb().then(function (db) {
        return new Promise(function (res) {
          var tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete(k);
          tx.oncomplete = res;
          tx.onerror = res;
        });
      }).catch(function () { /* без сохранения */ });
    });
  }
  function idbClear() {
    return enqueueIdbWrite(function () {
      return idb().then(function (db) {
        return new Promise(function (res) {
          var tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').clear();
          tx.oncomplete = res;
          tx.onerror = res;
        });
      }).catch(function () { /* без сохранения */ });
    });
  }
  var pendingAudio = {};
  function saveSoon(audioId) {
    if (audioId) pendingAudio[audioId] = true;
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(saveNow, 1500);
  }

  function storedTrackMeta(t) {
    return {
      id:t.id,kind:t.kind,name:t.name,artist:t.artist||undefined,album:t.album||undefined,gainDb:t.gainDb,pan:t.pan,mute:t.mute,solo:t.solo,
      offset:t.offset,params:t.params||null,
      fx:t.fx||{low:0,mid:0,high:0,comp:0,delayMix:0,delayTimeMs:260,delayFeedback:30,reverb:0},
      automation:E.normalizeTrackAutomation(t.automation),repeats:t.repeats||0,clean:!!t.clean,fadeInMs:t.fadeInMs||0,fadeOutMs:t.fadeOutMs||0,fadeInCurve:Number.isFinite(t.fadeInCurve)?t.fadeInCurve:50,fadeOutCurve:Number.isFinite(t.fadeOutCurve)?t.fadeOutCurve:50,crossfadeMs:t.crossfadeMs||100,crossfadePeerId:t.crossfadePeerId||undefined,sourceId:t.L?audioSourceId(t):undefined,segmentStartSample:t.L?clipSegmentStartSample(t):undefined,segmentEndSample:t.L?clipSegmentEndSample(t):undefined,trimStartSample:t.L?clipStartSample(t):undefined,trimEndSample:t.L?clipEndSample(t):undefined
    };
  }
  function storedProjectMeta(meta, tracks) {
    return {
      v:1,bpm:meta.bpm,nextId:meta.nextId,latency:meta.latency,metro:meta.metro,
      countIn:meta.countIn,settings:meta.settings,preset:meta.preset,
      tracks:tracks.map(storedTrackMeta)
    };
  }
  var idbWriteQueue = Promise.resolve();
  function enqueueIdbWrite(work) {
    var current = idbWriteQueue.then(work, work);
    idbWriteQueue = current.then(function () {}, function () {});
    return current;
  }
  function idbWriteProject(meta, audioTracks, pruneAudio) {
    return enqueueIdbWrite(function () {
      return idb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx;
          try {
            tx = db.transaction('kv', 'readwrite');
            var store = tx.objectStore('kv');
            var keep = Object.create(null);
            var sourceWrites = Object.create(null);
            audioTracks.forEach(function (track) {
              if (track.L) {
                var key = audioStorageKey(track);
                keep[key] = true;
                if (!sourceWrites[key]) {
                  sourceWrites[key] = true;
                  store.put({ L:track.L, R:track.R||null }, key);
                }
              }
            });
            store.put(meta, 'meta');
            if (pruneAudio) {
              var cursorRequest = store.openCursor();
              cursorRequest.onsuccess = function () {
                var cursor = cursorRequest.result;
                if (!cursor) return;
                if (typeof cursor.key === 'string' && cursor.key.indexOf('a:') === 0 && !keep[cursor.key]) cursor.delete();
                cursor.continue();
              };
              cursorRequest.onerror = function () { try { tx.abort(); } catch (e) { /* already closed */ } };
            }
            tx.oncomplete = resolve;
            tx.onerror = function () { reject(tx.error || new Error('Ошибка записи IndexedDB.')); };
            tx.onabort = function () { reject(tx.error || new Error('Запись проекта отменена хранилищем.')); };
          } catch (error) { reject(error); }
        });
      });
    });
  }
  function idbCommitProject(meta, tracks) {
    return idbWriteProject(storedProjectMeta(meta, tracks), tracks, true);
  }
  var pendingAudio = {};
  function saveSoon(audioId) {
    if (audioId) pendingAudio[audioId] = true;
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(saveNow, 1500);
  }
  async function saveNow() {
    if (S.rec || S.busy) return;
    var ids = Object.keys(pendingAudio);
    pendingAudio = {};
    var changed = Object.create(null);
    ids.forEach(function (id) { changed[id] = true; });
    var audioTracks = S.tracks.filter(function (track) { return changed[String(track.id)] && track.L; });
    var meta = {
      v:1,bpm:S.bpm,nextId:S.nextId,latency:S.latency,metro:S.metro,countIn:S.countIn,settings:S.settings,preset:S.preset,
      tracks:S.tracks.map(storedTrackMeta)
    };
    await idbWriteProject(meta, audioTracks, false);
  }
  async function restore(meta) {
    if (S.busy) return;
    S.busy = true;
    var previousBpm = S.bpm;
    try {
      if (!meta || !Array.isArray(meta.tracks) || !meta.tracks.length) throw new Error('В локальной базе нет дорожек проекта.');
      var staged = [];
      var restoredAudioSources = Object.create(null);
      S.bpm = meta.bpm || 100;
      for (var i = 0; i < meta.tracks.length; i++) {
        var m = meta.tracks[i];
        var t = {
          id:m.id,kind:m.kind,name:m.name,artist:m.artist,album:m.album,gainDb:m.gainDb,pan:m.pan,mute:m.mute,solo:m.solo,
          offset:m.offset,params:m.params,fx:E.normalizeTrackFx(m.fx),automation:E.normalizeTrackAutomation(m.automation),
          repeats:m.repeats,clean:m.clean,fadeInMs:Number.isFinite(m.fadeInMs)?clamp(m.fadeInMs,0,3000):0,fadeOutMs:Number.isFinite(m.fadeOutMs)?clamp(m.fadeOutMs,0,3000):0,
          fadeInCurve:Number.isFinite(m.fadeInCurve)?clamp(m.fadeInCurve,0,100):50,
          fadeOutCurve:Number.isFinite(m.fadeOutCurve)?clamp(m.fadeOutCurve,0,100):50,
          crossfadeMs:Number.isFinite(m.crossfadeMs)?clamp(m.crossfadeMs,20,3000):100,
          crossfadePeerId:Number.isSafeInteger(m.crossfadePeerId)&&m.crossfadePeerId>0?m.crossfadePeerId:0,
          sourceId:Number.isSafeInteger(m.sourceId)&&m.sourceId>0?m.sourceId:m.id,
          segmentStartSample:Number.isSafeInteger(m.segmentStartSample)?m.segmentStartSample:0,
          segmentEndSample:Number.isSafeInteger(m.segmentEndSample)?m.segmentEndSample:undefined,
          trimStartSample:Number.isSafeInteger(m.trimStartSample)?m.trimStartSample:undefined,
          trimEndSample:Number.isSafeInteger(m.trimEndSample)?m.trimEndSample:undefined
        };
        if (genKind(t)) {
          await tick();
          renderUnit(t);
          t.repeats = m.repeats;
          clampRepeats(t);
        } else {
          var sourceKey = audioStorageKey(t);
          var a = restoredAudioSources[String(t.sourceId)];
          if (!a) {
            a = await idbGet(sourceKey);
            if (!a || !a.L || typeof a.L.length !== 'number') throw new Error('Не найдены аудиоданные дорожки «' + t.name + '».');
            restoredAudioSources[String(t.sourceId)] = a;
          }
          t.L = a.L;
          t.R = a.R || null;
          if (t.R && t.R.length !== t.L.length) throw new Error('Повреждены стереоданные дорожки «' + t.name + '».');
          var localSegment = E.normalizeClipRegion(t.L.length, t.segmentStartSample || 0,
            Number.isSafeInteger(t.segmentEndSample) ? t.segmentEndSample : t.L.length, RATE);
          t.segmentStartSample = localSegment.startSample;
          t.segmentEndSample = localSegment.endSample;
          var localRegion = E.normalizeClipRegion(t.L.length,
            Number.isSafeInteger(t.trimStartSample) ? t.trimStartSample : t.segmentStartSample,
            Number.isSafeInteger(t.trimEndSample) ? t.trimEndSample : t.segmentEndSample,
            RATE, 20, t.segmentStartSample, t.segmentEndSample);
          t.trimStartSample = localRegion.startSample;
          t.trimEndSample = localRegion.endSample;
          computePeaks(t);
        }
        staged.push(t);
      }

      stopPreview();
      stopSrc();
      S.playing = false;
      S.pos = 0;
      trackAudioCache.clear();
      S.tracks = staged;
      S.nextId = meta.nextId || 1;
      S.latency = meta.latency || 0;
      S.latencySet = true;
      S.metro = meta.metro !== false;
      S.countIn = meta.countIn !== false;
      if (meta.settings) S.settings = E.normalizeMasterSettings(Object.assign({}, S.settings, meta.settings));
      S.preset = meta.preset == null ? 'std' : meta.preset;
      S.listen = 'mix';
      S.mix = null;
      S.master = null;
      $('bpm').value = S.bpm;
      $('lat').value = S.latency;
      $('metro').setAttribute('aria-pressed', String(S.metro));
      $('countin').setAttribute('aria-pressed', String(S.countIn));
      renderMasterControls();
      pendingAudio = {};
      historyApplying = true;
      changed(true);
      historyApplying = false;
      undoStack = [];
      redoStack = [];
      historyLast = historySnapshot();
      historyButtons();
      status('Проект восстановлен после перезапуска: ' + S.tracks.length + ' дорожек.');
    } catch (error) {
      S.bpm = previousBpm;
      status('Не удалось полностью восстановить проект. Текущие данные не заменены: ' +
        (error && error.message ? error.message : String(error)), true);
    } finally {
      S.busy = false;
      refreshMasterUi();
      updateClock();
    }
  }

  // ---------------------------------------------------------------------------------------------- запуск
  function init() {
    renderMasterControls();
    renderVoiceInput();
    scheduleNonCriticalStartup(function () {
      idbGet('voice-input').then(function (saved) {
        if (saved && typeof saved === 'object') {
          voiceInput = Object.assign(voiceInput, saved);
          renderVoiceInput();
        }
      });
      idbGet('fx-presets').then(function (presets) {
        if (Array.isArray(presets)) {
          S.fxPresets = presets.slice(0, 30).filter(function (p) {
            return p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim();
          }).map(function (p) {
            return { id: p.id, name: p.name.slice(0, 40), fx: E.copyTrackFx(p.fx) };
          });
          renderTracks();
        }
      });
      idbGet('meta').then(function (meta) {
        if (meta && meta.tracks && meta.tracks.length && !S.tracks.length) {
          $('restore').hidden = false;
          $('restoreText').textContent = 'Найден прошлый проект: ' + meta.tracks.length + ' дорожек, темп ' + (meta.bpm || 100) + ' BPM.';
          $('restoreYes').onclick = function () { $('restore').hidden = true; restore(meta); };
          $('restoreNo').onclick = function () { $('restore').hidden = true; idbClear(); };
        }
      });
    }, 1600);
    // Device enumeration can cross the WebView/native bridge. It is not needed
    // to show the studio or edit tracks, so run it after the first paint.
    scheduleNonCriticalStartup(function () {
      if (!document.hidden) refreshMicDevices(false);
    }, 2200);
    historyLast = historySnapshot();
    historyButtons();
    refreshMasterUi();
    updateClock();
    $('play').addEventListener('click', togglePlay);
    $('toStart').addEventListener('click', function () { seekTo(0); });
    $('undo1').addEventListener('click', function () { undoSteps(1); });
    $('undo2').addEventListener('click', function () { undoSteps(2); });
    $('undo3').addEventListener('click', function () { undoSteps(3); });
    $('redo1').addEventListener('click', function () { redoSteps(1); });
    $('redo2').addEventListener('click', function () { redoSteps(2); });
    $('redo3').addEventListener('click', function () { redoSteps(3); });
    $('rec').addEventListener('click', function () { if (S.rec) stopRec(); else startRec(); });
    $('micRefresh').addEventListener('click', function () { refreshMicDevices(true); });
    $('micDevice').addEventListener('change', function () { setVoiceInputValue('deviceId', $('micDevice').value); });
    $('micGain').addEventListener('input', function () { setVoiceInputValue('gainDb', clamp(parseInt($('micGain').value,10)||0,-12,18)); });
    $('micMonitor').addEventListener('click', function () { setVoiceInputValue('monitor', !voiceInput.monitor); });
    $('micNoise').addEventListener('change', function () { setVoiceInputValue('noiseSuppression', $('micNoise').checked); });
    $('micEcho').addEventListener('change', function () { setVoiceInputValue('echoCancellation', $('micEcho').checked); });
    $('micAgc').addEventListener('change', function () { setVoiceInputValue('autoGainControl', $('micAgc').checked); });
    $('seek').addEventListener('input', function () { seekTo((parseInt($('seek').value, 10) / 1000) * projDur()); });
    $('bpm').addEventListener('change', function () { setBpm(parseFloat($('bpm').value)); });
    $('bpmDown').addEventListener('click', function () { setBpm(S.bpm - 1); });
    $('bpmUp').addEventListener('click', function () { setBpm(S.bpm + 1); });
    $('metro').addEventListener('click', function () {
      S.metro = !S.metro;
      $('metro').setAttribute('aria-pressed', String(S.metro));
      if (S.playing && !S.rec) startSrc(curPos());
      saveSoon();
    });
    $('countin').addEventListener('click', function () {
      S.countIn = !S.countIn;
      $('countin').setAttribute('aria-pressed', String(S.countIn));
      saveSoon();
    });
    $('lat').addEventListener('change', function () { S.latencySet = true; S.latency = clamp(parseInt($('lat').value, 10) || 0, 0, 500); $('lat').value = S.latency; saveSoon(); });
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
    status(message, true);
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
      status('Импорт аудио: ' + Math.min(100, Math.floor(message.size / total * 100)) + '%');
    } else {
      status('Импорт аудио: ' + (message.size / (1024 * 1024)).toFixed(1) + ' МБ');
    }
  }
  return function (message) {
    if (!message || !message.t) return;
    if (message.t === 'aud-cancel') {
      if (!transfer || message.id === transfer.id) {
        transfer = null;
        status('Выбор файла отменён.');
      }
      return;
    }
    if (message.t === 'aud-error') {
      if (!transfer || message.id === transfer.id) {
        transfer = null;
        status(message.message || 'Не удалось загрузить файл.', true);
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
      status('Подготовка аудио к импорту…');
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
        status('Файл передан не полностью.', true);
        return;
      }
      loadFile(new File(current.chunks, current.name, { type: current.mime }), message.metadata);
    }
  };
})();
    document.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-add');
        if (k === 'file') {
          $('file').value = '';
          if (window.ReactNativeWebView) post({ t: 'aud-pick' });
          else $('file').click();
          return;
        }
        openPanel(k, 0);
      });
    });
    $('file').addEventListener('change', function () {
      var file = $('file').files && $('file').files[0];
      if (file) loadFile(file);
      $('file').value = '';
    });
    $('doMaster').addEventListener('click', doMaster);
    $('listenMix').addEventListener('click', function () { listen('mix'); });
    $('listenMaster').addEventListener('click', function () { listen('master'); });
    $('masterVolSlider').addEventListener('input', function () {
      masterVolDb = parseFloat(this.value);
      $('masterVolOut').textContent = (masterVolDb > 0 ? '+' : '') + masterVolDb.toFixed(1) + ' дБ';
      if (outGain) outGain.gain.value = E.fromDb(masterVolDb);
    });
    $('expMix').addEventListener('click', function () { exportWav('mix'); });
    $('expMaster').addEventListener('click', function () { if (masterFresh()) exportWav('master'); });
    $('expProject').addEventListener('click', exportProject);
    $('importConfirm').addEventListener('click', confirmImportProject);
    $('importCancel').addEventListener('click', cancelImportProject);
    $('importProject').addEventListener('click', function () {
      if (window.ReactNativeWebView) {
        post({ t:'imp-pick' });
        status('Выбери резервную копию .mmproj в системном окне.');
      } else $('projectFile').click();
    });
    $('projectFile').addEventListener('change', function () {
      var file = $('projectFile').files && $('projectFile').files[0];
      $('projectFile').value = '';
      if (!file) return;
      if (!/\.mmproj$/i.test(file.name)) { status('Выбери файл с расширением .mmproj.', true); return; }
      file.text().then(importProjectText).catch(function () { status('Не удалось прочитать выбранный проект.', true); });
    });
    window.addEventListener('resize', function () { S.tracks.forEach(function () { /* перерисуем ниже */ }); renderTracks(); });

    // ─── Клавиатурные сокращения ─────────────────────────────────────
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement || {}).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (S.rec) stopRec();
        else if (S.playing) pausePlay();
        else startSrc(S.pos);
      } else if (e.code === 'KeyR' || e.code === 'Home') {
        e.preventDefault();
        seek(0);
      } else if (e.code === 'KeyT') {
        e.preventDefault();
        tapTempo();
      } else if (e.code === 'KeyM' && S.rec) {
        e.preventDefault();
        stopRec();
      }
    });

    // ─── Тэп-темп ─────────────────────────────────────────────────────
    function tapTempo() {
      var now = performance.now();
      tapTimes = tapTimes.filter(function (t) { return now - t < 3000; });
      tapTimes.push(now);
      if (tapTimes.length < 2) { status('Тэп ещё раз…'); return; }
      var intervals = [];
      for (var i = 1; i < tapTimes.length; i++) intervals.push(tapTimes[i] - tapTimes[i - 1]);
      var avg = intervals.reduce(function (a, b) { return a + b; }, 0) / intervals.length;
      var newBpm = Math.round(60000 / avg);
      newBpm = Math.max(40, Math.min(240, newBpm));
      $('bpm').value = newBpm;
      var ev = new Event('change'); $('bpm').dispatchEvent(ev);
      status('BPM: ' + newBpm + ' (тэп ×' + tapTimes.length + ')');
    }
    $('tapTempo').addEventListener('click', tapTempo);

  }

  window.StudioApp = {
    pause: function () {
      if (S.rec) stopRec();
      else if (S.playing) pausePlay();
      stopPreview();
    },
    state: function () { return S; },
  };
  window.__setTheme = function () { /* единая тёмная тема */ };

  // Module scripts run after HTML parsing. Two animation frames let WebView
  // paint the already-built studio shell before attaching handlers and controls.
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(init);
    });
  } else {
    window.setTimeout(init, 0);
  }
})();
