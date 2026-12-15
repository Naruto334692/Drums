(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TrimCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_RIFF_BYTES = 0xFFFFFFFF + 8;
  function normalizeSelection(start, end, duration, minimumSeconds) {
    var min = minimumSeconds === undefined ? 0.02 : minimumSeconds;
    if (!Number.isFinite(duration) || duration <= 0 ||
        !Number.isFinite(start) || !Number.isFinite(end) ||
        !Number.isFinite(min) || min <= 0) {
      throw new RangeError('Некорректные границы аудиофрагмента.');
    }
    var a = Math.max(0, Math.min(duration, start));
    var b = Math.max(0, Math.min(duration, end));
    if (b - a < min) throw new RangeError('Выдели фрагмент не короче 20 миллисекунд.');
    return { start: a, end: b, duration: b - a };
  }
  function wavByteLength(frameCount, channels) {
    if (!Number.isSafeInteger(frameCount) || frameCount <= 0 ||
        !Number.isInteger(channels) || channels < 1 || channels > 8) {
      throw new RangeError('Недопустимый размер PCM-аудио.');
    }
    var bytes = 44 + frameCount * channels * 2;
    if (!Number.isSafeInteger(bytes) || bytes > MAX_RIFF_BYTES || bytes - 8 > 0xFFFFFFFF) {
      throw new RangeError('Фрагмент слишком большой для WAV-файла.');
    }
    return bytes;
  }
  function createWavHeader(frameCount, channels, sampleRate) {
    var totalBytes = wavByteLength(frameCount, channels);
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000) {
      throw new RangeError('Не поддерживается частота дискретизации аудио.');
    }
    var blockAlign = channels * 2;
    var byteRate = sampleRate * blockAlign;
    if (byteRate > 0xFFFFFFFF) throw new RangeError('Слишком высокая частота дискретизации.');
    var bytes = new Uint8Array(44);
    var view = new DataView(bytes.buffer);
    function tag(offset, value) {
      for (var i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
    }
    tag(0, 'RIFF');
    view.setUint32(4, totalBytes - 8, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, totalBytes - 44, true);
    return bytes;
  }
  function toPcm16(sample) {
    if (!Number.isFinite(sample)) sample = 0;
    var value = Math.max(-1, Math.min(1, sample));
    return value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
  }
  function fadeGain(frame, frameCount, fadeFrames) {
    if (!fadeFrames) return 1;
    return Math.min(1, (frame + 1) / fadeFrames, (frameCount - frame) / fadeFrames);
  }
  function calculateEdgeFadeGain(frame, frameCount, fadeInFrames, fadeOutFrames) {
    var gain = 1;
    if (fadeInFrames > 0 && frame < fadeInFrames) {
      var inGain = fadeInFrames === 1 ? 0 : Math.sin((frame / (fadeInFrames - 1)) * Math.PI / 2);
      gain = Math.min(gain, inGain);
    }
    if (fadeOutFrames > 0 && frame >= frameCount - fadeOutFrames) {
      var relative = frame - (frameCount - fadeOutFrames);
      var outGain = fadeOutFrames === 1 || relative === fadeOutFrames - 1
        ? 0
        : Math.cos((relative / (fadeOutFrames - 1)) * Math.PI / 2);
      gain = Math.min(gain, outGain);
    }
    return gain;
  }
  function edgeFadeGain(frame, frameCount, fadeInFrames, fadeOutFrames) {
    if (!Number.isSafeInteger(frameCount) || frameCount <= 0 ||
        !Number.isSafeInteger(frame) || frame < 0 || frame >= frameCount ||
        !Number.isSafeInteger(fadeInFrames) || fadeInFrames < 0 ||
        !Number.isSafeInteger(fadeOutFrames) || fadeOutFrames < 0) {
      throw new RangeError('Недопустимые параметры огибающей аудио.');
    }
    var cap = Math.floor(frameCount / 2);
    return calculateEdgeFadeGain(frame, frameCount,
      Math.min(fadeInFrames, cap), Math.min(fadeOutFrames, cap));
  }
  function buildWavChunk(buffer, startFrame, frameCount, channels, fadeInFrames, fadeOutFrames, header, offset, length) {
    var totalBytes = wavByteLength(frameCount, channels);
    if (!buffer || typeof buffer.getChannelData !== 'function' ||
        !(header instanceof Uint8Array) || header.length !== 44 ||
        !Number.isSafeInteger(startFrame) || startFrame < 0 ||
        !Number.isSafeInteger(offset) || offset < 0 ||
        !Number.isSafeInteger(length) || length <= 0 ||
        offset % 2 !== 0 || length % 2 !== 0 || offset + length > totalBytes ||
        !Number.isSafeInteger(fadeInFrames) || fadeInFrames < 0 ||
        !Number.isSafeInteger(fadeOutFrames) || fadeOutFrames < 0) {
      throw new RangeError('Недопустимые параметры блока WAV.');
    }
    var out = new Uint8Array(length);
    var headerStart = Math.max(0, offset);
    var headerEnd = Math.min(44, offset + length);
    for (var h = headerStart; h < headerEnd; h++) out[h - offset] = header[h];
    var dataStart = Math.max(0, Math.ceil((offset - 44) / 2));
    var dataEnd = Math.min(frameCount * channels, Math.floor((offset + length - 44) / 2));
    if (dataEnd < dataStart) return out;
    var view = new DataView(out.buffer);
    var channelData = [];
    for (var ch = 0; ch < channels; ch++) {
      var channel = buffer.getChannelData(ch);
      if (!(channel instanceof Float32Array) || startFrame + frameCount > channel.length) {
        throw new RangeError('Данные канала аудио короче выбранного WAV-фрагмента.');
      }
      channelData.push(channel);
    }
    var maxFade = Math.floor(frameCount / 2);
    var safeFadeIn = Math.min(fadeInFrames, maxFade);
    var safeFadeOut = Math.min(fadeOutFrames, maxFade);
    for (var sampleIndex = dataStart; sampleIndex < dataEnd; sampleIndex++) {
      var frame = Math.floor(sampleIndex / channels);
      var channelIndex = sampleIndex % channels;
      var gain = calculateEdgeFadeGain(frame, frameCount, safeFadeIn, safeFadeOut);
      var pcm = toPcm16(channelData[channelIndex][startFrame + frame] * gain);
      var local = 44 + sampleIndex * 2 - offset;
      view.setInt16(local, pcm, true);
    }
    return out;
  }

  function formatTime(seconds) {
    var value = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    var minutes = Math.floor(value / 60);
    var remain = (value - minutes * 60).toFixed(2);
    if (remain.length < 5) remain = '0' + remain;
    return minutes + ':' + remain;
  }
  return {
    MAX_RIFF_BYTES: MAX_RIFF_BYTES,
    normalizeSelection: normalizeSelection,
    wavByteLength: wavByteLength,
    createWavHeader: createWavHeader,
    toPcm16: toPcm16,
    fadeGain: fadeGain,
    edgeFadeGain: edgeFadeGain,
    buildWavChunk: buildWavChunk,
    formatTime: formatTime
  };
});
