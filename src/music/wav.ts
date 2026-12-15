export interface PcmWavInfo {
  channels: 1 | 2;
  sampleRate: number;
  bitsPerSample: 16;
  frameCount: number;
  dataBytes: number;
  durationSeconds: number;
}

const PCM_MIN_SAMPLE_RATE = 8_000;
const PCM_MAX_SAMPLE_RATE = 192_000;

/**
 * Проверяет канонический PCM WAV, который создаёт приложение:
 * RIFF/WAVE, fmt PCM 16-bit, один или два канала, стандартный 44-байтовый заголовок.
 * Сторонние расширенные контейнеры с дополнительными чанками не принимаются.
 */
export function inspectPcmWav(wav: Uint8Array): PcmWavInfo {
  if (!(wav instanceof Uint8Array) || wav.byteLength < 44) {
    throw new Error('WAV-файл короче стандартного заголовка.');
  }

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const tag = (offset: number, value: string) =>
    value.split('').every((ch, index) => view.getUint8(offset + index) === ch.charCodeAt(0));

  if (!tag(0, 'RIFF') || !tag(8, 'WAVE')) {
    throw new Error('Заголовок не является контейнером RIFF/WAVE.');
  }
  if (view.getUint32(4, true) !== wav.byteLength - 8) {
    throw new Error('Размер RIFF не совпадает с фактическим размером WAV.');
  }
  if (!tag(12, 'fmt ') || view.getUint32(16, true) !== 16) {
    throw new Error('Не поддерживается структура WAV fmt.');
  }
  if (view.getUint16(20, true) !== 1) {
    throw new Error('Учебный WAV должен содержать несжатый PCM.');
  }

  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const byteRate = view.getUint32(28, true);
  const blockAlign = view.getUint16(32, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataBytes = view.getUint32(40, true);

  if (channels !== 1 && channels !== 2) {
    throw new Error('Учебный WAV должен быть моно или стерео.');
  }
  if (sampleRate < PCM_MIN_SAMPLE_RATE || sampleRate > PCM_MAX_SAMPLE_RATE) {
    throw new Error('Частота дискретизации WAV находится вне поддерживаемого диапазона.');
  }
  if (bitsPerSample !== 16) {
    throw new Error('Поддерживается только 16-битный PCM WAV.');
  }

  const expectedBlockAlign = channels * (bitsPerSample / 8);
  const expectedByteRate = sampleRate * expectedBlockAlign;
  if (blockAlign !== expectedBlockAlign || byteRate !== expectedByteRate) {
    throw new Error('Поля скорости и выравнивания WAV не согласованы.');
  }
  if (dataBytes === 0 || dataBytes % expectedBlockAlign !== 0 ||
      dataBytes + 44 !== wav.byteLength) {
    throw new Error('Размер PCM-данных WAV некорректен или неполон.');
  }

  const frameCount = dataBytes / expectedBlockAlign;
  return {
    channels,
    sampleRate,
    bitsPerSample: 16,
    frameCount,
    dataBytes,
    durationSeconds: frameCount / sampleRate,
  };
}


/**
 * Converts a validated PCM16 stereo WAV to mono by averaging each left/right frame.
 * The input is never mutated. Mono files are copied unchanged.
 */
export function downmixPcmWavToMono(wav: Uint8Array): Uint8Array {
  const info = inspectPcmWav(wav);
  if (info.channels === 1) return wav.slice();

  const input = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const dataBytes = info.frameCount * 2;
  const output = new Uint8Array(44 + dataBytes);
  const view = new DataView(output.buffer);
  const tag = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  tag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, info.sampleRate, true);
  view.setUint32(28, info.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let frame = 0; frame < info.frameCount; frame++) {
    const left = input.getInt16(44 + frame * 4, true);
    const right = input.getInt16(46 + frame * 4, true);
    view.setInt16(44 + frame * 2, Math.round((left + right) / 2), true);
  }
  return output;
}
