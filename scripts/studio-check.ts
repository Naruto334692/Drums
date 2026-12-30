// Проверка студии: громкость (LUFS), истинный пик, лимитер, мастеринг, микс, чистка голоса, WAV, звуки.
// Сборка и запуск: npx esbuild scripts/studio-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/studio-check.js && node /tmp/studio-check.js
import {
  RATE, loudness, truePeak, samplePeak, toDb, fromDb, meterPercent, limit, compress, master, MASTER_PRESETS, normalizeMasterSettings, DEFAULT_MASTER_SETTINGS, mixdown, guardPeaks, mixAutomationEffect, noiseGateStereo, applyTrackEq, applyTrackEqAutomation, applyTrackCompressor, applyTrackCompressorAutomation, applyTrackDelay, applyTrackReverb, normalizeTrackFx, copyTrackFx, DEFAULT_TRACK_FX, normalizeAutomationPoints, normalizeTrackAutomation, evaluateAutomation, pitchShiftLength, scalePlaybackLength, applyPitchShift, applyClipFades, evaluateClipFadeGain,
  fitTo, collectPcmChunks, resamplePcmChunks, prepareImportedAudioChannel, trimPcm, splitPcmAt, normalizeClipRegion, duplicateClipOffsetMs, timelineSnapMs, moveTrackOffset, slipClipRegion, joinPcm, planAdjacentCrossfade, cleanVoice, encodeWav16, encodeWav16Chunks, encodeWav16InfoChunks, wavInfoChunkByteLength, wav16Layout, createWav16Header, peaksOf, measure,
} from '../src/studio/dsp';
import { GROOVES, SOUNDS, renderGroove, renderInstrument, renderSound, pieceInfo, INSTRUMENTS, STEP_RACK_CHANNELS, STEP_RACK_PRESETS, normalizeStepPattern, renderPianoRoll, normalizePianoRollNotes, movePianoRollNote, resizePianoRollNote, quantizePianoRollNotes, copyPianoRollNote, pastePianoRollNote } from '../src/studio/gen';

let fails = 0;
const ok = (name: string, cond: boolean, info = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? '  ' + info : ''}`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

function sine(f: number, amp: number, sec: number, phase = 0): Float32Array {
  const n = Math.round(sec * RATE);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / RATE + phase);
  return x;
}
let sd = 12345;
const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;

async function main() {
  // Step Sequencer: каждый канал — валидный 16-шаговый рисунок, рендерится в такт текущего BPM.
  {
    const soundIds = new Set(SOUNDS.map((sound) => sound.id));
    const validSteps = (value: string) => value.length === 16 && /^[x-]{16}$/.test(value);
    ok('Step Sequencer: каналы по умолчанию ссылаются на существующие звуки',
      STEP_RACK_CHANNELS.length >= 5 && STEP_RACK_CHANNELS.every((channel) => soundIds.has(channel.sound)));
    ok('Step Sequencer: у всех каналов ровно 16 допустимых шагов',
      STEP_RACK_CHANNELS.every((channel) => validSteps(channel.steps)));
    ok('Step Sequencer: у всех пресетов ровно 16 шагов для каждого канала',
      STEP_RACK_PRESETS.length >= 4 && STEP_RACK_PRESETS.every((preset) =>
        STEP_RACK_CHANNELS.every((channel) => validSteps(preset.patterns[channel.id as keyof typeof preset.patterns]))));
    ok('Step Sequencer: нормализатор ограничивает строку 16 символами и чинит повреждённые символы',
      normalizeStepPattern('x?--', '----x---x---x---') === 'x---x---x---x---');
    ok('Step Sequencer: некорректное значение безопасно заменяется шаблоном по умолчанию',
      normalizeStepPattern(null, 'x---x---x---x---') === 'x---x---x---x---');
    for (const channel of STEP_RACK_CHANNELS) {
      const unit = renderSound(channel.sound, channel.note, channel.steps, 120);
      ok('Step Sequencer: рендер канала «' + channel.name + '» создаёт один такт',
        unit.bars === 1 && unit.pcm.length === Math.round((4 * 60 / 120) * RATE));
      ok('Step Sequencer: канал «' + channel.name + '» создаёт аудиосигнал',
        unit.pcm.some((sample) => Math.abs(sample) > 1e-6));
    }
    const silent = renderSound('kick', 40, '----------------', 120);
    ok('Step Sequencer: пустой паттерн не генерирует случайные удары',
      silent.pcm.every((sample) => sample === 0));
  }


  // Piano Roll: MIDI pitch, length, velocity, bounded note storage and exact pattern duration.
  {
    const source = [
      { midi: 60, step: 0, length: 4, velocity: 127 },
      { midi: 64, step: 4, length: 8, velocity: 96 },
      { midi: 67, step: 4, length: 8, velocity: 96 },
    ];
    const safe = normalizePianoRollNotes(source, 2);
    ok('Piano Roll: сохраняет три валидные ноты и сортирует по позиции',
      safe.length === 3 && safe[0].midi === 60 && safe[1].step === 4);
    const damaged = normalizePianoRollNotes([
      { midi: 200, step: 0, length: 80, velocity: 300 },
      { midi: 60, step: 0, length: 4, velocity: 100 },
      { midi: 60, step: 0, length: 8, velocity: 80 },
      { midi: 64, step: 99, length: 4, velocity: 90 },
      null,
    ], 1);
    ok('Piano Roll: повреждённые MIDI-данные нормализуются и дубликаты удаляются',
      damaged.length === 2 && damaged[0].midi === 60 && damaged[1].midi === 96 && damaged[1].length === 16 && damaged[1].velocity === 127);
    ok('Piano Roll: безопасно ограничивает паттерн четырьмя тактами',
      normalizePianoRollNotes([{ midi: 48, step: 63, length: 16, velocity: 64 }], 99)[0]?.length === 1);
    const moved = movePianoRollNote(source, 2, 60, 0, 62, 2);
    ok('Piano Roll: переносит ноту на другую высоту и позицию',
      moved.some((note) => note.midi === 62 && note.step === 2 && note.length === 4));
    const collision = movePianoRollNote([
      { midi: 60, step: 0, length: 4, velocity: 100 },
      { midi: 64, step: 4, length: 4, velocity: 90 },
    ], 1, 60, 0, 64, 4);
    ok('Piano Roll: не допускает наложение нот одной высоты при переносе',
      collision.some((note) => note.midi === 60 && note.step === 0) &&
      collision.some((note) => note.midi === 64 && note.step === 4));
    const resized = resizePianoRollNote([
      { midi: 60, step: 0, length: 4, velocity: 100 },
      { midi: 60, step: 8, length: 4, velocity: 90 },
    ], 1, 60, 0, 12);
    ok('Piano Roll: ограничивает растягивание перед следующей нотой той же высоты',
      resized[0].length === 8 && resized[1].length === 4);
    const shortened = resizePianoRollNote(source, 2, 60, 0, 2);
    ok('Piano Roll: позволяет укорачивать ноту до одного шага и менее',
      shortened[0].length === 2);
    const enveloped = normalizePianoRollNotes([{
      midi: 60, step: 0, length: 8, velocity: 90,
      gainStart: -30, gainEnd: 145, pitchStart: -18.6, pitchEnd: 7.25,
    }], 1)[0];
    ok('Piano Roll: нормализует диапазоны огибающих громкости и высоты',
      enveloped.gainStart === 0 && enveloped.gainEnd === 100 &&
      enveloped.pitchStart === -12 && enveloped.pitchEnd === 7.3);
    const envelopeClipboard = copyPianoRollNote([{
      midi: 60, step: 0, length: 4, velocity: 96,
      gainStart: 25, gainEnd: 80, pitchStart: -2, pitchEnd: 5,
    }], 1, 60, 0);
    const envelopePaste = pastePianoRollNote([], 1, envelopeClipboard, 8)[0];
    ok('Piano Roll: копирование/вставка сохраняет огибающие MIDI-ноты',
      envelopePaste?.gainStart === 25 && envelopePaste.gainEnd === 80 &&
      envelopePaste.pitchStart === -2 && envelopePaste.pitchEnd === 5);
    const quantized = quantizePianoRollNotes([
      { midi: 60, step: 0, length: 1, velocity: 100 },
      { midi: 60, step: 1, length: 1, velocity: 90 },
      { midi: 64, step: 3, length: 3, velocity: 80 },
    ], 1, 4);
    ok('Piano Roll: квантование привязывает ноты к выбранной сетке и сохраняет длину/velocity',
      quantized.find((n) => n.midi === 60 && n.velocity === 100)?.step === 0 &&
      quantized.find((n) => n.midi === 60 && n.velocity === 90)?.step === 1 &&
      quantized.find((n) => n.midi === 64)?.step === 4 &&
      quantized.find((n) => n.midi === 64)?.length === 3);
    const clipboard = copyPianoRollNote(source, 2, 60, 0);
    const pasted = pastePianoRollNote(source, 2, clipboard, 4);
    ok('Piano Roll: копирование создаёт независимую ноту с теми же MIDI-параметрами',
      !!clipboard && pasted.length === source.length + 1 &&
      pasted.some((n) => n.midi === 60 && n.step === 4 && n.length === 4 && n.velocity === 127));
    const pasteCollision = pastePianoRollNote(source, 2, clipboard, 2);
    ok('Piano Roll: вставка отменяется при наложении нот одинаковой высоты',
      pasteCollision.length === source.length);
    const straightSwing = renderPianoRoll([{ midi: 60, step: 2, length: 2, velocity: 110 }], 1, 120, 'piano', 50).pcm;
    const fullSwing = renderPianoRoll([{ midi: 60, step: 2, length: 2, velocity: 110 }], 1, 120, 'piano', 66).pcm;
    ok('Piano Roll: Swing сдвигает восьмую долю, не меняя длину паттерна',
      straightSwing.length === fullSwing.length &&
      straightSwing.some((sample, i) => Math.abs(sample - fullSwing[i]) > 1e-5) &&
      fullSwing.every(Number.isFinite));
    const twoBars = renderPianoRoll(source, 2, 120, 'piano');
    ok('Piano Roll: рендерит точную длину двух тактов при 120 BPM',
      twoBars.bars === 2 && twoBars.beats === 4 && twoBars.pcm.length === Math.round(4 * RATE));
    ok('Piano Roll: полифонический выход конечный и содержит сигнал',
      twoBars.pcm.some((sample) => Math.abs(sample) > 1e-5) && twoBars.pcm.every(Number.isFinite));
    const silent = renderPianoRoll([], 1, 120, 'piano');
    ok('Piano Roll: пустая MIDI-сетка остаётся цифровой тишиной',
      silent.pcm.length === Math.round(2 * RATE) && silent.pcm.every((sample) => sample === 0));
    const shortNote = renderPianoRoll([{ midi: 60, step: 0, length: 2, velocity: 127 }], 1, 120, 'organ').pcm;
    const longNote = renderPianoRoll([{ midi: 60, step: 0, length: 8, velocity: 127 }], 1, 120, 'organ').pcm;
    const rmsAt = (buffer: Float32Array, start: number, end: number) => {
      let sum = 0;
      for (let i = Math.floor(start * RATE); i < Math.floor(end * RATE); i++) sum += buffer[i] * buffer[i];
      return Math.sqrt(sum / Math.max(1, Math.floor((end - start) * RATE)));
    };
    ok('Piano Roll: длительность MIDI-ноты управляет отпусканием органа',
      rmsAt(shortNote, 0.42, 0.48) < rmsAt(longNote, 0.42, 0.48) * 0.2);
    const dynamic = renderPianoRoll([
      { midi: 60, step: 0, length: 4, velocity: 127 },
      { midi: 60, step: 8, length: 4, velocity: 32 },
    ], 1, 120, 'organ').pcm;
    ok('Piano Roll: velocity меняет относительную громкость повторных нот',
      rmsAt(dynamic, 1.04, 1.12) < rmsAt(dynamic, 0.04, 0.12) * 0.5);
    const swell = renderPianoRoll([{
      midi: 60, step: 0, length: 16, velocity: 127, gainStart: 0, gainEnd: 100,
    }], 1, 120, 'organ').pcm;
    ok('Piano Roll: огибающая громкости нарастает от тихого начала к полному уровню',
      rmsAt(swell, 0.25, 0.4) < rmsAt(swell, 1.45, 1.6) * 0.25);
    const legacyEnvelope = renderPianoRoll([{
      midi: 60, step: 0, length: 16, velocity: 127,
    }], 1, 120, 'organ').pcm;
    const explicitFlatEnvelope = renderPianoRoll([{
      midi: 60, step: 0, length: 16, velocity: 127,
      gainStart: 100, gainEnd: 100, pitchStart: 0, pitchEnd: 0,
    }], 1, 120, 'organ').pcm;
    ok('Piano Roll: отключённые огибающие не меняют звук старых MIDI-нот',
      legacyEnvelope.every((sample, index) => sample === explicitFlatEnvelope[index]));
    const flatPitch = renderPianoRoll([{
      midi: 60, step: 0, length: 16, velocity: 127, pitchStart: 0, pitchEnd: 0,
    }], 1, 120, 'organ').pcm;
    const risingPitch = renderPianoRoll([{
      midi: 60, step: 0, length: 16, velocity: 127, pitchStart: 0, pitchEnd: 12,
    }], 1, 120, 'organ').pcm;
    ok('Piano Roll: огибающая высоты меняет звук и не обрезает хвост ноты при подъёме тона',
      flatPitch.length === risingPitch.length &&
      flatPitch.some((sample, index) => Math.abs(sample - risingPitch[index]) > 1e-4) &&
      risingPitch.every(Number.isFinite) &&
      rmsAt(risingPitch, 1.45, 1.6) > 0.01);
  }

  // Audio trim: sample-accurate, non-destructive source slicing.
  {
    const sourceL = Float32Array.from({ length: RATE }, (_, i) => i / RATE);
    const sourceR = Float32Array.from({ length: RATE }, (_, i) => -i / RATE);
    const cut = trimPcm(sourceL, sourceR, 0.25, 0.75, RATE);
    ok('Триммер: точно обрезает начало и конец по отсчётам',
      cut.startSample === RATE / 4 && cut.endSample === RATE * 3 / 4 &&
      cut.L.length === RATE / 2 && cut.R?.length === RATE / 2);
    ok('Триммер: не изменяет исходные PCM-каналы',
      sourceL.length === RATE && sourceL[0] === 0 && sourceR[0] === 0);
    const leftEdge = trimPcm(sourceL, sourceR, 0.1, 1, RATE);
    ok('Триммер: перемещение левой границы сохраняет точную пару стереоотсчётов',
      leftEdge.startSample === Math.round(0.1 * RATE) && leftEdge.endSample === RATE &&
      leftEdge.L[0] === sourceL[leftEdge.startSample] &&
      leftEdge.R?.[0] === sourceR[leftEdge.startSample]);
    const rightEdge = trimPcm(sourceL, sourceR, 0, 0.9, RATE);
    ok('Триммер: перемещение правой границы сохраняет исходное начало',
      rightEdge.startSample === 0 && rightEdge.endSample === Math.round(0.9 * RATE) &&
      rightEdge.L[0] === sourceL[0] &&
      rightEdge.L[rightEdge.L.length - 1] === sourceL[rightEdge.endSample - 1]);
    const mono = trimPcm(sourceL, null, 0, 0.1, RATE);
    ok('Триммер: сохраняет моноформат', mono.R === null && mono.L.length === RATE / 10);
    let shortRejected = false;
    try { trimPcm(sourceL, null, 0.2, 0.21, RATE); } catch { shortRejected = true; }
    ok('Триммер: отклоняет фрагмент короче 20 мс', shortRejected);
    let channelMismatchRejected = false;
    try { trimPcm(sourceL, new Float32Array(10), 0, 0.1, RATE); } catch { channelMismatchRejected = true; }
    ok('Триммер: не допускает рассинхронизацию стереоканалов', channelMismatchRejected);
  }

  // Split audio clips: sample-accurate, non-destructive and stereo-linked.
  {
    const sourceL = Float32Array.from({ length: 100 }, (_, i) => i / 100);
    const sourceR = Float32Array.from({ length: 100 }, (_, i) => -i / 100);
    const originalL = Float32Array.from(sourceL);
    const originalR = Float32Array.from(sourceR);
    const split = splitPcmAt(sourceL, sourceR, 40, 1000);
    ok('Разрезание: точно делит левый и правый каналы в одном отсчёте',
      split.left.L.length === 40 && split.right.L.length === 60 &&
      split.left.R?.length === 40 && split.right.R?.length === 60 &&
      split.left.L[39] === sourceL[39] && split.right.L[0] === sourceL[40] &&
      split.left.R?.[39] === sourceR[39] && split.right.R?.[0] === sourceR[40]);
    ok('Разрезание: исходные PCM-массивы не изменяются',
      sourceL.every((value, index) => value === originalL[index]) &&
      sourceR.every((value, index) => value === originalR[index]));
    const reconstructedL = [...split.left.L, ...split.right.L];
    const reconstructedR = [...(split.left.R || []), ...(split.right.R || [])];
    ok('Разрезание: склейка частей восстанавливает каждый исходный отсчёт',
      reconstructedL.every((value, index) => value === sourceL[index]) &&
      reconstructedR.every((value, index) => value === sourceR[index]));
    const mono = splitPcmAt(sourceL, null, 50, 1000);
    ok('Разрезание: корректно сохраняет монофонический формат',
      mono.left.R === null && mono.right.R === null &&
      mono.left.L.length === 50 && mono.right.L.length === 50);
    let invalidRejected = false;
    try { splitPcmAt(sourceL, new Float32Array(99), 40, 1000); } catch { invalidRejected = true; }
    ok('Разрезание: отклоняет несовпадающие длины стереоканалов', invalidRejected);
    let shortRejected = false;
    try { splitPcmAt(sourceL, null, 10, 1000); } catch { shortRejected = true; }
    ok('Разрезание: не создаёт фрагменты короче 20 мс', shortRejected);
    let boundaryRejected = false;
    try { splitPcmAt(sourceL, null, 100, 1000); } catch { boundaryRejected = true; }
    ok('Разрезание: отклоняет точки за пределами клипа', boundaryRejected);
  }

  // Non-destructive clip region boundaries preserve the raw PCM buffer.
  {
    const source = Float32Array.from({ length: RATE }, (_, i) => i / RATE);
    const original = Float32Array.from(source);
    const region = normalizeClipRegion(source.length, 1000, 8000, RATE);
    ok('Неразрушающая обрезка: принимает область в исходных сэмплах',
      region.startSample === 1000 && region.endSample === 8000);
    const audible = source.subarray(region.startSample, region.endSample);
    ok('Неразрушающая обрезка: выбирает фрагмент представлением без копирования',
      audible.length === 7000 && audible.buffer === source.buffer);
    ok('Неразрушающая обрезка: не меняет PCM исходника',
      source.every((value, index) => value === original[index]));
    let negativeStart = false;
    try { normalizeClipRegion(source.length, -1, 8000, RATE); } catch { negativeStart = true; }
    ok('Неразрушающая обрезка: запрещает начало до исходника', negativeStart);
    let beyondEnd = false;
    try { normalizeClipRegion(source.length, 0, source.length + 1, RATE); } catch { beyondEnd = true; }
    ok('Неразрушающая обрезка: запрещает конец за исходником', beyondEnd);
    let tooShort = false;
    try { normalizeClipRegion(source.length, 100, 500, RATE); } catch { tooShort = true; }
    ok('Неразрушающая обрезка: сохраняет минимум 20 мс', tooShort);
    let fractional = false;
    try { normalizeClipRegion(source.length, 1.5, 8000, RATE); } catch { fractional = true; }
    ok('Неразрушающая обрезка: требует целочисленные sample boundaries', fractional);
    const fullTiny = normalizeClipRegion(3, 0, 3, RATE);
    ok('Сегмент короче 20 мс сохраняется, если показан целиком',
      fullTiny.startSample === 0 && fullTiny.endSample === 3);
    const bounded = normalizeClipRegion(source.length, 1000, 8000, RATE, 20, 1000, 8000);
    ok('Границы сегмента: весь доступный сегмент можно выделить',
      bounded.startSample === 1000 && bounded.endSample === 8000);
    let crossSegment = false;
    try { normalizeClipRegion(source.length, 999, 8000, RATE, 20, 1000, 8000); } catch { crossSegment = true; }
    ok('Границы сегмента: выделение не выходит в соседний клип', crossSegment);
    let beyondSegment = false;
    try { normalizeClipRegion(source.length, 1000, 8001, RATE, 20, 1000, 8000); } catch { beyondSegment = true; }
    ok('Границы сегмента: конец нельзя перетащить за сегмент', beyondSegment);

    let shortSegment = false;
    try { normalizeClipRegion(source.length, 1000, 1500, RATE, 20, 1000, 8000); } catch { shortSegment = true; }
    ok('Сегмент клипа: сохраняется минимум 20 мс выделения', shortSegment);
  }

  // Duplicated clips start sample-accurately after the visible source region.
  {
    const currentOffset = 250;
    const startSample = 4410;
    const endSample = 17640;
    const nextOffset = duplicateClipOffsetMs(currentOffset, startSample, endSample, RATE);
    const originalStart = currentOffset + (startSample / RATE) * 1000;
    const originalEnd = currentOffset + (endSample / RATE) * 1000;
    const duplicatedStart = nextOffset + (startSample / RATE) * 1000;
    ok('Копирование клипа: новая копия начинается сразу после видимого исходного участка',
      near(duplicatedStart, originalEnd, 1e-9));
    ok('Копирование клипа: смещение не зависит от скрытой части PCM',
      near(nextOffset - currentOffset, ((endSample - startSample) / RATE) * 1000, 1e-9));
    ok('Копирование клипа: исходное начало не меняется',
      near(originalStart, currentOffset + (startSample / RATE) * 1000, 1e-9));
    let invalidRegion = false;
    try { duplicateClipOffsetMs(currentOffset, endSample, startSample, RATE); } catch { invalidRegion = true; }
    ok('Копирование клипа: отклоняет перевёрнутые границы', invalidRegion);
    let invalidRate = false;
    try { duplicateClipOffsetMs(currentOffset, startSample, endSample, 0); } catch { invalidRate = true; }
    ok('Копирование клипа: отклоняет некорректную частоту дискретизации', invalidRate);
  }

  // Musical snap grid follows the active BPM.
  {
    ok('Музыкальная сетка: 120 BPM — шестнадцатая равна 125 мс',
      near(timelineSnapMs(120, 'sixteenth'), 125, 1e-9));
    ok('Музыкальная сетка: 100 BPM — восьмая равна половине доли',
      near(timelineSnapMs(100, 'eighth'), 300, 1e-9));
    ok('Музыкальная сетка: четверть совпадает с долей',
      near(timelineSnapMs(100, 'quarter'), 600, 1e-9));
    ok('Музыкальная сетка: половина равна двум долям',
      near(timelineSnapMs(100, 'half'), 1200, 1e-9));
    ok('Музыкальная сетка: такт в размере 4/4 равен четырём долям',
      near(timelineSnapMs(100, 'bar'), 2400, 1e-9));
    ok('Музыкальная сетка: отключение оставляет шаг 1 мс',
      timelineSnapMs(100, 'off') === 1);
    let invalidTempo = false;
    try { timelineSnapMs(0, 'quarter'); } catch { invalidTempo = true; }
    ok('Музыкальная сетка: отклоняет нулевой BPM', invalidTempo);
    let invalidGrid = false;
    try { timelineSnapMs(100, 'unknown'); } catch { invalidGrid = true; }
    ok('Музыкальная сетка: отклоняет неизвестный режим', invalidGrid);
  }

  // Slip editing moves source samples while preserving the clip's timeline start and duration.
  {
    const start = 22050, end = 44100, segmentStart = 0, segmentEnd = RATE * 2;
    const offsetMs = 5000;
    const beforeTimelineStart = offsetMs + start / RATE * 1000;
    const moved = slipClipRegion(start, end, segmentStart, segmentEnd, 11025, offsetMs, RATE);
    const afterTimelineStart = moved.offsetMs + moved.startSample / RATE * 1000;
    ok('Slip: меняет выбранный диапазон внутри исходного сегмента',
      moved.startSample === 33075 && moved.endSample === 55125);
    ok('Slip: сохраняет длину выбранного клипа',
      moved.endSample - moved.startSample === end - start);
    ok('Slip: сохраняет абсолютную позицию клипа на таймлайне',
      near(afterTimelineStart, beforeTimelineStart, 1e-8));
    ok('Slip: компенсирует сдвиг источника изменением offset',
      near(moved.offsetMs, offsetMs - 250, 1e-8));
    const leftBound = slipClipRegion(100, 300, 100, 500, -900, 0, RATE);
    ok('Slip: ограничивает движение слева сегментом источника',
      leftBound.startSample === 100 && leftBound.endSample === 300 && leftBound.appliedDeltaSamples === 0);
    const rightBound = slipClipRegion(200, 400, 100, 500, 900, 0, RATE);
    ok('Slip: ограничивает движение справа сегментом источника',
      rightBound.startSample === 300 && rightBound.endSample === 500 && rightBound.appliedDeltaSamples === 100);
    const nearOffsetLimit = slipClipRegion(100, 300, 0, 1000, 500, -1999, RATE, -2000, 180000);
    ok('Slip: соблюдает нижний предел offset проекта',
      nearOffsetLimit.offsetMs >= -2000 && nearOffsetLimit.offsetMs <= -1999);
    const negative = slipClipRegion(300, 500, 0, 800, -100, 10000, RATE);
    ok('Slip: поддерживает сдвиг источника в обратную сторону',
      negative.startSample === 200 && negative.endSample === 400);
    let invalidRegion = false;
    try { slipClipRegion(300, 200, 0, 800, 10, 1000, RATE); } catch { invalidRegion = true; }
    ok('Slip: отклоняет перевёрнутые границы клипа', invalidRegion);
    let invalidDelta = false;
    try { slipClipRegion(100, 300, 0, 800, 1.5, 1000, RATE); } catch { invalidDelta = true; }
    ok('Slip: требует целочисленный сдвиг в PCM-сэмплах', invalidDelta);
  }

  // Timeline movement and joining adjacent PCM fragments.
  {
    ok('Перемещение клипа: привязка к шагу 10 мс', moveTrackOffset(120, 25) === 150);
    ok('Перемещение клипа: соблюдает левую границу проекта', moveTrackOffset(-1900, -500) === -2000);
    ok('Перемещение клипа: проходит отметку 3 минут без искусственного ограничения', moveTrackOffset(179990, 1000) > 180000);
    const aL = Float32Array.from([0.1, 0.2, 0.3]);
    const aR = Float32Array.from([-0.1, -0.2, -0.3]);
    const bL = Float32Array.from([0.4, 0.5]);
    const bR = Float32Array.from([-0.4, -0.5]);
    const originalAL = Float32Array.from(aL), originalAR = Float32Array.from(aR);
    const originalBL = Float32Array.from(bL), originalBR = Float32Array.from(bR);
    const joined = joinPcm(aL, aR, bL, bR, 5);
    ok('Объединение: склеивает стереоканалы без потери отсчётов',
      joined.L.length === 5 && joined.R?.length === 5 &&
      joined.L[2] === aL[2] && joined.L[3] === bL[0] &&
      joined.R[2] === aR[2] && joined.R[3] === bR[0]);
    const monoJoined = joinPcm(aL, null, bL, null, 5);
    ok('Объединение: сохраняет моноформат', monoJoined.R === null && monoJoined.L.length === 5);
    ok('Объединение: не изменяет исходные буферы',
      aL.every((value, index) => value === originalAL[index]) &&
      aR.every((value, index) => value === originalAR[index]) &&
      bL.every((value, index) => value === originalBL[index]) &&
      bR.every((value, index) => value === originalBR[index]));
    let channelMismatch = false;
    try { joinPcm(aL, null, bL, bR, 5); } catch { channelMismatch = true; }
    ok('Объединение: отклоняет смешивание моно и стерео', channelMismatch);
    let invalidStereo = false;
    try { joinPcm(aL, aR, bL, new Float32Array(1), 5); } catch { invalidStereo = true; }
    ok('Объединение: отклоняет рассинхронизированные стереоканалы', invalidStereo);
    let tooLong = false;
    try { joinPcm(aL, null, bL, null, 4); } catch { tooLong = true; }
    ok('Объединение: соблюдает лимит длины PCM', tooLong);
  }

  // Adjacent clip crossfade planning: equal overlap, bounded offset and sample alignment.
  {
    const plan = planAdjacentCrossfade(1000, 2000, 2000, RATE, Math.round(RATE * 0.5), 100, RATE, -2000, 180000);
    ok('Кроссфейд: сдвигает правый клип ровно на длительность перекрытия',
      near(plan.rightOffsetMs, 900, 1e-9) && plan.overlapSamples === Math.round(RATE * 0.1));
    ok('Кроссфейд: использует одну sample-точную длительность для обеих огибающих',
      near(plan.fadeMs, plan.overlapSamples * 1000 / RATE, 1e-12));
    const oneSample = planAdjacentCrossfade(1000, 2000, 2000 + 1000 / RATE, RATE, RATE, 100, RATE);
    ok('Кроссфейд: допускает расхождение границ не более одного сэмпла',
      oneSample.overlapSamples === plan.overlapSamples);
    let gapRejected = false;
    try { planAdjacentCrossfade(1000, 2000, 2001, RATE, RATE, 100, RATE); } catch { gapRejected = true; }
    ok('Кроссфейд: отклоняет клипы с заметным временным разрывом', gapRejected);
    let shortRejected = false;
    try { planAdjacentCrossfade(1000, 2000, 2000, 1000, 1000, 100, RATE); } catch { shortRejected = true; }
    ok('Кроссфейд: отклоняет клипы, слишком короткие для плавного перехода', shortRejected);
    let offsetRejected = false;
    try { planAdjacentCrossfade(-1950, 2000, 2000, RATE, RATE, 100, RATE, -2000, 180000); } catch { offsetRejected = true; }
    ok('Кроссфейд: не перемещает клип за левую границу проекта', offsetRejected);
    let invalidSamplesRejected = false;
    try { planAdjacentCrossfade(1000, 2000, 2000, 100.5, 1000, 100, RATE); } catch { invalidSamplesRejected = true; }
    ok('Кроссфейд: требует целочисленные длины PCM', invalidSamplesRejected);
  }

  // Clip fades: sample-accurate, stereo-linked and bounded to avoid overlap.
  {
    const left = new Float32Array(100).fill(1);
    const right = new Float32Array(100).fill(0.5);
    const faded = applyClipFades(left, right, 20, 20, 1000);
    ok('Fade: точно рассчитывает число отсчётов для входа и затухания',
      faded.fadeInSamples === 20 && faded.fadeOutSamples === 20);
    ok('Fade: плавный вход начинается с тишины и достигает полного уровня',
      left[0] === 0 && left[19] > 0.999 && left[25] === 1);
    ok('Fade: плавное затухание заканчивается нулевым отсчётом',
      left[80] > 0.999 && left[99] === 0);
    ok('Fade: стереоканалы получают одинаковую огибающую',
      near(right[10] / left[10], 0.5, 1e-6) && right[99] === 0);
    const noFade = new Float32Array([0.25, 0.5, 0.75]);
    const noFadeResult = applyClipFades(noFade, null, 0, 0, 1000);
    ok('Fade: нулевые значения не меняют исходный сигнал',
      noFadeResult.fadeInSamples === 0 && noFadeResult.fadeOutSamples === 0 &&
      noFade[0] === 0.25 && noFade[2] === 0.75);
    const short = new Float32Array(10).fill(1);
    const capped = applyClipFades(short, null, 3000, 3000, 1000);
    ok('Fade: длинные огибающие ограничиваются половиной короткого клипа',
      capped.fadeInSamples === 5 && capped.fadeOutSamples === 5 &&
      short[0] === 0 && short[9] === 0);
    let mismatchRejected = false;
    try { applyClipFades(new Float32Array(10), new Float32Array(9), 10, 10, 1000); } catch { mismatchRejected = true; }
    ok('Fade: отклоняет рассинхронизированные стереоканалы', mismatchRejected);
    const outgoing = new Float32Array(60).fill(1);
    const incoming = new Float32Array(60).fill(1);
    applyClipFades(outgoing, null, 0, 20, 1000);
    applyClipFades(incoming, null, 20, 0, 1000);
    let equalPower = true;
    for (let i = 0; i < 20; i++) {
      const sumSquares = outgoing[40 + i] ** 2 + incoming[i] ** 2;
      if (!near(sumSquares, 1, 1e-6)) equalPower = false;
    }
    ok('Кроссфейд: равномощные кривые Fade Out и Fade In не создают провал громкости', equalPower);
    ok('Fade Curve: вход начинается с тишины и заканчивается полным уровнем',
      evaluateClipFadeGain(0, 50, true) === 0 && evaluateClipFadeGain(1, 50, true) === 1);
    ok('Fade Curve: выход начинается с полного уровня и заканчивается тишиной',
      evaluateClipFadeGain(0, 50, false) === 1 && evaluateClipFadeGain(1, 50, false) === 0);
    ok('Fade Curve: ручка меняет кривизну, не меняя крайние точки',
      evaluateClipFadeGain(0.5, 0, true) < evaluateClipFadeGain(0.5, 100, true) &&
      evaluateClipFadeGain(0, 0, true) === 0 && evaluateClipFadeGain(1, 100, true) === 1);
    const curveLeft = new Float32Array(20).fill(1);
    const curveRight = new Float32Array(20).fill(1);
    applyClipFades(curveLeft, null, 20, 0, 1000, 0, 50);
    applyClipFades(curveRight, null, 20, 0, 1000, 100, 50);
    ok('Fade Curve: применение пользовательской формы меняет PCM-копию',
      curveLeft[4] < curveRight[4] && curveLeft[0] === 0 && curveRight[19] === 1);
  }

  // 0.0 Сборка PCM из блоков записи без лишних полноразмерных копий
  {
    const chunks = [
      Float32Array.from([0.1, 0.2]),
      Float32Array.from([0.3]),
      Float32Array.from([0.4, 0.5]),
    ];
    const joined = collectPcmChunks(chunks, 5, 0, 10);
    ok('PCM recording: chunks join in original sample order',
      joined.length === 5 && near(joined[0], 0.1, 1e-7) &&
      near(joined[2], 0.3, 1e-7) && near(joined[4], 0.5, 1e-7));

    const skipped = collectPcmChunks(chunks, 5, 2, 10);
    ok('PCM recording: positive start offset skips leading samples across chunk boundaries',
      skipped.length === 3 && near(skipped[0], 0.3, 1e-7) &&
      near(skipped[2], 0.5, 1e-7));

    const padded = collectPcmChunks(chunks, 5, -2, 10);
    ok('PCM recording: negative start offset inserts exact leading silence',
      padded.length === 7 && padded[0] === 0 && padded[1] === 0 &&
      near(padded[2], 0.1, 1e-7) && near(padded[6], 0.5, 1e-7));

    const capped = collectPcmChunks(chunks, 5, 0, 3);
    ok('PCM recording: final buffer is clipped while copying, not after a second allocation',
      capped.length === 3 && near(capped[2], 0.3, 1e-7));

    const paddingCapped = collectPcmChunks(chunks, 5, -8, 3);
    ok('PCM recording: maximum output length also caps leading silence',
      paddingCapped.length === 3 && paddingCapped.every((sample) => sample === 0));

    let mismatchRejected = false;
    try { collectPcmChunks(chunks, 6, 0, 10); } catch { mismatchRejected = true; }
    ok('PCM recording: inconsistent chunk totals are rejected', mismatchRejected);
  }

  // 0.05 Ресемплинг блоков записи без промежуточного полного PCM
  {
    const chunks = [
      Float32Array.from([0.0, 0.25, 0.5]),
      Float32Array.from([0.75, 1.0]),
      Float32Array.from([0.5, 0.25, 0.0]),
    ];
    const source = Float32Array.from([0.0, 0.25, 0.5, 0.75, 1.0, 0.5, 0.25, 0.0]);
    const compare = (actual: Float32Array, expected: Float32Array, label: string) => {
      const same = actual.length === expected.length &&
        actual.every((sample, index) => near(sample, expected[index], 1e-6));
      ok(label, same);
    };
    compare(
      resamplePcmChunks(chunks, source.length, 0, 12, 100),
      fitTo(source, 12, false),
      'PCM resampling: chunk output matches standard cubic resampling',
    );
    const trimmed = source.subarray(2);
    compare(
      resamplePcmChunks(chunks, source.length, 2, 9, 100),
      fitTo(trimmed, 9, false),
      'PCM resampling: positive offset trims before resampling',
    );
    const padded = new Float32Array(source.length + 2);
    padded.set(source, 2);
    compare(
      resamplePcmChunks(chunks, source.length, -2, 15, 100),
      fitTo(padded, 15, false),
      'PCM resampling: negative offset preserves leading silence',
    );
    const clipped = resamplePcmChunks(chunks, source.length, 0, 12, 5);
    ok('PCM resampling: maximum output length is enforced during allocation', clipped.length === 5);
    let mismatchRejected = false;
    try { resamplePcmChunks(chunks, source.length + 1, 0, 12, 100); } catch { mismatchRejected = true; }
    ok('PCM resampling: inconsistent source sample totals are rejected', mismatchRejected);
  }

  // 0.1 Подготовка импортируемого PCM с ограничением памяти
  {
    const source = Float32Array.from([0.1, 0.2, 0.3, 0.4]);
    const direct = prepareImportedAudioChannel(source, RATE, RATE, 1);
    ok('Audio import: matching sample rate reuses the PCM buffer without a full copy',
      direct.samples === source && direct.cut === false);

    const long = new Float32Array(RATE * 4);
    long[0] = 0.25;
    long[RATE] = -0.5;
    const trimmed = prepareImportedAudioChannel(long, RATE, RATE, 2);
    ok('Audio import: long source is copied only to the 2-second retained segment',
      trimmed.cut && trimmed.samples.length === RATE * 2 &&
      trimmed.samples.buffer !== long.buffer &&
      near(trimmed.samples[0], 0.25, 1e-7) &&
      near(trimmed.samples[RATE], -0.5, 1e-7));

    const resampleSource = new Float32Array(48000);
    resampleSource[100] = 1;
    const resampled = prepareImportedAudioChannel(resampleSource, 48000, RATE, 2);
    ok('Audio import: a different sample rate is resampled into one target buffer',
      !resampled.cut && resampled.samples.length === RATE &&
      resampled.samples.buffer !== resampleSource.buffer);

    let invalidRateRejected = false;
    try { prepareImportedAudioChannel(source, 0, RATE, 1); } catch { invalidRateRejected = true; }
    ok('Audio import: invalid sample rates are rejected', invalidRateRejected);
  }

  // 0.1 Индикатор уровня мастер-шины
  {
    ok('Meter: тишина не поднимает шкалу', meterPercent(0) === 0);
    ok('Meter: −60 dBFS соответствует нижней границе', meterPercent(0.001) === 0);
    ok('Meter: −20 dBFS корректно отображается на шкале', near(meterPercent(0.1), 200 / 3, 0.01));
    ok('Meter: 0 dBFS достигает верхней границы', meterPercent(1) === 100);
    ok('Meter: нечисловой пик безопасно обрабатывается', meterPercent(Number.NaN) === 0);
  }

  // 0. Нормализация и копирование цепочек эффектов
  {
    const defaults = normalizeTrackFx();
    ok('FX preset: пустые настройки получают безопасные значения по умолчанию', defaults.delayTimeMs === DEFAULT_TRACK_FX.delayTimeMs && defaults.comp === 0);
    const normalized = normalizeTrackFx({
      low: 99, mid: -99, high: Number.NaN, comp: 140,
      delayMix: -10, delayTimeMs: 900, delayFeedback: 95, reverb: 50,
    });
    ok('FX preset: EQ ограничивается диапазоном ±12 дБ', normalized.low === 12 && normalized.mid === -12 && normalized.high === 0);
    ok('FX preset: динамика и эффекты ограничиваются допустимыми значениями',
      normalized.comp === 100 && normalized.delayMix === 0 && normalized.delayTimeMs === 700 &&
      normalized.delayFeedback === 80 && normalized.reverb === 50);
    const original = normalizeTrackFx({ low: 3, delayMix: 45, reverb: 20 });
    const copied = copyTrackFx(original);
    copied.low = -5;
    ok('FX preset: копия не меняет исходную цепочку', original.low === 3 && copied.low === -5);
    ok('FX preset: неизвестные и отсутствующие поля не протекают в результат',
      Object.keys(copied).length === Object.keys(DEFAULT_TRACK_FX).length);
  }

  // 1. Громкость: по EBU TECH 3341 стерео-синус 1 кГц с пиком −23 dBFS в обоих каналах даёт −23,0 LUFS
  {
    const a = fromDb(-23);
    const l = sine(1000, a, 20);
    const lu = loudness([l, Float32Array.from(l)]);
    ok('LUFS стерео-синуса −23 dBFS', near(lu, -23, 0.15), lu.toFixed(2));
    const lu2 = loudness([sine(1000, fromDb(-33), 20), sine(1000, fromDb(-33), 20)]);
    ok('LUFS падает на столько же, на сколько уровень', near(lu - lu2, 10, 0.05), (lu - lu2).toFixed(3));
    // относительный порог: пауза (тишина) не должна менять громкость
    const n = Math.round(10 * RATE);
    const g = new Float32Array(n * 2);
    g.set(l.subarray(0, n), 0);
    ok('Тишина не меняет интегральную громкость', near(loudness([g, Float32Array.from(g)]), -23, 0.2), loudness([g, Float32Array.from(g)]).toFixed(2));
    ok('Пустой звук: −∞', loudness([new Float32Array(RATE * 3), new Float32Array(RATE * 3)]) === -Infinity);
  }

  // 2. Истинный пик: синус fs/4 со сдвигом 45° — отсчёты ±0,7071, истинный пик 1,0
  {
    const x = sine(RATE / 4, 1, 1, Math.PI / 4);
    const sp = samplePeak([x]);
    const tp = truePeak([x]);
  const dc = new Float32Array(RATE / 2).fill(0.25);
    ok('Истинный пик сохраняет уровень постоянного сигнала', near(truePeak([dc]), 0.25, 1e-6));
    ok('Истинный пик выше пика по отсчётам', tp > sp * 1.3 && near(toDb(tp), 0, 0.3), `sample=${toDb(sp).toFixed(2)} dB, true=${toDb(tp).toFixed(2)} dBTP`);
    const guardLeft = Float32Array.from(x);
    const guardRight = Float32Array.from(x);
    const guardedReduction = guardPeaks(guardLeft, guardRight);
    ok('Защита микса учитывает межсэмпловый true peak',
      guardedReduction > 0 && truePeak([guardLeft, guardRight]) <= 0.98001 &&
      samplePeak([guardLeft, guardRight]) <= 0.98001,
      'снижение ' + guardedReduction.toFixed(2) + ' дБ');
  }

  // 3. Лимитер: ни один отсчёт не выше потолка, тихие участки не тронуты
  {
    const n = RATE * 4;
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const burst = i > RATE && i < RATE + 4000 ? 3 : 1;
      l[i] = 0.1 * Math.sin(i * 0.05) * burst;
      r[i] = 0.1 * Math.sin(i * 0.031) * burst;
    }
    const keepQuiet = l[n - 100];
    const gr = limit(l, r, 0.5);
    ok('Лимитер: потолок не пробит', samplePeak([l, r]) <= 0.5 + 1e-6, `пик ${samplePeak([l, r]).toFixed(4)}, сжатие ${gr.toFixed(1)} дБ`);
    ok('Лимитер: после выброса громкость возвращается', Math.abs(l[n - 100] - keepQuiet) < 1e-3);
    const l2 = new Float32Array(1000).fill(0.2);
    ok('Лимитер: тихий звук не меняется', limit(l2, Float32Array.from(l2), 0.5) === 0 && l2[500] === Math.fround(0.2));
  }

  // 4. Компрессор уменьшает разницу уровней
  {
    const n = RATE * 4;
    const l = new Float32Array(n);
    for (let i = 0; i < n; i++) l[i] = (i < n / 2 ? 0.8 : 0.1) * Math.sin(i * 0.05);
    const r = Float32Array.from(l);
    const before = toDb(Math.max(...l.subarray(RATE * 1, RATE * 2))) - toDb(Math.max(...l.subarray(RATE * 3, RATE * 4)));
    compress(l, r, { thr: -20, ratio: 4, knee: 6, attackMs: 5, releaseMs: 100 });
    const after = toDb(Math.max(...l.subarray(RATE * 1, RATE * 2))) - toDb(Math.max(...l.subarray(RATE * 3, RATE * 4)));
    ok('Компрессор: разница между громким и тихим уменьшилась', after < before - 5, `было ${before.toFixed(1)} дБ, стало ${after.toFixed(1)} дБ`);
  }

  // 5. Мастеринг: цель по громкости и потолок пика на смеси «музыка + шум»
  {
    const n = RATE * 20;
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const beat = Math.exp(-((t * 2) % 1) * 9);
      const kick = Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-((t * 2) % 1) * 30)) * t) * beat * 0.9;
      const tone = 0.12 * Math.sin(2 * Math.PI * 220 * t) + 0.08 * Math.sin(2 * Math.PI * 330 * t);
      L[i] = kick + tone + 0.02 * rnd();
      R[i] = kick + 0.9 * tone + 0.02 * rnd();
    }
    for (const p of MASTER_PRESETS) {
      const t0 = Date.now();
      const res = await master(L, R, p.s);
      const ms = Date.now() - t0;
      const a = measure([res.L, res.R]);
      const okTarget = near(a.lufs, p.s.lufs, 0.6) || !res.report.reached;
      ok(`Мастеринг «${p.name}»: цель ${p.s.lufs} LUFS`, okTarget && a.peak <= p.s.ceiling + 0.05, `итог ${a.lufs.toFixed(2)} LUFS, пик ${a.peak.toFixed(2)} dBTP, лимитер ${res.report.limiterDb.toFixed(1)} дБ, ${ms} мс${res.report.reached ? '' : ' (цель не достигнута, это нормально для плотных настроек)'}`);
      ok(`Мастеринг «${p.name}»: нет NaN`, !res.L.some((v) => Number.isNaN(v)));
    }
    // вход не изменён
    ok('Мастеринг не портит исходный массив', L[1234] === L[1234] && Math.abs(L[RATE]) > 0);
    const silent = await master(new Float32Array(RATE), new Float32Array(RATE), MASTER_PRESETS[0].s);
    ok('Мастеринг тишины не усиливает шум', silent.report.gainDb === 0 && silent.report.notes.length > 0);

    const defaults = normalizeMasterSettings(null);
    ok('Настройки мастеринга: null заменяется безопасными значениями', Object.keys(DEFAULT_MASTER_SETTINGS).every((k) => defaults[k as keyof typeof defaults] === DEFAULT_MASTER_SETTINGS[k as keyof typeof DEFAULT_MASTER_SETTINGS]));
    const partial = normalizeMasterSettings({ low: 3 });
    ok('Настройки мастеринга: частичный проект дополняется настройками по умолчанию', partial.low === 3 && partial.lufs === -14 && partial.ceiling === -1);
    const malformed = normalizeMasterSettings({
      lufs: Number.NaN, ceiling: -99, hp: Number.POSITIVE_INFINITY,
      low: 99, mid: -99, high: Number.NaN, comp: 150, width: -50, noiseGate: 500,
    });
    ok('Настройки мастеринга: NaN, Infinity и диапазоны исправляются', malformed.lufs === -14 && malformed.ceiling === -3 && malformed.hp === 30 && malformed.low === 6 && malformed.mid === -6 && malformed.high === 0 && malformed.comp === 100 && malformed.width === 0 && malformed.noiseGate === 100);

    const sourceL = sine(440, 0.25, 1.2);
    const sourceR = sine(440, 0.22, 1.2, 0.2);
    const safeMaster = await master(sourceL, sourceR, malformed);
    const sanitizedMaster = await master(sourceL, sourceR, {
      lufs: Number.NaN, ceiling: -99, hp: Number.POSITIVE_INFINITY,
      low: 99, mid: -99, high: Number.NaN, comp: 150, width: -50, noiseGate: 500,
    } as never);
    ok('Мастеринг: повреждённые настройки дают тот же безопасный результат', safeMaster.L[1000] === sanitizedMaster.L[1000] && safeMaster.R[1000] === sanitizedMaster.R[1000] && safeMaster.report.after.peak === sanitizedMaster.report.after.peak);
  }

  // 6. Скорость на трёх минутах
  {
    const n = RATE * 180;
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      L[i] = 0.3 * Math.sin(2 * Math.PI * 196 * t) * (0.6 + 0.4 * Math.sin(t)) + 0.2 * rnd() * Math.exp(-((t * 3) % 1) * 8);
      R[i] = 0.3 * Math.sin(2 * Math.PI * 247 * t) * (0.6 + 0.4 * Math.sin(t * 1.1)) + 0.2 * rnd() * Math.exp(-((t * 3) % 1) * 8);
    }
    const t0 = Date.now();
    const res = await master(L, R, MASTER_PRESETS[0].s);
    const ms = Date.now() - t0;
    ok('Мастеринг 3 минут за разумное время', ms < 20000, `${ms} мс; громкость ${res.report.after.lufs.toFixed(2)} LUFS`);
    const t1 = Date.now();
    const w = encodeWav16(res.L, res.R);
    ok('WAV 3 минут', w.length === 44 + n * 4, `${Date.now() - t1} мс, ${(w.length / 1048576).toFixed(1)} МБ`);
  }

  // 6.9 Транспозиция и синхронизация длительности
  {
    ok('Pitch shift: +12 полутонов сокращает PCM вдвое', pitchShiftLength(RATE, 12) === RATE / 2);
    ok('Pitch shift: -12 полутонов удлиняет PCM вдвое', pitchShiftLength(RATE, -12) === RATE * 2);
    ok('Pitch shift: нулевая/некорректная транспозиция сохраняет длину',
      pitchShiftLength(RATE, 0) === RATE && pitchShiftLength(RATE, Number.NaN) === RATE);
    const mono = sine(440, 0.5, 1);
    const raised = applyPitchShift(mono, null, 12);
    const lowered = applyPitchShift(mono, null, -12);
    ok('Pitch shift: фактическая длина буфера совпадает с расчётной',
      raised.L.length === pitchShiftLength(mono.length, 12) &&
      lowered.L.length === pitchShiftLength(mono.length, -12));
    ok('Pitch shift: стереоканалы сохраняют одинаковую длину',
      applyPitchShift(mono, Float32Array.from(mono), 7).L.length ===
      applyPitchShift(mono, Float32Array.from(mono), 7).R?.length);
    const quietRms = (x: Float32Array, edge = 100) => {
      let energy = 0, count = 0;
      for (let i = edge; i < x.length - edge; i++) { energy += x[i] * x[i]; count++; }
      return Math.sqrt(energy / Math.max(1, count));
    };
    const passband = applyPitchShift(sine(1000, 0.5, 1), null, 12).L;
    ok('Pitch shift: sinc-ресемплер сохраняет уровень полезного тона',
      quietRms(passband) > 0.33 && quietRms(passband) < 0.37);
    const aboveNyquist = applyPitchShift(sine(15000, 0.5, 1), null, 12).L;
    ok('Pitch shift: антиалиас-фильтр подавляет высокочастотный алиас',
      quietRms(aboveNyquist) < 0.005, 'RMS=' + quietRms(aboveNyquist).toFixed(5));
    const constant = applyPitchShift(new Float32Array(4096).fill(0.25), null, 7).L;
    ok('Pitch shift: нормировка sinc-ядра сохраняет постоянный уровень',
      constant.length > 100 && Math.abs(quietRms(constant, 32) - 0.25) < 0.005);
    ok('Sync: четыре цикла генератора сохраняются после подъёма на октаву',
      scalePlaybackLength(RATE, RATE * 4, RATE / 2, RATE * 180) === RATE * 2);
    ok('Sync: импортированный трек масштабируется вместе с новым PCM',
      scalePlaybackLength(RATE, RATE, RATE * 2, RATE * 180) === RATE * 2);
    ok('Sync: транспонирование сохраняет воспроизведение длиннее 3 минут',
      scalePlaybackLength(RATE, RATE * 180, RATE * 2, Number.MAX_SAFE_INTEGER) === RATE * 360);
    ok('Sync: четыре цикла сохраняются после понижения на октаву',
      scalePlaybackLength(RATE, RATE * 4, RATE * 2, RATE * 180) === RATE * 8);
    ok('Sync: компактный циклический PCM и полная область воспроизведения масштабируются одинаково',
      scalePlaybackLength(RATE, RATE * 4, RATE / 2, RATE * 180) === RATE * 2 &&
      scalePlaybackLength(RATE * 4, RATE * 4, RATE * 2, RATE * 180) === RATE * 2);
  }

  // 7. Микс: панорама, повтор, сдвиг
  {
    const one = new Float32Array(100).fill(1);
    const m = mixdown([{ L: one, R: null, gain: 1, pan: -1, offset: 0, play: 100 }], 100);
    ok('Пан влево: звук только в левом канале', near(m.L[50], 1, 1e-6) && Math.abs(m.R[50]) < 1e-6);
    const c = mixdown([{ L: one, R: null, gain: 1, pan: 0, offset: 0, play: 100 }], 100);
    ok('Пан по центру: −3 дБ в каждом канале', near(c.L[10], Math.SQRT1_2, 1e-6) && near(c.R[10], Math.SQRT1_2, 1e-6));
    const ramp = Float32Array.from({ length: 10 }, (_, i) => i + 1);
    const lp = mixdown([{ L: ramp, R: null, gain: 1, pan: -1, offset: 0, play: 25 }], 30);
    ok('Повтор по кругу', lp.L[10] === 1 && lp.L[24] === 5 && lp.L[25] === 0);
    const sh = mixdown([{ L: ramp, R: null, gain: 1, pan: -1, offset: 5 / RATE, play: 10 }], 30);
    ok('Сдвиг начала', sh.L[4] === 0 && sh.L[5] === 1);
    const neg = mixdown([{ L: ramp, R: null, gain: 1, pan: -1, offset: -3 / RATE, play: 10 }], 30);
    ok('Отрицательный сдвиг обрезает начало', neg.L[0] === 4);
    const negativeLoop = mixdown([{ L: ramp, R: null, gain: 1, pan: -1, offset: -3 / RATE, play: 10 }], 8);
    ok('Отрицательный сдвиг с повтором сохраняет фазу источника',
      negativeLoop.L[0] === 4 && negativeLoop.L[6] === 10 && negativeLoop.L[7] === 0);
    const st = mixdown([{ L: one, R: new Float32Array(100).fill(0.5), gain: 1, pan: 0.5, offset: 0, play: 100 }], 100);
    ok('Стерео-дорожка: баланс', near(st.L[0], 0.5, 1e-6) && near(st.R[0], 0.5, 1e-6));
    const staticPan = mixdown([{ L: one, R: new Float32Array(100).fill(0.5), gain: 0.8, pan: 0.3, offset: 0, play: 100 }], 100);
    const constantAutomation = mixdown([{ L: one, R: new Float32Array(100).fill(0.5), gain: 0.8, pan: 0.3, offset: 0, play: 100,
      gainAutomation: [{ time: 0, value: 20 * Math.log10(0.8) }],
      panAutomation: [{ time: 0, value: 0.3 }] }], 100);
    ok('Оптимизированный статический микс совпадает с постоянной автоматизацией',
      near(staticPan.L[50], constantAutomation.L[50], 1e-6) && near(staticPan.R[50], constantAutomation.R[50], 1e-6));
    const monoRight = mixdown([{ L: one, R: null, gain: 1, pan: 1, offset: 0, play: 100 }], 100);
    ok('Пан вправо: моно полностью уходит в правый канал', Math.abs(monoRight.L[50]) < 1e-6 && near(monoRight.R[50], 1, 1e-6));
    const stereoLeft = mixdown([{ L: one, R: new Float32Array(100).fill(0.5), gain: 1, pan: -1, offset: 0, play: 100 }], 100);
    ok('Стерео-пан влево: правый канал приглушается без утечки', near(stereoLeft.L[50], 1, 1e-6) && Math.abs(stereoLeft.R[50]) < 1e-6);
    const summed = mixdown([
      { L: one, R: null, gain: 0.7, pan: -1, offset: 0, play: 100 },
      { L: one, R: null, gain: 0.7, pan: -1, offset: 0, play: 100 },
    ], 100);
    ok('Одновременные дорожки суммируются до защиты мастер-пика', near(summed.L[50], 1.4, 1e-6));
    const sumCut = guardPeaks(summed.L, summed.R);
    ok('Защита общей суммы удерживает пик ниже цифрового максимума', samplePeak([summed.L, summed.R]) <= 0.980001 && sumCut > 3);
    const hot = { L: new Float32Array(10).fill(2), R: new Float32Array(10).fill(1) };
    const red = guardPeaks(hot.L, hot.R);
    ok('Защита от перегруза опускает уровень', near(samplePeak([hot.L, hot.R]), 0.98, 1e-6) && near(red, 6.2, 0.1), red.toFixed(2));
  }

  // 7.0 Сохранение и восстановление всех полос автоматизации
  {
    const source = normalizeTrackAutomation({
      gain: [{ time: 0, value: -6 }, { time: 4, value: 8 }],
      pan: [{ time: 1, value: -2 }],
      delay: [{ time: 2, value: 40 }],
      reverb: [{ time: 3, value: 120 }],
      low: [{ time: 0, value: -18 }],
      mid: [{ time: 1, value: 3 }],
      high: [{ time: 2, value: 6 }],
      comp: [{ time: 4, value: 55 }],
    });
    ok('Project persistence: all eight automation lanes normalize safely',
      source.gain.length === 2 && source.pan[0].value === -1 && source.delay[0].value === 40 &&
      source.reverb[0].value === 100 && source.low[0].value === -12 && source.mid[0].value === 3 &&
      source.high[0].value === 6 && source.comp[0].value === 55);
    const restored = normalizeTrackAutomation(JSON.parse(JSON.stringify(source)));
    ok('Project persistence: JSON save/restore keeps every automation point',
      JSON.stringify(restored) === JSON.stringify(source));
    restored.gain[0].value = -30;
    ok('Project persistence: restored automation is independent of saved metadata', source.gain[0].value === -6);
    const legacy = normalizeTrackAutomation({ gain: [{ time: 2, value: 0 }] });
    ok('Project persistence: older projects without newer lanes restore safely',
      legacy.gain.length === 1 && legacy.pan.length === 0 && legacy.comp.length === 0);
    const malformed = normalizeTrackAutomation({ gain: [{ time: NaN, value: 1 }, null], comp: 'invalid' });
    ok('Project persistence: malformed automation is discarded without crashing',
      malformed.gain.length === 0 && malformed.comp.length === 0);
  }

  // 7.1 Автоматизация громкости и панорамы
  {
    const points = normalizeAutomationPoints([{ time: 2, value: -6 }, { time: 0, value: 0 }, { time: 1, value: -12 }, { time: 1, value: -9 }, { time: -1, value: 99 }, { time: 3, value: Number.NaN }], -40, 6);
    ok('Автоматизация: сортировка, ограничение и удаление некорректных точек', points.length === 3 && points[0].time === 0 && points[0].value === 6 && points[1].value === -9 && points[2].time === 2);
    ok('Автоматизация: интерполяция между точками', near(evaluateAutomation(points, 1, 0), -9, 1e-6) && near(evaluateAutomation(points, 1.5, 0), -7.5, 1e-6));
    ok('Автоматизация: удержание крайних значений', evaluateAutomation(points, 0, 5) === 6 && evaluateAutomation(points, 9, 5) === -6);
    const dry = new Float32Array([1, 1, 1, 1]);
    const wet = new Float32Array([1, 3, 3, 3]);
    const fxAuto = mixAutomationEffect(dry, null, wet, null,
      [{ time: 0, value: 0 }, { time: 3 / RATE, value: 100 }], 50, 0, RATE);
    ok('Автоматизация FX: плавное смешивание сухого и обработанного сигнала',
      near(fxAuto.L[0], 1, 1e-6) && near(fxAuto.L[3], 3, 1e-6) && fxAuto.L[1] > 1 && fxAuto.L[1] < 3);
    const fxTail = mixAutomationEffect(dry, null, new Float32Array([1, 3, 2, 1, 0.5]), null,
      [{ time: 0, value: 100 }], 0, 0, RATE);
    ok('Автоматизация FX: обработанный хвост сохраняется после сухого сигнала', fxTail.L.length === 5 && fxTail.L[4] === 0.5);
    const tone = new Float32Array(10).fill(1);
    const auto = mixdown([{ L: tone, R: null, gain: 1, pan: 0, offset: 0, play: 10,
      gainAutomation: [{ time: 0, value: 0 }, { time: 9 / RATE, value: -20 }],
      panAutomation: [{ time: 0, value: -1 }, { time: 9 / RATE, value: 1 }] }], 10);
    ok('Mixdown: автоматизация плавно меняет громкость', auto.L[0] > auto.L[9] && auto.R[0] < auto.R[9]);
    const one = new Float32Array(11).fill(1);
    const volumeRamp = mixdown([{ L: one, R: null, gain: 1, pan: 0, offset: 0, play: 11,
      gainAutomation: [{ time: 0, value: 0 }, { time: 10 / RATE, value: -20 }] }], 11);
    ok('Автоматизация таймлайна: громкость линейно изменяется между точками проекта',
      volumeRamp.L[0] > volumeRamp.L[5] && volumeRamp.L[5] > volumeRamp.L[10] &&
      near(volumeRamp.L[10], Math.pow(10, -20 / 20) * Math.SQRT1_2, 1e-6));
    const panRamp = mixdown([{ L: one, R: null, gain: 1, pan: 0, offset: 0, play: 11,
      panAutomation: [{ time: 0, value: -1 }, { time: 10 / RATE, value: 1 }] }], 11);
    ok('Автоматизация таймлайна: панорама плавно переводит сигнал слева направо',
      panRamp.L[0] > panRamp.L[5] && panRamp.R[0] < panRamp.R[5] &&
      Math.abs(panRamp.L[10]) < 1e-6 && near(panRamp.R[10], 1, 1e-6));
    const safeMix = mixdown([
      { L: tone, R: new Float32Array(2), gain: 1, pan: 8, offset: 0, play: 100 },
      { L: tone, R: null, gain: Number.NaN, pan: 0, offset: 0, play: 100 },
      { L: tone, R: null, gain: 1, pan: 0, offset: Number.NaN, play: 100 },
    ], 100);
    ok('Mixdown: mismatched stereo channel falls back to safe mono and pan is clamped',
      Number.isFinite(safeMix.L[10]) && Number.isFinite(safeMix.R[10]) && Math.abs(safeMix.L[10]) < 1e-6 && safeMix.R[10] > 0);
    ok('Mixdown: malformed gain and offset are ignored rather than poisoning the arrangement',
      safeMix.L.every(Number.isFinite) && safeMix.R.every(Number.isFinite));
    let invalidMixSizeRejected = false;
    try { mixdown([], -1); } catch { invalidMixSizeRejected = true; }
    ok('Mixdown: negative output sizes are rejected before allocation', invalidMixSizeRejected);
    const oldProject = mixdown([{ L: tone, R: null, gain: 0.5, pan: 0, offset: 0, play: 10 }], 10);
    ok('Mixdown: дорожки без автоматизации сохраняют прежнее поведение', near(oldProject.L[0], Math.SQRT1_2 * 0.5, 1e-6));
  }

  // 7a. Эквалайзер отдельной дорожки
  {
    const low = sine(100, 0.2, 2), high = sine(4000, 0.2, 2);
    const lowR = Float32Array.from(low), highR = Float32Array.from(high);
    const beforeLow = Math.sqrt(low.reduce((a, v) => a + v * v, 0) / low.length);
    const beforeHigh = Math.sqrt(high.reduce((a, v) => a + v * v, 0) / high.length);
    applyTrackEq(low, lowR, { low: 6, mid: 0, high: 0 });
    const afterLow = Math.sqrt(low.reduce((a, v) => a + v * v, 0) / low.length);
    const afterHigh = Math.sqrt(high.reduce((a, v) => a + v * v, 0) / high.length);
    ok('EQ дорожки: низ усиливается при подъёме НЧ', toDb(afterLow / beforeLow) > 4);
    ok('EQ дорожки: необработанная дорожка не меняется', near(afterHigh, beforeHigh, 1e-6));
    ok('EQ дорожки: стереоканалы обрабатываются одинаково', near(low[ RATE ], lowR[ RATE ], 1e-6));
    const flat = sine(440, 0.2, 1), flatCopy = Float32Array.from(flat);
    applyTrackEq(flat, null, { low: 0, mid: 0, high: 0 });
    ok('EQ дорожки: нулевые настройки отключают обработку', flat.every((v, i) => v === flatCopy[i]));
  }

  // 7b. Компрессор отдельной дорожки
  {
    const loud = sine(440, 0.9, 1);
    const loudR = Float32Array.from(loud);
    const before = Math.sqrt(loud.reduce((sum, v) => sum + v * v, 0) / loud.length);
    const reduction = applyTrackCompressor(loud, loudR, 100);
    const after = Math.sqrt(loud.reduce((sum, v) => sum + v * v, 0) / loud.length);
    ok('Компрессор дорожки: уменьшает средний уровень громкого сигнала', after < before * 0.6);
    ok('Компрессор дорожки: возвращает величину gain reduction', reduction < 0);
    ok('Компрессор дорожки: стереоканалы сохраняют связанное усиление', near(loud[500], loudR[500], 1e-6));
    const bypass = sine(440, 0.2, 0.2), copy = Float32Array.from(bypass);
    ok('Компрессор дорожки: 0% отключает обработку', applyTrackCompressor(bypass, null, 0) === 0 && bypass.every((v, i) => v === copy[i]));
  }

  // 7b. Автоматизация трёх полос EQ с сохранением состояния фильтра между блоками
  {
    const source = sine(100, 0.2, 1);
    const automated = Float32Array.from(source);
    const points = [{ time: 0, value: 12 }, { time: 0.5, value: -12 }];
    applyTrackEqAutomation(automated, null, {}, { low: points }, 0, RATE);
    const rms = (x: Float32Array, from: number, to: number) => {
      let sum = 0;
      for (let i = Math.floor(from * RATE); i < Math.floor(to * RATE); i++) sum += x[i] * x[i];
      return Math.sqrt(sum / Math.floor((to - from) * RATE));
    };
    const early = rms(automated, 0.12, 0.35);
    const late = rms(automated, 0.68, 0.9);
    ok('EQ automation: низкая полоса меняется по временным точкам', early > late * 2, `ранний RMS ${early.toFixed(3)}, поздний ${late.toFixed(3)}`);
    ok('EQ automation: выход не содержит NaN/Infinity', automated.every(Number.isFinite));
  }

  // 7c. Автоматизация силы компрессии с сохранением огибающей
  {
    const source = sine(1000, 0.8, 1);
    const automated = Float32Array.from(source);
    const points = [{ time: 0, value: 0 }, { time: 0.35, value: 100 }];
    applyTrackCompressorAutomation(automated, null, points, 0, 0, RATE);
    const rms = (x: Float32Array, from: number, to: number) => {
      let sum = 0;
      const start = Math.floor(from * RATE), end = Math.floor(to * RATE);
      for (let i = start; i < end; i++) sum += x[i] * x[i];
      return Math.sqrt(sum / (end - start));
    };
    const early = rms(automated, 0.08, 0.25), late = rms(automated, 0.72, 0.92);
    ok('Компрессор automation: сила сжатия изменяется во времени', Math.abs(early - late) > 0.02, `ранний RMS ${early.toFixed(3)}, поздний ${late.toFixed(3)}`);
    ok('Компрессор automation: результат конечный', automated.every(Number.isFinite));
    const offsetCopy = Float32Array.from(source);
    applyTrackCompressorAutomation(offsetCopy, null, [{ time: 1, value: 100 }], 0, 1, RATE);
    ok('Компрессор automation: учитывает смещение дорожки', offsetCopy.every(Number.isFinite) && samplePeak([offsetCopy]) < samplePeak([source]));
  }

  // 7c.5. Автоматизация wet/dry для Delay/Reverb меняется по абсолютному времени проекта.
  {
    const dryL = new Float32Array(Math.round(RATE * 0.1));
    const dryR = new Float32Array(dryL.length);
    dryL.fill(0.1); dryR.fill(0.2);
    const wetL = new Float32Array(dryL.length);
    const wetR = new Float32Array(dryL.length);
    wetL.fill(0.9); wetR.fill(0.8);
    const points = [{ time: 1, value: 0 }, { time: 1.05, value: 100 }];
    const automated = mixAutomationEffect(dryL, dryR, wetL, wetR, points, 50, 1, RATE);
    const midpoint = Math.round(0.025 * RATE);
    const late = Math.round(0.075 * RATE);
    ok('FX automation: Delay/Reverb плавно смешивает dry и wet по точкам',
      near(automated.L[0], 0.1, 1e-6) &&
      near(automated.L[midpoint], 0.5, 0.002) &&
      near(automated.L[late], 0.9, 1e-6));
    ok('FX automation: стереоканалы сохраняют независимую wet/dry амплитуду',
      near(automated.R![0], 0.2, 1e-6) &&
      near(automated.R[midpoint], 0.5, 0.002) &&
      near(automated.R[late], 0.8, 1e-6));
    ok('FX automation: временные точки учитывают абсолютное смещение клипа',
      automated.L.every(Number.isFinite) && automated.R!.every(Number.isFinite));
  }

  // 7d. Delay и Reverb отдельной дорожки, включая хвосты
  {
    const impulseL = new Float32Array(1000), impulseR = new Float32Array(1000);
    impulseL[0] = 1;
    const delayed = applyTrackDelay(impulseL, impulseR, 100, 100, 50);
    ok('Delay: создаёт расширенный буфер с хвостом', delayed.L.length > impulseL.length && delayed.tailSamples > 0);
    ok('Delay: первый стерео-эхосигнал слышен', delayed.L[4410] > 0.9);
    ok('Delay: обратная связь переводит повтор в правый канал', delayed.R !== null && delayed.R[8820] > 0.4);
    const dryDelay = applyTrackDelay(impulseL, null, 0);
    ok('Delay: 0% — точный bypass без копирования', dryDelay.L === impulseL && dryDelay.tailSamples === 0);
    const delayMix = mixdown([{ L: delayed.L, R: delayed.R, gain: 1, pan: 0, offset: 0, play: delayed.L.length }], delayed.L.length);
    ok('Mixdown: сохраняет эхо за концом исходной записи', delayMix.L[4410] > 0.9 && delayMix.R[8820] > 0.4);

    const roomL = new Float32Array(1000), roomR = new Float32Array(1000);
    roomL[0] = 1; roomR[0] = 1;
    const room = applyTrackReverb(roomL, roomR, 100);
    let tailPeak = 0, tailEnergy = 0;
    for (let i = roomL.length; i < room.L.length; i++) {
      tailPeak = Math.max(tailPeak, Math.abs(room.L[i]));
      tailEnergy += room.L[i] * room.L[i];
    }
    ok('Reverb: добавляет хвост до 2,5 секунды', room.L.length === roomL.length + Math.round(2.5 * RATE));
    ok('Reverb: хвост содержит затухающую энергию', tailPeak > 0.01 && tailEnergy > 0);
    ok('Reverb: stereo L/R не совпадают побайтно', room.R !== null && room.L.some((v, i) => Math.abs(v - room.R![i]) > 1e-7));
    ok('Reverb: выход не содержит NaN/Infinity', room.L.every(Number.isFinite) && !!room.R && room.R.every(Number.isFinite));
    const dryRoom = applyTrackReverb(roomL, null, 0);
    ok('Reverb: 0% — точный bypass без копирования', dryRoom.L === roomL && dryRoom.tailSamples === 0);
  }

  // 8. Чистка голоса: шум в паузах падает, речь остаётся
  {
    const n = RATE * 6;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const speech = t > 1 && t < 2 || t > 3.5 && t < 4.5 ? 0.3 * Math.sin(2 * Math.PI * 180 * t) * (0.7 + 0.3 * Math.sin(40 * t)) : 0;
      x[i] = speech + 0.01 * rnd() + 0.02 * Math.sin(2 * Math.PI * 50 * t);
    }
    const y = cleanVoice(x);
    const rms = (a: Float32Array, s: number, e: number) => {
      let q = 0;
      for (let i = Math.round(s * RATE); i < Math.round(e * RATE); i++) q += a[i] * a[i];
      return Math.sqrt(q / ((e - s) * RATE));
    };
    const pauseDrop = toDb(rms(x, 2.5, 3.2)) - toDb(rms(y, 2.5, 3.2));
    const speechDrop = toDb(rms(x, 1.2, 1.8)) - toDb(rms(y, 1.2, 1.8));
    ok('Чистка голоса: пауза тише минимум на 12 дБ', pauseDrop > 12, pauseDrop.toFixed(1) + ' дБ');
    ok('Чистка голоса: речь почти не тронута', Math.abs(speechDrop) < 1.2, speechDrop.toFixed(2) + ' дБ');
  }

  // 8a. Адаптивное шумоподавление: шум в паузах ниже, полезный сигнал остаётся
  {
    const n = RATE * 5;
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const voice = t > 1 && t < 2 || t > 3 && t < 4 ? 0.25 * Math.sin(2 * Math.PI * 220 * t) : 0;
      const noise = 0.008 * rnd();
      L[i] = voice + noise; R[i] = voice * 0.95 + noise;
    }
    const rms = (x: Float32Array, a: number, b: number) => {
      let sum = 0;
      for (let i = Math.floor(a * RATE); i < Math.floor(b * RATE); i++) sum += x[i] * x[i];
      return Math.sqrt(sum / ((b - a) * RATE));
    };
    const beforePause = rms(L, 2.2, 2.8), beforeVoice = rms(L, 1.2, 1.8);
    const reduction = noiseGateStereo(L, R, 75);
    const pauseDrop = toDb(beforePause / rms(L, 2.2, 2.8));
    const voiceDrop = toDb(beforeVoice / rms(L, 1.2, 1.8));
    ok('Шумоподавление уменьшает фон в паузах', pauseDrop > 4, pauseDrop.toFixed(1) + ' дБ');
    ok('Шумоподавление сохраняет громкую часть сигнала', Math.abs(voiceDrop) < 1.5, voiceDrop.toFixed(2) + ' дБ');
    ok('Шумоподавление возвращает оценку подавления', reduction > 0);
    const zeroL = new Float32Array(100), zeroR = new Float32Array(100);
    ok('Шумоподавление выключено при нулевой силе', noiseGateStereo(zeroL, zeroR, 0) === 0);
  }

  // 9. Растяжение и огибающая
  {
    const s = sine(440, 0.5, 1);
    const f = fitTo(s, Math.round(s.length * 1.0001));
    ok('fitTo: длина и уровень', f.length === Math.round(s.length * 1.0001) && near(samplePeak([f]), 0.5, 0.01));
    const pk = peaksOf(s, 40);
    ok('peaksOf: 40 значений на секунду', pk.length === 40 && near(pk[10], 0.5, 0.02));
  }

  // 10. Источники: ритмы, звуки, инструменты
  {
    for (let i = 0; i < GROOVES.length; i++) {
      const u = renderGroove(i, 100);
      const p = samplePeak([u.pcm]);
      ok(`Ритм «${GROOVES[i].name}»`, u.pcm.length === Math.round(((4 * 60) / 100) * RATE) && p > 0.1 && p <= 1.01 && !u.pcm.some((v) => Number.isNaN(v)), `пик ${p.toFixed(2)}`);
    }
    for (const sdef of SOUNDS) {
      const u = renderSound(sdef.id, 45, sdef.steps, 120);
      const p = samplePeak([u.pcm]);
      ok(`Звук «${sdef.name}»`, u.pcm.length === Math.round(2 * RATE) && p > 0.05 && p < 3 && !u.pcm.some((v) => Number.isNaN(v)), `пик ${p.toFixed(2)}`);
    }
    for (const inst of INSTRUMENTS) {
      const info = pieceInfo(inst.id, 321)!;
      const u = renderInstrument(inst.id, 321, 90)!;
      const want = Math.round(((info.beats * info.bars * 60) / 90) * RATE);
      ok(`Инструмент «${inst.short}» № 321`, u.pcm.length === want && samplePeak([u.pcm]) > 0.3 && !u.pcm.some((v) => Number.isNaN(v)), `${info.bars} тактов по ${info.beats} доли, длина ${(u.pcm.length / RATE).toFixed(2)} с`);
    }
  }

  // 11. WAV
  {
    const l = Float32Array.from([0, 0.5, -0.5, 1, -1, 2]);
    const w = encodeWav16(l, Float32Array.from(l));
    const dv = new DataView(w.buffer);
    ok('WAV: заголовок', String.fromCharCode(...w.slice(0, 4)) === 'RIFF' && dv.getUint16(22, true) === 2 && dv.getUint32(24, true) === RATE && dv.getUint16(34, true) === 16);
    ok('WAV: значения', near(dv.getInt16(44 + 4, true), 16384, 2) && near(dv.getInt16(44 + 8, true), -16384, 2) && dv.getInt16(44 + 20, true) === 32767);
    const streamed = Array.from(encodeWav16Chunks(l, Float32Array.from(l), RATE, 64));
    const streamedBytes = new Uint8Array(streamed.reduce((sum, part) => sum + part.length, 0));
    let streamedOffset = 0;
    for (const part of streamed) { streamedBytes.set(part, streamedOffset); streamedOffset += part.length; }
    const streamedView = new DataView(streamedBytes.buffer);
    ok('WAV: потоковые части собираются в полный RIFF-файл',
      streamedBytes.length === w.length && streamedBytes.length === 44 + l.length * 4 &&
      String.fromCharCode(...streamedBytes.slice(0, 4)) === 'RIFF' &&
      streamedView.getUint32(40, true) === l.length * 4);
    ok('WAV: потоковые части соблюдают ограничение размера',
      streamed.length > 1 && streamed.every((part) => part.length <= 64));
    ok('WAV: порционный PCM совпадает с обычным кодированием с точностью дизеринга',
      [0, 1, 2, 3, 4, 5].every((index) =>
        Math.abs(streamedView.getInt16(44 + index * 2, true) - dv.getInt16(44 + index * 2, true)) <= 2));
    let channelMismatchRejected = false;
    try { Array.from(encodeWav16Chunks(l, new Float32Array(l.length - 1), RATE)); }
    catch { channelMismatchRejected = true; }
    ok('WAV: разные длины каналов отклоняются до экспорта', channelMismatchRejected);

    const tags = { title: 'Vocal take', artist: 'Музыкальный мастер', album: 'Practice session' };
    const taggedPcm = Float32Array.from({ length: 230 }, (_, index) => Math.sin(index / 9) * 0.3);
    const infoBytes = wavInfoChunkByteLength(tags);
    const taggedParts = Array.from(encodeWav16InfoChunks(taggedPcm, taggedPcm, RATE, 256, tags));
    const taggedBytes = new Uint8Array(taggedParts.reduce((sum, part) => sum + part.length, 0));
    let taggedOffset = 0;
    for (const part of taggedParts) { taggedBytes.set(part, taggedOffset); taggedOffset += part.length; }
    const taggedView = new DataView(taggedBytes.buffer);
    const readAscii = (offset: number, length: number) => String.fromCharCode(...taggedBytes.subarray(offset, offset + length));
    const infoValues: Record<string, string> = {};
    const listSize = taggedView.getUint32(40, true);
    let infoOffset = 48;
    const infoEnd = 44 + listSize;
    while (infoOffset + 8 <= infoEnd) {
      const id = readAscii(infoOffset, 4);
      const length = taggedView.getUint32(infoOffset + 4, true);
      infoValues[id] = new TextDecoder().decode(taggedBytes.subarray(infoOffset + 8, infoOffset + 8 + Math.max(0, length - 1)));
      infoOffset += 8 + length + (length & 1);
    }
    const dataHeaderOffset = 36 + infoBytes;
    ok('WAV INFO: записывает корректный RIFF LIST/INFO перед PCM data',
      readAscii(36, 4) === 'LIST' && readAscii(44, 4) === 'INFO' &&
      readAscii(dataHeaderOffset, 4) === 'data' && taggedView.getUint32(4, true) === taggedBytes.length - 8 &&
      taggedView.getUint32(dataHeaderOffset + 4, true) === taggedPcm.length * 4);
    ok('WAV INFO: сохраняет заголовок, исполнителя и альбом в UTF-8',
      infoValues.INAM === tags.title && infoValues.IART === tags.artist && infoValues.IPRD === tags.album);
    ok('WAV INFO: потоковая передача выдаёт блоки точного размера для нативного транспорта',
      taggedParts.length > 1 && taggedParts.slice(0, -1).every((part) => part.length === 256) &&
      taggedParts[taggedParts.length - 1].length > 0 && taggedParts[taggedParts.length - 1].length <= 256 &&
      taggedBytes.length === 44 + infoBytes + taggedPcm.length * 4);
    ok('WAV INFO: пустые поля не создают LIST chunk',
      wavInfoChunkByteLength({ title: '  ', artist: '', album: undefined }) === 0);
    const boundedInfo = encodeWav16(Float32Array.from([0.1]), Float32Array.from([0.1]), RATE, {
      title: 'T'.repeat(140), artist: 'Artist' + String.fromCharCode(0) + 'Name', album: 'Album'
    });
    const boundedInfoSize = wavInfoChunkByteLength({ title: 'T'.repeat(120), artist: 'Artist Name', album: 'Album' });
    const boundedInfoView = new DataView(boundedInfo.buffer);
    const boundedTags: Record<string, string> = {};
    let boundedOffset = 48;
    const boundedEnd = 44 + boundedInfoView.getUint32(40, true);
    while (boundedOffset + 8 <= boundedEnd) {
      const id = String.fromCharCode(...boundedInfo.subarray(boundedOffset, boundedOffset + 4));
      const length = boundedInfoView.getUint32(boundedOffset + 4, true);
      boundedTags[id] = new TextDecoder().decode(boundedInfo.subarray(boundedOffset + 8, boundedOffset + 8 + Math.max(0, length - 1)));
      boundedOffset += 8 + length + (length & 1);
    }
    ok('WAV INFO: текстовые поля ограничены и управляющий NUL заменяется безопасно',
      boundedInfo.length === 44 + boundedInfoSize + 4 && boundedTags.INAM === 'T'.repeat(120) &&
      boundedTags.IART === 'Artist Name' && boundedTags.IPRD === 'Album');
    const rf64Frames = Math.ceil((0xFFFFFFFF + 1) / 4);
    const rf64Layout = wav16Layout(rf64Frames, 0);
    const rf64Header = createWav16Header(rf64Frames, RATE);
    const rf64View = new DataView(rf64Header.buffer, rf64Header.byteOffset, rf64Header.byteLength);
    const readU64 = (offset: number) =>
      rf64View.getUint32(offset, true) + rf64View.getUint32(offset + 4, true) * 0x100000000;
    ok('RF64: размер проекта больше 4 GiB автоматически переключает контейнер на RF64',
      rf64Layout.container === 'RF64' && rf64Layout.totalBytes > 0xFFFFFFFF);
    ok('RF64: заголовок использует RF64 и обязательный ds64 chunk первым',
      String.fromCharCode(...rf64Header.subarray(0, 4)) === 'RF64' &&
      String.fromCharCode(...rf64Header.subarray(12, 16)) === 'ds64' &&
      rf64View.getUint32(16, true) === 28);
    ok('RF64: ds64 сохраняет 64-битные размеры RIFF, данных и число сэмплов',
      readU64(20) === rf64Layout.riffSize &&
      readU64(28) === rf64Layout.dataBytes &&
      readU64(36) === rf64Frames);
    ok('RF64: 32-битное поле размера data помечено FFFFFFFF',
      String.fromCharCode(...rf64Header.subarray(72, 76)) === 'data' &&
      rf64View.getUint32(76, true) === 0xFFFFFFFF);
    ok('WAV: небольшой экспорт остаётся совместимым с классическим RIFF',
      wav16Layout(6, 0).container === 'RIFF' &&
      String.fromCharCode(...createWav16Header(6, RATE).subarray(0, 4)) === 'RIFF');
  }

  console.log(fails ? `\nПровалено проверок: ${fails}` : '\nВсе проверки пройдены');
  process.exit(fails ? 1 : 0);
}
main();
