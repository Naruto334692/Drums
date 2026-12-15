/* Локальный аудиотриммер. Весь звук остаётся на устройстве. */
(function () {
  'use strict';
  var Core = window.TrimCore;
  var $ = function (id) { return document.getElementById(id); };
  var CHUNK_BYTES = 96 * 1024;
  var MAX_INPUT_BYTES = 150 * 1024 * 1024;
  var MAX_DECODED_BYTES = 192 * 1024 * 1024;
  var MIN_TRIM_SECONDS = 0.02;
  var S = {
    ctx: null, buffer: null, name: '', duration: 0,
    start: 0, end: 0, fadeInMs: 5, fadeOutMs: 5, dragFade: null,
    source: null, gainNode: null, playing: false, raf: 0,
    playStartedAt: 0, nativeImport: null, nativeExportBusy: false,
    exportSequence: 0, ackWaiters: Object.create(null)
  };

  function post(message) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    }
  }
  function status(message, kind) {
    $('status').textContent = message || '';
    $('status').className = kind || '';
  }
  function setProgress(value) {
    $('progressWrap').hidden = value === null;
    $('progress').style.width = Math.round(Math.max(0, Math.min(1, value || 0)) * 100) + '%';
  }
  function ensureContext() {
    if (S.ctx) return S.ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('На устройстве нет поддержки Web Audio.');
    S.ctx = new AC();
    return S.ctx;
  }
  function pause() {
    if (S.source) {
      var source = S.source;
      S.source = null;
      try { source.onended = null; source.stop(); } catch (e) {}
      try { source.disconnect(); } catch (e2) {}
    }
    if (S.gainNode) {
      try { S.gainNode.disconnect(); } catch (e3) {}
      S.gainNode = null;
    }
    S.playing = false;
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    $('play').textContent = 'Прослушать фрагмент';
    drawWaveform();
  }
  function drawWaveform() {
    if (!S.buffer) return;
    var canvas = $('waveform');
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height, center = h / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#1a1808'; ctx.fillRect(0, 0, w, h);
    var x0 = Math.floor(S.start / S.duration * w);
    var x1 = Math.ceil(S.end / S.duration * w);
    ctx.fillStyle = 'rgba(252,238,10,0.12)';
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), h);
    var channels = [];
    for (var ch = 0; ch < S.buffer.numberOfChannels; ch++) channels.push(S.buffer.getChannelData(ch));
    var step = Math.max(1, Math.floor(S.buffer.length / w));
    ctx.strokeStyle = '#fcee0a'; ctx.lineWidth = 1.4; ctx.beginPath();
    for (var x = 0; x < w; x++) {
      var from = x * step, to = Math.min(S.buffer.length, from + step);
      var min = 1, max = -1;
      for (var n = from; n < to; n += Math.max(1, Math.floor(step / 20))) {
        for (var c = 0; c < channels.length; c++) {
          var v = channels[c][n];
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      if (max < min) min = max = 0;
      ctx.moveTo(x + 0.5, center - max * (h * 0.43));
      ctx.lineTo(x + 0.5, center - min * (h * 0.43));
    }
    ctx.stroke();

    // Отображаем огибающие поверх волны: зелёная — fade-in, жёлтая — fade-out.
    var selectedDuration = Math.max(0, S.end - S.start);
    var fadeInSeconds = Math.min(selectedDuration / 2, Math.max(0, S.fadeInMs / 1000));
    var fadeOutSeconds = Math.min(selectedDuration / 2, Math.max(0, S.fadeOutMs / 1000));
    var fadeInX = x0 + fadeInSeconds / S.duration * w;
    var fadeOutX = x1 - fadeOutSeconds / S.duration * w;
    var envelopeTop = h * 0.18;
    var envelopeBottom = h * 0.82;
    ctx.save();
    if (fadeInSeconds > 0) {
      ctx.fillStyle = 'rgba(125,255,107,0.12)';
      ctx.fillRect(x0, 0, Math.max(0, fadeInX - x0), h);
      ctx.strokeStyle = '#7dff6b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x0, envelopeBottom);
      ctx.bezierCurveTo(
        x0 + (fadeInX - x0) * 0.42, envelopeBottom,
        x0 + (fadeInX - x0) * 0.62, envelopeTop,
        fadeInX, envelopeTop
      );
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fadeInX, envelopeTop, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#7dff6b';
      ctx.fill();
    }
    if (fadeOutSeconds > 0) {
      ctx.fillStyle = 'rgba(252,238,10,0.11)';
      ctx.fillRect(fadeOutX, 0, Math.max(0, x1 - fadeOutX), h);
      ctx.strokeStyle = '#fcee0a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(fadeOutX, envelopeTop);
      ctx.bezierCurveTo(
        fadeOutX + (x1 - fadeOutX) * 0.38, envelopeTop,
        fadeOutX + (x1 - fadeOutX) * 0.58, envelopeBottom,
        x1, envelopeBottom
      );
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fadeOutX, envelopeBottom, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#fcee0a';
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = '#fff6a6'; ctx.lineWidth = 3; ctx.beginPath();
    ctx.moveTo(x0, 0); ctx.lineTo(x0, h); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.stroke();
    if (S.playing && S.ctx) {
      var position = Math.min(S.end, S.start + Math.max(0, S.ctx.currentTime - S.playStartedAt));
      var playX = position / S.duration * w;
      ctx.strokeStyle = '#ff655f'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(playX, 0); ctx.lineTo(playX, h); ctx.stroke();
    }
  }
  function updateFadeControls() {
    if (!S.buffer) return;
    var maxMs = Math.floor(Math.min(3000, Math.max(0, (S.end - S.start) * 500)) / 5) * 5;
    S.fadeInMs = Math.max(0, Math.min(maxMs, Math.round(S.fadeInMs / 5) * 5));
    S.fadeOutMs = Math.max(0, Math.min(maxMs, Math.round(S.fadeOutMs / 5) * 5));
    $('fadeInRange').max = String(maxMs);
    $('fadeOutRange').max = String(maxMs);
    $('fadeInRange').value = String(S.fadeInMs);
    $('fadeOutRange').value = String(S.fadeOutMs);
    $('fadeInValue').textContent = S.fadeInMs ? S.fadeInMs + ' мс' : 'выкл';
    $('fadeOutValue').textContent = S.fadeOutMs ? S.fadeOutMs + ' мс' : 'выкл';
  }
  function updateSelection() {
    if (!S.buffer) return;
    S.start = Math.max(0, Math.min(S.duration - MIN_TRIM_SECONDS, S.start));
    S.end = Math.max(S.start + MIN_TRIM_SECONDS, Math.min(S.duration, S.end));
    $('startRange').max = S.duration.toFixed(2);
    $('endRange').max = S.duration.toFixed(2);
    $('startRange').value = S.start.toFixed(2);
    $('endRange').value = S.end.toFixed(2);
    $('startNumber').max = S.duration.toFixed(2);
    $('endNumber').max = S.duration.toFixed(2);
    $('startNumber').value = S.start.toFixed(2);
    $('endNumber').value = S.end.toFixed(2);
    $('startLabel').textContent = Core.formatTime(S.start);
    $('endLabel').textContent = Core.formatTime(S.end);
    $('selectionLength').textContent = Core.formatTime(S.end - S.start);
    updateFadeControls();
    drawWaveform();
  }
  function loadDecodedBuffer(arrayBuffer, name) {
    var ctx = ensureContext();
    status('Декодирую аудио…');
    setProgress(0.18);
    return ctx.decodeAudioData(arrayBuffer.slice(0)).then(function (buffer) {
      var decodedBytes = buffer.length * buffer.numberOfChannels * 4;
      if (!Number.isSafeInteger(decodedBytes) || decodedBytes > MAX_DECODED_BYTES) {
        throw new Error('Файл слишком большой для обработки на этом устройстве. Попробуй более короткую запись.');
      }
      if (!Number.isFinite(buffer.duration) || buffer.duration < MIN_TRIM_SECONDS ||
          !Number.isInteger(buffer.sampleRate) || buffer.numberOfChannels < 1 || buffer.numberOfChannels > 8) {
        throw new Error('Аудиофайл имеет неподдерживаемые параметры.');
      }
      pause();
      S.buffer = buffer;
      S.name = String(name || 'audio').slice(0, 120);
      S.duration = buffer.duration;
      S.start = 0;
      S.end = buffer.duration;
      S.fadeInMs = 5;
      S.fadeOutMs = 5;
      $('filename').textContent = S.name;
      $('durationLabel').textContent = Core.formatTime(S.duration);
      $('editor').hidden = false;
      $('play').disabled = false;
      $('stop').disabled = false;
      $('export').disabled = false;
      updateSelection();
      setProgress(null);
      status('Файл готов. Выдели нужный фрагмент.', 'ok');
    }).catch(function (error) {
      pause();
      S.buffer = null;
      $('editor').hidden = true;
      setProgress(null);
      status(error && error.message ? error.message : 'Не удалось прочитать аудиофайл.', 'err');
      throw error;
    });
  }
  function fromBase64(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function concatChunks(chunks, total) {
    var joined = new Uint8Array(total), offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      joined.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    if (offset !== total) throw new Error('Аудиофайл передан не полностью.');
    return joined.buffer;
  }
  window.__nativeAudioReceive = function (message) {
    try {
      if (!message || typeof message.t !== 'string') return;
      if (message.t === 'aud-start') {
        if (typeof message.id !== 'string' || !message.id ||
            !Number.isSafeInteger(message.size) || message.size < 0 || message.size > MAX_INPUT_BYTES) {
          throw new Error('Недопустимый размер аудиофайла.');
        }
        S.nativeImport = { id: message.id, name: message.name || 'audio', chunks: [], next: 0, size: 0, reportedSize: message.size };
        status('Получаю аудиофайл с телефона…');
        setProgress(0);
      } else if (message.t === 'aud-chunk') {
        var job = S.nativeImport;
        if (!job || message.id !== job.id || message.i !== job.next || typeof message.b !== 'string') return;
        var bytes = fromBase64(message.b);
        if (!bytes.length || job.size + bytes.length > MAX_INPUT_BYTES ||
            (job.reportedSize > 0 && job.size + bytes.length > job.reportedSize)) {
          throw new Error('Размер переданного аудио превышает ожидаемый.');
        }
        job.chunks.push(bytes);
        job.size += bytes.length;
        job.next++;
        setProgress(job.reportedSize > 0 ? Math.min(0.16, job.size / job.reportedSize * 0.16) : 0.08);
      } else if (message.t === 'aud-progress') {
        var progressJob = S.nativeImport;
        if (progressJob && message.id === progressJob.id && Number.isSafeInteger(message.size) &&
            Number.isSafeInteger(message.total) && message.size === progressJob.size &&
            (progressJob.reportedSize === 0 || message.total === progressJob.reportedSize)) {
          setProgress(progressJob.reportedSize > 0 ? Math.min(0.16, message.size / message.total * 0.16) : 0.08);
        }
      } else if (message.t === 'aud-end') {
        var completed = S.nativeImport;
        if (!completed || message.id !== completed.id || message.i !== completed.next ||
            message.size !== completed.size || completed.size <= 0 ||
            completed.size > MAX_INPUT_BYTES ||
            (completed.reportedSize > 0 && completed.reportedSize !== completed.size)) {
          throw new Error('Нарушена целостность переданного аудиофайла.');
        }
        S.nativeImport = null;
        loadDecodedBuffer(concatChunks(completed.chunks, completed.size), completed.name).catch(function () {});
      } else if (message.t === 'aud-error') {
        S.nativeImport = null; setProgress(null);
        status(message.message || 'Не удалось импортировать аудио.', 'err');
      } else if (message.t === 'aud-cancel') {
        S.nativeImport = null; setProgress(null);
        status('Выбор файла отменён.');
      }
    } catch (error) {
      S.nativeImport = null; setProgress(null);
      status(error && error.message ? error.message : 'Ошибка импорта аудио.', 'err');
    }
  };
  function animate() {
    if (!S.playing) return;
    drawWaveform();
    var position = S.start + S.ctx.currentTime - S.playStartedAt;
    if (position >= S.end) { pause(); status('Прослушивание закончено.'); return; }
    S.raf = requestAnimationFrame(animate);
  }
  function scheduleFadeCurve(param, startAt, duration, fadeIn) {
    if (!(duration > 0)) return;
    var curve = new Float32Array(33);
    for (var i = 0; i < curve.length; i++) {
      var progress = i / (curve.length - 1);
      curve[i] = fadeIn
        ? Math.sin(progress * Math.PI / 2)
        : Math.cos(progress * Math.PI / 2);
    }
    param.setValueCurveAtTime(curve, startAt, duration);
  }
  async function playSelection() {
    if (!S.buffer) return;
    if (S.playing) { pause(); return; }
    try {
      var selection = Core.normalizeSelection(S.start, S.end, S.duration, MIN_TRIM_SECONDS);
      var ctx = ensureContext();
      if (ctx.state === 'suspended') await ctx.resume();
      var source = ctx.createBufferSource();
      var gainNode = ctx.createGain();
      var fadeInSeconds = Math.min(selection.duration / 2, Math.max(0, S.fadeInMs / 1000));
      var fadeOutSeconds = Math.min(selection.duration / 2, Math.max(0, S.fadeOutMs / 1000));
      var startAt = ctx.currentTime;
      source.buffer = S.buffer;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      gainNode.gain.setValueAtTime(fadeInSeconds > 0 ? 0 : 1, startAt);
      scheduleFadeCurve(gainNode.gain, startAt, fadeInSeconds, true);
      scheduleFadeCurve(gainNode.gain, startAt + selection.duration - fadeOutSeconds, fadeOutSeconds, false);
      source.onended = function () { if (S.source === source) pause(); };
      S.source = source;
      S.gainNode = gainNode;
      S.playStartedAt = startAt;
      S.playing = true;
      $('play').textContent = 'Пауза';
      source.start(0, selection.start, selection.duration);
      animate();
      status('Прослушивание выделенного фрагмента…');
    } catch (error) {
      pause();
      status(error && error.message ? error.message : 'Не удалось запустить прослушивание.', 'err');
    }
  }
  function updateFrom(which, value) {
    var number = Number(value);
    if (!Number.isFinite(number)) return;
    if (which === 'start') S.start = Math.max(0, Math.min(S.end - MIN_TRIM_SECONDS, number));
    else S.end = Math.max(S.start + MIN_TRIM_SECONDS, Math.min(S.duration, number));
    updateSelection();
  }
  var ackWaiters = S.ackWaiters;
  window.__ack = function (index) {
    var waiter = ackWaiters[index];
    if (!waiter) return;
    delete ackWaiters[index]; clearTimeout(waiter.timer); waiter.resolve();
  };
  window.__exportError = function (message) {
    Object.keys(ackWaiters).forEach(function (key) {
      var waiter = ackWaiters[key]; delete ackWaiters[key]; clearTimeout(waiter.timer);
      waiter.reject(new Error(message || 'Не удалось сохранить аудиофайл.'));
    });
  };
  function waitAck(index) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        delete ackWaiters[index];
        reject(new Error('Телефон не подтвердил сохранение аудиоданных.'));
      }, 30000);
      ackWaiters[index] = { resolve: resolve, reject: reject, timer: timer };
    });
  }
  function toBase64(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 0x8000)));
    }
    return btoa(binary);
  }

  function downloadWav(chunks, filename) {
    var blob = new Blob(chunks, { type: 'audio/wav' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url; anchor.download = filename;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function outputName(name) {
    var stem = String(name || 'audio').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80);
    return (stem || 'audio') + '_trimmed.wav';
  }
  async function exportSelection() {
    if (!S.buffer || S.nativeExportBusy) return;
    S.nativeExportBusy = true; pause(); $('export').disabled = true;
    var transferId = Date.now().toString(36) + '-' + (++S.exportSequence).toString(36);
    var native = !!(window.ReactNativeWebView && window.ReactNativeWebView.postMessage);
    var startedNative = false;
    var browserChunks = [];
    try {
      var selected = Core.normalizeSelection(S.start, S.end, S.duration, MIN_TRIM_SECONDS);
      var sr = S.buffer.sampleRate;
      var startFrame = Math.max(0, Math.floor(selected.start * sr));
      var endFrame = Math.min(S.buffer.length, Math.ceil(selected.end * sr));
      var frameCount = endFrame - startFrame;
      var channels = S.buffer.numberOfChannels;
      var header = Core.createWavHeader(frameCount, channels, sr);
      var totalBytes = Core.wavByteLength(frameCount, channels);
      var totalChunks = Math.ceil(totalBytes / CHUNK_BYTES);
      if (frameCount <= 0 || !Number.isSafeInteger(totalChunks) || totalChunks <= 0) throw new Error('Выделение слишком короткое.');
      if (native) {
        post({ t: 'exp-start', id: transferId, name: outputName(S.name), size: totalBytes, chunks: totalChunks, mime: 'audio/wav', kind: 'track' });
        await waitAck(-1); startedNative = true;
      }
      setProgress(0);
      for (var index = 0; index < totalChunks; index++) {
        var offset = index * CHUNK_BYTES;
        var length = Math.min(CHUNK_BYTES, totalBytes - offset);
        var maxFadeFrames = Math.floor(frameCount / 2);
        var fadeInFrames = Math.min(maxFadeFrames, Math.round(S.fadeInMs * sr / 1000));
        var fadeOutFrames = Math.min(maxFadeFrames, Math.round(S.fadeOutMs * sr / 1000));
        var chunk = Core.buildWavChunk(S.buffer, startFrame, frameCount, channels,
          fadeInFrames, fadeOutFrames, header, offset, length);
        if (native) {
          post({ t: 'exp-chunk', id: transferId, i: index, b: toBase64(chunk) });
          await waitAck(index);
        } else browserChunks.push(chunk);
        setProgress((index + 1) / totalChunks);
        if ((index & 3) === 3) await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
      if (native) {
        post({ t: 'exp-end', id: transferId });
        await waitAck(-2); startedNative = false;
      } else {
        downloadWav(browserChunks, outputName(S.name));
        browserChunks = [];
      }
      setProgress(null);
      status(native ? 'Фрагмент подготовлен. Выбери место сохранения.' : 'Готово: WAV-файл загружен.', 'ok');
    } catch (error) {
      if (startedNative) post({ t: 'exp-cancel', id: transferId });
      browserChunks = [];
      setProgress(null);
      status(error && error.message ? error.message : 'Не удалось обрезать аудио.', 'err');
    } finally {
      S.nativeExportBusy = false;
      $('export').disabled = false;
    }
  }

  $('pick').addEventListener('click', function () {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) post({ t: 'aud-pick' });
    else $('file').click();
  });
  $('file').addEventListener('change', function (event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > MAX_INPUT_BYTES) { status('Размер аудиофайла должен быть не больше 150 МБ.', 'err'); event.target.value = ''; return; }
    status('Читаю аудиофайл…'); setProgress(0.04);
    file.arrayBuffer().then(function (data) { return loadDecodedBuffer(data, file.name); })
      .catch(function (error) { status(error && error.message ? error.message : 'Не удалось открыть выбранный формат аудио.', 'err'); })
      .finally(function () { event.target.value = ''; setProgress(null); });
  });
  $('startRange').addEventListener('input', function (event) { updateFrom('start', event.target.value); });
  $('endRange').addEventListener('input', function (event) { updateFrom('end', event.target.value); });
  $('startNumber').addEventListener('change', function (event) { updateFrom('start', event.target.value); });
  $('endNumber').addEventListener('change', function (event) { updateFrom('end', event.target.value); });
  $('fadeInRange').addEventListener('input', function (event) {
    S.fadeInMs = Number(event.target.value) || 0;
    updateFadeControls();
    drawWaveform();
  });
  $('fadeOutRange').addEventListener('input', function (event) {
    S.fadeOutMs = Number(event.target.value) || 0;
    updateFadeControls();
    drawWaveform();
  });
  $('play').addEventListener('click', playSelection);
  $('stop').addEventListener('click', function () { pause(); status('Прослушивание остановлено.'); });
  $('export').addEventListener('click', exportSelection);
  $('waveform').addEventListener('pointerdown', function (event) {
    if (!S.buffer) return;
    var canvas = $('waveform');
    var rect = canvas.getBoundingClientRect();
    var pointerX = (event.clientX - rect.left) / Math.max(1, rect.width) * canvas.width;
    var width = canvas.width;
    var fadeInX = (S.start + Math.min((S.end - S.start) / 2, S.fadeInMs / 1000)) / S.duration * width;
    var fadeOutX = (S.end - Math.min((S.end - S.start) / 2, S.fadeOutMs / 1000)) / S.duration * width;
    var inDistance = S.fadeInMs > 0 ? Math.abs(pointerX - fadeInX) : Infinity;
    var outDistance = S.fadeOutMs > 0 ? Math.abs(pointerX - fadeOutX) : Infinity;
    if (Math.min(inDistance, outDistance) <= 18) {
      S.dragFade = inDistance <= outDistance ? 'in' : 'out';
      if (canvas.setPointerCapture && event.pointerId !== undefined) {
        try { canvas.setPointerCapture(event.pointerId); } catch (e) {}
      }
      event.preventDefault();
      return;
    }
    var time = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))) * S.duration;
    var which = Math.abs(time - S.start) <= Math.abs(time - S.end) ? 'start' : 'end';
    updateFrom(which, time);
  });
  $('waveform').addEventListener('pointermove', function (event) {
    if (!S.buffer || !S.dragFade) return;
    var rect = $('waveform').getBoundingClientRect();
    var time = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))) * S.duration;
    var maxMs = Math.min(3000, (S.end - S.start) * 500);
    if (S.dragFade === 'in') {
      S.fadeInMs = Math.round(Math.max(0, Math.min(maxMs, (time - S.start) * 1000)) / 5) * 5;
    } else {
      S.fadeOutMs = Math.round(Math.max(0, Math.min(maxMs, (S.end - time) * 1000)) / 5) * 5;
    }
    updateFadeControls();
    drawWaveform();
    event.preventDefault();
  });
  function finishFadeDrag() { S.dragFade = null; }
  $('waveform').addEventListener('pointerup', finishFadeDrag);
  $('waveform').addEventListener('pointercancel', finishFadeDrag);
  $('waveform').addEventListener('lostpointercapture', finishFadeDrag);
  window.addEventListener('resize', drawWaveform);
  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });
  window.TrimApp = { pause: pause };
  if (!window.ReactNativeWebView) $('file').hidden = false;
  updateSelection();
})();
