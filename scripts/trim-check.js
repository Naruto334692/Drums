'use strict';
const fs = require('node:fs');
const Core = require('../src/trim/trim-core.js');
let failures = 0;
function check(name, value) {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures++;
}
function rejects(action) {
  try { action(); return false; } catch { return true; }
}
const range = Core.normalizeSelection(-2, 4, 10);
check('Trim selection clamps a negative start to zero', range.start === 0 && range.end === 4 && range.duration === 4);
check('Trim selection clamps the end to source duration', Core.normalizeSelection(6, 20, 10).end === 10);
check('Trim selection rejects intervals shorter than 20 ms', rejects(() => Core.normalizeSelection(1, 1.01, 4)));
check('Trim selection rejects NaN and invalid duration', rejects(() => Core.normalizeSelection(Number.NaN, 2, 4)));
check('WAV byte size includes the 44-byte PCM header', Core.wavByteLength(100, 2) === 444);
check('WAV byte size rejects unsafe frame count', rejects(() => Core.wavByteLength(Number.MAX_SAFE_INTEGER, 2)));
const header = Core.createWavHeader(100, 2, 44100);
const view = new DataView(header.buffer);
check('WAV header contains RIFF/WAVE PCM stereo metadata',
  String.fromCharCode(...header.slice(0, 4)) === 'RIFF' &&
  String.fromCharCode(...header.slice(8, 12)) === 'WAVE' &&
  view.getUint16(22, true) === 2 &&
  view.getUint32(24, true) === 44100 &&
  view.getUint16(34, true) === 16 &&
  view.getUint32(40, true) === 400);
check('WAV header rejects unsupported sample rates', rejects(() => Core.createWavHeader(100, 1, 1000)));
check('PCM16 conversion handles negative and positive full scale', Core.toPcm16(-1) === -32768 && Core.toPcm16(1) === 32767);
check('PCM16 conversion replaces NaN with silence', Core.toPcm16(Number.NaN) === 0);
check('Legacy fade helper remains stable', Core.fadeGain(0, 100, 10) === 0.1 && Core.fadeGain(99, 100, 10) === 0.1 && Core.fadeGain(50, 100, 10) === 1);
check('Fade-in can be enabled independently and starts at exact silence',
  Core.edgeFadeGain(0, 100, 10, 0) === 0 &&
  Core.edgeFadeGain(9, 100, 10, 0) > 0.999 &&
  Core.edgeFadeGain(10, 100, 10, 0) === 1);
check('Fade-out can be enabled independently and ends at exact silence',
  Core.edgeFadeGain(89, 100, 0, 10) === 1 &&
  Core.edgeFadeGain(90, 100, 0, 10) > 0.999 &&
  Core.edgeFadeGain(99, 100, 0, 10) === 0);
check('Long fades are each limited to half of the selected clip',
  Core.edgeFadeGain(49, 100, 500, 500) > 0.999 &&
  Core.edgeFadeGain(50, 100, 500, 500) > 0.999 &&
  Core.edgeFadeGain(99, 100, 500, 500) === 0);
check('Fade helper rejects invalid frame and duration values',
  rejects(() => Core.edgeFadeGain(-1, 100, 10, 10)) &&
  rejects(() => Core.edgeFadeGain(0, 0, 10, 10)) &&
  rejects(() => Core.edgeFadeGain(0, 100, -1, 10)));
const monoSamples = Float32Array.from([-1, -0.5, 0, 0.5]);
const monoBuffer = { getChannelData: () => monoSamples };
const monoHeader = Core.createWavHeader(4, 1, 44100);
const monoChunk = Core.buildWavChunk(monoBuffer, 0, 4, 1, 0, 0, monoHeader, 0, 52);
const monoView = new DataView(monoChunk.buffer);
check('WAV chunk encodes mono PCM samples in little-endian order',
  monoChunk.length === 52 && monoView.getInt16(44, true) === -32768 &&
  monoView.getInt16(46, true) === -16384 && monoView.getInt16(48, true) === 0 &&
  monoView.getInt16(50, true) === 16384);
const stereoLeft = new Float32Array([1, 0.5]);
const stereoRight = new Float32Array([-1, -0.5]);
const stereoBuffer = { getChannelData: (channel) => channel === 0 ? stereoLeft : stereoRight };
const stereoChunk = Core.buildWavChunk(stereoBuffer, 0, 2, 2, 0, 0, Core.createWavHeader(2, 2, 44100), 0, 52);
const stereoView = new DataView(stereoChunk.buffer);
check('WAV chunk interleaves stereo left/right samples correctly',
  stereoView.getInt16(44, true) === 32767 && stereoView.getInt16(46, true) === -32768 &&
  stereoView.getInt16(48, true) === 16384 && stereoView.getInt16(50, true) === -16384);
const fadeSamples = new Float32Array(4).fill(1);
const faded = Core.buildWavChunk({ getChannelData: () => fadeSamples }, 0, 4, 1, 2, 2, Core.createWavHeader(4, 1, 44100), 0, 52);
const fadeView = new DataView(faded.buffer);
check('WAV chunk fades both cut edges and keeps the inner samples full',
  fadeView.getInt16(44, true) === 0 && fadeView.getInt16(46, true) === 32767 &&
  fadeView.getInt16(48, true) === 32767 && fadeView.getInt16(50, true) === 0);
const manySamples = Float32Array.from({ length: 50000 }, (_, i) => i / 50000);
const longBuffer = { getChannelData: () => manySamples };
const longHeader = Core.createWavHeader(50000, 1, 44100);
const chunkOne = Core.buildWavChunk(longBuffer, 0, 50000, 1, 0, 0, longHeader, 0, 96 * 1024);
const chunkTwo = Core.buildWavChunk(longBuffer, 0, 50000, 1, 0, 0, longHeader, 96 * 1024, 100044 - 96 * 1024);
check('WAV chunk boundaries preserve continuous samples across 96 KiB transfer blocks',
  new DataView(chunkOne.buffer).getInt16(chunkOne.length - 2, true) === Core.toPcm16(manySamples[49129]) &&
  new DataView(chunkTwo.buffer).getInt16(0, true) === Core.toPcm16(manySamples[49130]));
check('WAV chunk rejects odd byte boundaries and truncated source channels',
  rejects(() => Core.buildWavChunk(monoBuffer, 0, 4, 1, 0, 0, monoHeader, 1, 10)) &&
  rejects(() => Core.buildWavChunk({ getChannelData: () => new Float32Array(1) }, 0, 4, 1, 0, 0, monoHeader, 0, 52)));
const app = fs.readFileSync('src/trim/app.js', 'utf8');
check('Native trim export uses acknowledged sequential chunks',
  app.includes("post({ t: 'exp-start'") && app.includes("post({ t: 'exp-chunk'") && app.includes("post({ t: 'exp-end'") && app.includes('await waitAck(index)'));
check('Trim output preserves source sample rate and channel count', app.includes('Core.createWavHeader(frameCount, channels, sr)'));
check('Trim offers independent fade controls with a safe five-millisecond default',
  app.includes('fadeInMs: 5, fadeOutMs: 5') &&
  app.includes('fadeInFrames = Math.min(maxFadeFrames, Math.round(S.fadeInMs * sr / 1000))') &&
  app.includes('fadeOutFrames = Math.min(maxFadeFrames, Math.round(S.fadeOutMs * sr / 1000))'));
check('Trim preview schedules the same two fade curves as WAV export',
  app.includes('scheduleFadeCurve(gainNode.gain, startAt, fadeInSeconds, true)') &&
  app.includes('scheduleFadeCurve(gainNode.gain, startAt + selection.duration - fadeOutSeconds, fadeOutSeconds, false)'));
check('Trim UI exposes independent fade-in and fade-out sliders',
  app.includes("$('fadeInRange').addEventListener('input'") &&
  app.includes("$('fadeOutRange').addEventListener('input'") &&
  fs.readFileSync('src/trim/template.html', 'utf8').includes('id="fadeInRange"') &&
  fs.readFileSync('src/trim/template.html', 'utf8').includes('id="fadeOutRange"'));
check('Waveform draws separate editable fade-in and fade-out curves',
  app.includes('ctx.bezierCurveTo(') &&
  app.includes('rgba(125,255,107,0.12)') &&
  app.includes('rgba(252,238,10,0.11)') &&
  fs.readFileSync('src/trim/template.html', 'utf8').includes('Зелёная кривая'));
check('Fade handles can be dragged without replacing trim-boundary selection',
  app.includes('canvas.setPointerCapture') &&
  app.includes("S.dragFade = inDistance <= outDistance ? 'in' : 'out'") &&
  app.includes("addEventListener('pointermove'") &&
  app.includes("addEventListener('pointercancel'") &&
  app.includes('updateFrom(which, time);'));
check('Trim app never uploads source audio or calls a remote API', !/fetch\s*\(|XMLHttpRequest|WebSocket/.test(app));
if (failures) process.exitCode = 1;
else console.log('All trim checks passed.');
