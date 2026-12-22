import { INSTRUMENTS, PIECES_PER_INST, getPiece, totalOf } from '../src/music/catalog';
import { renderPiece, SR, type Timbre } from '../src/music/audio';
import { downmixPcmWavToMono, inspectPcmWav } from '../src/music/wav';

function check(label: string, condition: boolean): void {
  console.log((condition ? 'OK   ' : 'FAIL ') + label);
  if (!condition) throw new Error(label);
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index++) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

let renderedCount = 0;

for (const instrument of INSTRUMENTS) {
  const total = totalOf(instrument.id);
  check(instrument.name + ': catalogue size is expected', total === PIECES_PER_INST);

  const sampleNumbers = [...new Set([1, Math.ceil(total / 2), total])];
  for (const [sampleIndex, number] of sampleNumbers.entries()) {
    const piece = getPiece(instrument.id, number);
    check(instrument.name + ' #' + number + ': lesson exists', !!piece);
    if (!piece) continue;

    const timbres: Timbre[] = instrument.id === 'sy' && number === 1
      ? ['piano', 'organ', 'pad']
      : ['piano'];

    for (const timbre of timbres) {
      const metronome = sampleIndex % 2 === 0;
      const rendered = renderPiece(piece.score, piece.bpm, metronome, timbre);
      const label = instrument.name + ' #' + number + ' / ' + timbre;

      check(label + ': score instrument matches route', piece.score.inst === instrument.id);
      check(label + ': loop timing is finite and positive',
        Number.isFinite(rendered.loopSec) && rendered.loopSec > 0);
      check(label + ': note onsets stay inside the loop',
        rendered.onsets.length > 0 &&
        rendered.onsets.every((onset) => Number.isFinite(onset) && onset >= 0 && onset < rendered.loopSec));

      const stereo = inspectPcmWav(rendered.wav);
      check(label + ': WAV is valid stereo PCM16 at the renderer sample rate',
        stereo.channels === 2 && stereo.bitsPerSample === 16 && stereo.sampleRate === SR);
      check(label + ': WAV has at least 12 seconds of decoded audio',
        Number.isFinite(stereo.durationSeconds) && stereo.durationSeconds >= 12);

      const view = new DataView(rendered.wav.buffer, rendered.wav.byteOffset, rendered.wav.byteLength);
      let peak = 0;
      for (let frame = 0; frame < stereo.frameCount; frame++) {
        peak = Math.max(
          peak,
          Math.abs(view.getInt16(44 + frame * 4, true)),
          Math.abs(view.getInt16(46 + frame * 4, true)),
        );
      }
      check(label + ': rendered PCM is not silent', peak > 0);

      const beforeDownmix = rendered.wav.slice();
      const monoWav = downmixPcmWavToMono(rendered.wav);
      const mono = inspectPcmWav(monoWav);
      check(label + ': stereo-to-mono fallback produces valid mono PCM16',
        mono.channels === 1 && mono.bitsPerSample === 16 && mono.sampleRate === stereo.sampleRate);
      check(label + ': mono fallback preserves the complete frame count',
        mono.frameCount === stereo.frameCount && mono.durationSeconds === stereo.durationSeconds);
      check(label + ': downmix does not mutate the cached stereo source',
        bytesEqual(rendered.wav, beforeDownmix));

      renderedCount++;
    }
  }
}

console.log('Validated ' + renderedCount + ' real generated instrument-lesson WAV variants.');
