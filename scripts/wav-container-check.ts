import { downmixPcmWavToMono, inspectPcmWav } from '../src/music/wav';

function makeWav(channels: 1 | 2 = 2, sampleRate = 32_000, frameCount = 8): Uint8Array {
  const blockAlign = channels * 2;
  const dataBytes = frameCount * blockAlign;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, dataBytes, true);
  return wav;
}

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures++;
}
function rejects(name: string, wav: Uint8Array): void {
  let failed = false;
  try { inspectPcmWav(wav); } catch { failed = true; }
  check(name, failed);
}

const stereo = inspectPcmWav(makeWav(2, 32_000, 16));
check('accepts stereo PCM16 WAV', stereo.channels === 2 && stereo.frameCount === 16 &&
  stereo.dataBytes === 64 && stereo.durationSeconds === 16 / 32_000);
const mono = inspectPcmWav(makeWav(1, 44_100, 12));
check('accepts mono PCM16 WAV', mono.channels === 1 && mono.sampleRate === 44_100 &&
  mono.frameCount === 12);


const stereoSamples = makeWav(2, 32_000, 2);
const stereoSampleView = new DataView(stereoSamples.buffer);
stereoSampleView.setInt16(44, 1_000, true);
stereoSampleView.setInt16(46, 3_000, true);
stereoSampleView.setInt16(48, -1_000, true);
stereoSampleView.setInt16(50, 1_000, true);
const downmixed = downmixPcmWavToMono(stereoSamples);
const downmixInfo = inspectPcmWav(downmixed);
const downmixView = new DataView(downmixed.buffer, downmixed.byteOffset, downmixed.byteLength);
check('downmix converts stereo PCM16 to a canonical mono WAV', downmixInfo.channels === 1 &&
  downmixInfo.sampleRate === 32_000 && downmixInfo.frameCount === 2 &&
  downmixInfo.dataBytes === 4 && downmixed.byteLength === 48);
check('downmix averages left/right samples without mutating the stereo source',
  downmixView.getInt16(44, true) === 2_000 &&
  downmixView.getInt16(46, true) === 0 &&
  stereoSampleView.getInt16(44, true) === 1_000);
const monoCopy = downmixPcmWavToMono(makeWav(1, 44_100, 4));
check('downmix safely copies an already-mono WAV', monoCopy !== undefined &&
  inspectPcmWav(monoCopy).channels === 1 && monoCopy.byteLength === 52);

const badRiffSize = makeWav();
new DataView(badRiffSize.buffer).setUint32(4, badRiffSize.length - 7, true);
rejects('rejects mismatched RIFF length', badRiffSize);

const badFormat = makeWav();
new DataView(badFormat.buffer).setUint16(20, 3, true);
rejects('rejects compressed/non-PCM audio', badFormat);

const badChannels = makeWav();
new DataView(badChannels.buffer).setUint16(22, 3, true);
rejects('rejects unsupported channel counts', badChannels);

const badRate = makeWav();
new DataView(badRate.buffer).setUint32(24, 0, true);
rejects('rejects zero sample rate', badRate);

const badByteRate = makeWav();
new DataView(badByteRate.buffer).setUint32(28, 1, true);
rejects('rejects inconsistent byte rate', badByteRate);

const badBlockAlign = makeWav();
new DataView(badBlockAlign.buffer).setUint16(32, 2, true);
rejects('rejects inconsistent block alignment', badBlockAlign);

const badBits = makeWav();
new DataView(badBits.buffer).setUint16(34, 24, true);
rejects('rejects unsupported sample depth', badBits);

const partialFrame = new Uint8Array(47);
partialFrame.set(makeWav().subarray(0, 44));
const partialFrameView = new DataView(partialFrame.buffer);
partialFrameView.setUint32(4, partialFrame.length - 8, true);
partialFrameView.setUint32(40, 3, true);
rejects('rejects partial stereo frames with otherwise consistent RIFF length', partialFrame);

const truncated = makeWav().subarray(0, 50);
rejects('rejects truncated PCM payload', truncated);

if (failures) process.exitCode = 1;
else console.log('All PCM WAV container checks passed.');
