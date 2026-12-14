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
check('Trim fades ramp in and out smoothly', Core.fadeGain(0, 100, 10) === 0.1 && Core.fadeGain(99, 100, 10) === 0.1 && Core.fadeGain(50, 100, 10) === 1);
const app = fs.readFileSync('src/trim/app.js', 'utf8');
check('Native trim export uses acknowledged sequential chunks',
  app.includes("post({ t: 'exp-start'") && app.includes("post({ t: 'exp-chunk'") && app.includes("post({ t: 'exp-end'") && app.includes('await waitAck(index)'));
check('Trim output preserves source sample rate and channel count', app.includes('Core.createWavHeader(frameCount, channels, sr)'));
check('Trim applies a five-millisecond edge fade to avoid clicks', app.includes('Math.floor(sr * 0.005)'));
check('Trim app never uploads source audio or calls a remote API', !/fetch\s*\(|XMLHttpRequest|WebSocket/.test(app));
if (failures) process.exitCode = 1;
else console.log('All trim checks passed.');
