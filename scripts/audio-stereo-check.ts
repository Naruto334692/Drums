import { renderPiece, SR } from '../src/music/audio';
import type { Score } from '../src/music/core';

const score: Score = {
  inst: 'gt', beats: 4, bars: 1, key: { sharps: 0, minor: false, label: 'До мажор' },
  evs: [{ t: 0, d: 48, n: [
    { m: 40, l: 2, a: 0, o: 2, s: 0, f: 0 },
    { m: 64, l: 4, a: 0, o: 4, s: 5, f: 0 },
  ] }],
};
const rendered = renderPiece(score, 80, true);
const view = new DataView(rendered.wav.buffer, rendered.wav.byteOffset, rendered.wav.byteLength);
const channels = view.getUint16(22, true);
const sampleRate = view.getUint32(24, true);
const blockAlign = view.getUint16(32, true);
const dataBytes = view.getUint32(40, true);
if (channels !== 2) throw new Error(`Ожидалось 2 канала, получено ${channels}`);
if (sampleRate !== SR) throw new Error(`Неверная частота: ${sampleRate}`);
if (blockAlign !== 4 || dataBytes !== rendered.wav.length - 44) throw new Error('Некорректный заголовок WAV');
const frames = dataBytes / blockAlign;
let leftEnergy = 0, rightEnergy = 0, difference = 0, peak = 0;
for (let i = 0; i < frames; i++) {
  const left = view.getInt16(44 + i * 4, true) / 32768;
  const right = view.getInt16(46 + i * 4, true) / 32768;
  leftEnergy += left * left;
  rightEnergy += right * right;
  difference += Math.abs(left - right);
  peak = Math.max(peak, Math.abs(left), Math.abs(right));
}
if (leftEnergy <= 0 || rightEnergy <= 0) throw new Error('Один из стереоканалов пуст');
if (difference / frames < 0.0001) throw new Error('Стереопозиционирование не работает');
if (peak > 0.95 || peak < 0.05) throw new Error(`Неподходящий уровень сигнала: ${peak}`);
console.log(`OK stereo education audio: 2 channels, ${sampleRate} Hz, peak ${peak.toFixed(3)}`);
