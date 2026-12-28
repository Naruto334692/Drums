export type AudioCodec = 'mp3' | 'wav' | 'flac' | 'unknown';

export interface AudioMetadataInput {
  /** Prefix of the file, read from offset 0. Keep this bounded (normally <= 4 MiB). */
  head: Uint8Array;
  /** Optional suffix of the file, ending at fileSizeBytes; used for ID3v1 tags. */
  tail?: Uint8Array;
  fileName: string;
  /** Full file length, not the length of head. */
  fileSizeBytes: number;
}

export interface AudioMetadata {
  codec: AudioCodec;
  title: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  durationIsEstimated?: boolean;
  sampleRateHz?: number;
  channels?: number;
  bitDepth?: number;
  bitRateKbps?: number;
  tagSource?: 'id3v2' | 'id3v1' | 'vorbis-comment' | 'riff-info' | 'filename';
  warnings: string[];
}

export const AUDIO_METADATA_HEAD_BYTES = 4 * 1024 * 1024;
export const AUDIO_METADATA_TAIL_BYTES = 128;
const MAX_METADATA_SCAN_BYTES = AUDIO_METADATA_HEAD_BYTES;

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || length < 0 || offset + length > bytes.length) return '';
  let value = '';
  for (let i = 0; i < length; i += 1) value += String.fromCharCode(bytes[offset + i]);
  return value;
}

function u16le(bytes: Uint8Array, offset: number): number {
  return offset >= 0 && offset + 2 <= bytes.length
    ? bytes[offset] | (bytes[offset + 1] << 8)
    : 0;
}

function u32le(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return (bytes[offset] | (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function u24be(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 3 > bytes.length) return 0;
  return (bytes[offset] * 0x10000) + (bytes[offset + 1] * 0x100) + bytes[offset + 2];
}

function u32be(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return (bytes[offset] * 0x1000000) +
    (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}

function synchsafe32(bytes: Uint8Array, offset: number): number | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  const a = bytes[offset], b = bytes[offset + 1], c = bytes[offset + 2], d = bytes[offset + 3];
  if ((a | b | c | d) & 0x80) return null;
  return (a << 21) | (b << 14) | (c << 7) | d;
}

function utf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 0x80) {
      out += String.fromCharCode(first);
      continue;
    }
    let code = 0xfffd;
    let needed = 0;
    if (first >= 0xc2 && first <= 0xdf) {
      code = first & 0x1f; needed = 1;
    } else if (first >= 0xe0 && first <= 0xef) {
      code = first & 0x0f; needed = 2;
    } else if (first >= 0xf0 && first <= 0xf4) {
      code = first & 0x07; needed = 3;
    } else {
      out += '\ufffd';
      continue;
    }
    if (i + needed > bytes.length) {
      out += '\ufffd';
      break;
    }
    let valid = true;
    for (let j = 0; j < needed; j += 1) {
      const next = bytes[i + j];
      if ((next & 0xc0) !== 0x80) { valid = false; break; }
      code = (code << 6) | (next & 0x3f);
    }
    if (!valid) {
      out += '\ufffd';
      continue;
    }
    i += needed;
    if ((needed === 2 && code < 0x800) ||
        (needed === 3 && code < 0x10000) ||
        code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      out += '\ufffd';
      continue;
    }
    if (code <= 0xffff) out += String.fromCharCode(code);
    else {
      const value = code - 0x10000;
      out += String.fromCharCode(0xd800 + (value >> 10), 0xdc00 + (value & 0x3ff));
    }
  }
  return out;
}

function isValidUtf8(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 0x80) continue;
    let code = 0;
    let needed = 0;
    let minimum = 0;
    if (first >= 0xc2 && first <= 0xdf) {
      code = first & 0x1f; needed = 1; minimum = 0x80;
    } else if (first >= 0xe0 && first <= 0xef) {
      code = first & 0x0f; needed = 2; minimum = 0x800;
    } else if (first >= 0xf0 && first <= 0xf4) {
      code = first & 0x07; needed = 3; minimum = 0x10000;
    } else {
      return false;
    }
    if (i + needed > bytes.length) return false;
    for (let j = 0; j < needed; j += 1) {
      const next = bytes[i + j];
      if ((next & 0xc0) !== 0x80) return false;
      code = (code << 6) | (next & 0x3f);
    }
    if (code < minimum || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      return false;
    }
    i += needed;
  }
  return true;
}

/** RIFF/INFO is commonly stored as legacy single-byte text, while this app writes UTF-8. */
function decodeWavInfoText(bytes: Uint8Array): string {
  return clean(isValidUtf8(bytes) ? utf8(bytes) : ascii(bytes, 0, bytes.length));
}

function utf16(bytes: Uint8Array, bigEndian: boolean): string {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const unit = bigEndian
      ? (bytes[i] << 8) | bytes[i + 1]
      : bytes[i] | (bytes[i + 1] << 8);
    out += String.fromCharCode(unit);
  }
  return out;
}

function clean(value: string): string {
  return value.replace(/\u0000/g, '').replace(/[\r\n\t]+/g, ' ').trim();
}

function decodeId3Text(frame: Uint8Array): string {
  if (frame.length < 2) return '';
  const encoding = frame[0];
  const body = frame.subarray(1);
  let value = '';
  if (encoding === 0) {
    for (let i = 0; i < body.length; i += 1) value += String.fromCharCode(body[i]);
  } else if (encoding === 3) {
    value = utf8(body);
  } else if (encoding === 1 || encoding === 2) {
    let start = 0;
    let bigEndian = encoding === 2;
    if (encoding === 1 && body.length >= 2) {
      if (body[0] === 0xfe && body[1] === 0xff) {
        bigEndian = true; start = 2;
      } else if (body[0] === 0xff && body[1] === 0xfe) {
        bigEndian = false; start = 2;
      }
    }
    value = utf16(body.subarray(start), bigEndian);
  }
  return clean(value.split('\u0000')[0] ?? '');
}

function parseId3(input: AudioMetadataInput, warnings: string[]): Partial<AudioMetadata> {
  const bytes = input.head;
  if (ascii(bytes, 0, 3) !== 'ID3' || bytes.length < 10) return {};
  const major = bytes[3];
  if (major < 2 || major > 4) {
    warnings.push('Неподдерживаемая версия ID3.');
    return {};
  }
  const tagSize = synchsafe32(bytes, 6);
  if (tagSize === null) {
    warnings.push('Некорректный размер ID3-тега.');
    return {};
  }
  const tagEnd = 10 + tagSize;
  if (tagEnd > bytes.length) warnings.push('ID3-тег обрезан в доступном фрагменте файла.');
  const availableEnd = Math.min(tagEnd, bytes.length, MAX_METADATA_SCAN_BYTES);
  let offset = 10;
  const flags = bytes[5];
  if ((flags & 0x40) !== 0) {
    if (offset + 4 > availableEnd) return {};
    const extSize = major === 4 ? synchsafe32(bytes, offset) : u32be(bytes, offset);
    if (extSize === null || extSize <= 0) {
      warnings.push('Некорректный расширенный заголовок ID3.');
      return {};
    }
    offset += major === 4 ? extSize : 4 + extSize;
  }
  if ((flags & 0x80) !== 0) {
    warnings.push('ID3 unsynchronisation: некоторые текстовые кадры могут быть пропущены.');
  }

  let title: string | undefined;
  let artist: string | undefined;
  let album: string | undefined;
  while (offset < availableEnd) {
    const headerSize = major === 2 ? 6 : 10;
    if (offset + headerSize > availableEnd) break;
    const frameId = ascii(bytes, offset, major === 2 ? 3 : 4);
    if (!frameId || /^\x00+$/.test(frameId)) break;
    const frameSize = major === 2
      ? u24be(bytes, offset + 3)
      : major === 4
        ? synchsafe32(bytes, offset + 4)
        : u32be(bytes, offset + 4);
    if (frameSize === null || frameSize <= 0) break;
    const contentStart = offset + headerSize;
    const contentEnd = contentStart + frameSize;
    if (contentEnd > availableEnd) {
      warnings.push('ID3-кадр выходит за доступную область метаданных.');
      break;
    }
    const value = decodeId3Text(bytes.subarray(contentStart, contentEnd));
    if (major === 2) {
      if (frameId === 'TT2') title = title || value;
      if (frameId === 'TP1') artist = artist || value;
      if (frameId === 'TAL') album = album || value;
    } else {
      if (frameId === 'TIT2') title = title || value;
      if (frameId === 'TPE1') artist = artist || value;
      if (frameId === 'TALB') album = album || value;
    }
    offset = contentEnd;
  }
  if (!title && !artist && !album) return {};
  return { title, artist, album, tagSource: 'id3v2' };
}

function parseId3v1(tail?: Uint8Array): Partial<AudioMetadata> {
  if (!tail || tail.length < 128 || ascii(tail, tail.length - 128, 3) !== 'TAG') return {};
  const start = tail.length - 128;
  const field = (offset: number, length: number) => {
    let value = '';
    for (let i = 0; i < length; i += 1) {
      const char = tail[start + offset + i];
      if (char === 0) break;
      value += String.fromCharCode(char);
    }
    return clean(value);
  };
  const title = field(3, 30);
  const artist = field(33, 30);
  const album = field(63, 30);
  if (!title && !artist && !album) return {};
  return { title, artist, album, tagSource: 'id3v1' };
}

function parseWav(head: Uint8Array, fileSizeBytes: number, warnings: string[]): Partial<AudioMetadata> {
  if (ascii(head, 0, 4) !== 'RIFF' || ascii(head, 8, 4) !== 'WAVE') return {};
  let offset = 12;
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let bitDepth: number | undefined;
  let byteRate: number | undefined;
  let dataBytes: number | undefined;
  let title: string | undefined;
  let artist: string | undefined;
  let album: string | undefined;
  const scanEnd = Math.min(head.length, MAX_METADATA_SCAN_BYTES);
  while (offset + 8 <= scanEnd) {
    const id = ascii(head, offset, 4);
    const length = u32le(head, offset + 4);
    const payload = offset + 8;
    const end = payload + length;
    if (end > fileSizeBytes + 8 || length > fileSizeBytes) {
      warnings.push('Некорректный размер WAV-чанка.');
      break;
    }
    if (id === 'fmt ' && length >= 16 && payload + 16 <= scanEnd) {
      const audioFormat = u16le(head, payload);
      channels = u16le(head, payload + 2);
      sampleRateHz = u32le(head, payload + 4);
      byteRate = u32le(head, payload + 8);
      bitDepth = u16le(head, payload + 14);
      if (audioFormat !== 1 && audioFormat !== 3) {
        warnings.push('WAV не использует PCM или IEEE float; часть параметров может быть недоступна.');
      }
    } else if (id === 'data') {
      dataBytes = length;
    } else if (id === 'LIST' && length >= 4 && payload + 4 <= scanEnd && ascii(head, payload, 4) === 'INFO') {
      let item = payload + 4;
      while (item + 8 <= Math.min(end, scanEnd)) {
        const tag = ascii(head, item, 4);
        const itemSize = u32le(head, item + 4);
        const textStart = item + 8;
        if (textStart + itemSize > end || textStart + itemSize > scanEnd) break;
        const value = decodeWavInfoText(head.subarray(textStart, textStart + itemSize));
        if (tag === 'INAM') title = title || value;
        if (tag === 'IART') artist = artist || value;
        if (tag === 'IPRD') album = album || value;
        item = textStart + itemSize + (itemSize & 1);
      }
    }
    const next = payload + length + (length & 1);
    if (next <= offset || next > fileSizeBytes + 8) break;
    if (next > scanEnd) break;
    offset = next;
  }
  const result: Partial<AudioMetadata> = { sampleRateHz, channels, bitDepth, title, artist, album };
  if (dataBytes !== undefined && byteRate && byteRate > 0) {
    result.durationMs = Math.round((dataBytes / byteRate) * 1000);
  }
  if (title || artist || album) result.tagSource = 'riff-info';
  return result;
}

function parseVorbisComments(bytes: Uint8Array, start: number, length: number): Partial<AudioMetadata> {
  const end = start + length;
  if (start < 0 || end > bytes.length || start + 8 > end) return {};
  let offset = start;
  const vendorLength = u32le(bytes, offset); offset += 4;
  if (vendorLength > end - offset) return {};
  offset += vendorLength;
  if (offset + 4 > end) return {};
  const count = u32le(bytes, offset); offset += 4;
  if (count > 10000) return {};
  let title: string | undefined;
  let artist: string | undefined;
  let album: string | undefined;
  for (let i = 0; i < count; i += 1) {
    if (offset + 4 > end) break;
    const itemLength = u32le(bytes, offset); offset += 4;
    if (itemLength > end - offset) break;
    const pair = utf8(bytes.subarray(offset, offset + itemLength));
    offset += itemLength;
    const equal = pair.indexOf('=');
    if (equal < 1) continue;
    const key = pair.slice(0, equal).toUpperCase();
    const value = clean(pair.slice(equal + 1));
    if (key === 'TITLE') title = title || value;
    if (key === 'ARTIST') artist = artist || value;
    if (key === 'ALBUM') album = album || value;
  }
  if (!title && !artist && !album) return {};
  return { title, artist, album, tagSource: 'vorbis-comment' };
}

function parseFlac(head: Uint8Array, warnings: string[]): Partial<AudioMetadata> {
  let offset = 0;
  if (ascii(head, 0, 3) === 'ID3') {
    const id3Size = synchsafe32(head, 6);
    if (id3Size === null) return {};
    offset = 10 + id3Size;
  }
  if (ascii(head, offset, 4) !== 'fLaC') return {};
  offset += 4;
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let bitDepth: number | undefined;
  let durationMs: number | undefined;
  let comments: Partial<AudioMetadata> = {};
  const scanEnd = Math.min(head.length, MAX_METADATA_SCAN_BYTES);
  let blocks = 0;
  while (offset + 4 <= scanEnd && blocks < 128) {
    const blockHeader = head[offset];
    const isLast = (blockHeader & 0x80) !== 0;
    const type = blockHeader & 0x7f;
    const length = u24be(head, offset + 1);
    const payload = offset + 4;
    const end = payload + length;
    if (end > scanEnd) {
      warnings.push('Блок метаданных FLAC обрезан в доступном фрагменте.');
      break;
    }
    if (type === 0 && length === 34) {
      const a = head[payload + 10], b = head[payload + 11];
      const c = head[payload + 12], d = head[payload + 13];
      sampleRateHz = (a * 4096) + (b * 16) + (c >> 4);
      channels = ((c >> 1) & 0x07) + 1;
      bitDepth = (((c & 1) << 4) | (d >> 4)) + 1;
      const totalSamples = ((d & 0x0f) * 0x100000000) +
        (head[payload + 14] * 0x1000000) +
        (head[payload + 15] << 16) +
        (head[payload + 16] << 8) +
        head[payload + 17];
      if (sampleRateHz > 0 && totalSamples > 0) {
        durationMs = Math.round((totalSamples / sampleRateHz) * 1000);
      }
    } else if (type === 4) {
      comments = parseVorbisComments(head, payload, length);
    }
    offset = end;
    blocks += 1;
    if (isLast) break;
  }
  return { sampleRateHz, channels, bitDepth, durationMs, ...comments };
}

function parseMp3(head: Uint8Array, fileSizeBytes: number, warnings: string[]): Partial<AudioMetadata> {
  const id3Size = ascii(head, 0, 3) === 'ID3' ? synchsafe32(head, 6) : 0;
  const searchStart = id3Size === null ? 0 : id3Size ? 10 + id3Size : 0;
  const searchEnd = Math.min(head.length - 4, searchStart + 128 * 1024);
  const bitrateMpeg1Layer3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const bitrateMpeg2Layer3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  for (let offset = Math.max(0, searchStart); offset <= searchEnd; offset += 1) {
    if (head[offset] !== 0xff || (head[offset + 1] & 0xe0) !== 0xe0) continue;
    const version = (head[offset + 1] >> 3) & 0x03;
    const layer = (head[offset + 1] >> 1) & 0x03;
    const bitrateIndex = (head[offset + 2] >> 4) & 0x0f;
    const sampleIndex = (head[offset + 2] >> 2) & 0x03;
    if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) continue;
    const rates = [44100, 48000, 32000];
    const sampleRateHz = rates[sampleIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const bitRateKbps = (version === 3 ? bitrateMpeg1Layer3 : bitrateMpeg2Layer3)[bitrateIndex];
    const channels = ((head[offset + 3] >> 6) & 0x03) === 3 ? 1 : 2;
    const samplesPerFrame = version === 3 ? 1152 : 576;
    const crcBytes = (head[offset + 1] & 1) === 0 ? 2 : 0;
    const sideInfoBytes = version === 3
      ? (channels === 1 ? 17 : 32)
      : (channels === 1 ? 9 : 17);
    const xingOffset = offset + 4 + crcBytes + sideInfoBytes;
    if (xingOffset + 12 <= head.length) {
      const marker = ascii(head, xingOffset, 4);
      if ((marker === 'Xing' || marker === 'Info') && (u32be(head, xingOffset + 4) & 1) !== 0) {
        const frames = u32be(head, xingOffset + 8);
        if (frames > 0) {
          return {
            sampleRateHz, channels, bitRateKbps,
            durationMs: Math.round((frames * samplesPerFrame / sampleRateHz) * 1000),
            durationIsEstimated: false,
          };
        }
      }
    }
    if (bitRateKbps > 0 && fileSizeBytes > 0) {
      return {
        sampleRateHz, channels, bitRateKbps,
        durationMs: Math.round((fileSizeBytes * 8) / bitRateKbps),
        durationIsEstimated: true,
      };
    }
    warnings.push('Не удалось определить длительность MP3.');
    return { sampleRateHz, channels, bitRateKbps };
  }
  warnings.push('Заголовок MPEG Layer III не найден в начальном фрагменте.');
  return {};
}

function titleFromFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || 'Без названия';
  const dot = base.lastIndexOf('.');
  const withoutExtension = dot > 0 ? base.slice(0, dot) : base;
  return clean(withoutExtension) || 'Без названия';
}

/**
 * Parses metadata from a bounded file prefix and optional suffix.
 * No audio PCM is decoded and no third-party dependency is required.
 */
export function parseAudioMetadata(input: AudioMetadataInput): AudioMetadata {
  const warnings: string[] = [];
  if (!Number.isSafeInteger(input.fileSizeBytes) || input.fileSizeBytes <= 0) {
    return {
      codec: 'unknown',
      title: titleFromFileName(input.fileName),
      tagSource: 'filename',
      warnings: ['Некорректный размер файла.'],
    };
  }
  const head = input.head.subarray(0, MAX_METADATA_SCAN_BYTES);
  const tail = input.tail;
  let codec: AudioCodec = 'unknown';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WAVE') codec = 'wav';
  else if (ascii(head, 0, 4) === 'fLaC' ||
      (ascii(head, 0, 3) === 'ID3' && ascii(head, 10 + (synchsafe32(head, 6) ?? 0), 4) === 'fLaC')) codec = 'flac';
  else if (ascii(head, 0, 3) === 'ID3' || input.fileName.toLowerCase().endsWith('.mp3')) codec = 'mp3';
  else if (input.fileName.toLowerCase().endsWith('.wav')) codec = 'wav';
  else if (input.fileName.toLowerCase().endsWith('.flac')) codec = 'flac';

  let parsed: Partial<AudioMetadata> = {};
  if (codec === 'wav') parsed = parseWav(head, input.fileSizeBytes, warnings);
  else if (codec === 'flac') parsed = parseFlac(head, warnings);
  else if (codec === 'mp3') {
    const id3v2 = parseId3(input, warnings);
    const id3v1 = parseId3v1(tail);
    const audio = parseMp3(head, input.fileSizeBytes, warnings);
    parsed = {
      ...audio,
      title: id3v2.title || id3v1.title,
      artist: id3v2.artist || id3v1.artist,
      album: id3v2.album || id3v1.album,
      tagSource: id3v2.tagSource || id3v1.tagSource,
    };
  }
  const bounded = (value: string | undefined): string | undefined => {
    if (!value) return undefined;
    return clean(value).slice(0, 160) || undefined;
  };
  const title = bounded(parsed.title) || titleFromFileName(input.fileName).slice(0, 160);
  return {
    codec,
    title,
    artist: bounded(parsed.artist),
    album: bounded(parsed.album),
    durationMs: parsed.durationMs,
    durationIsEstimated: parsed.durationIsEstimated,
    sampleRateHz: parsed.sampleRateHz,
    channels: parsed.channels,
    bitDepth: parsed.bitDepth,
    bitRateKbps: parsed.bitRateKbps,
    tagSource: parsed.tagSource || (parsed.title || parsed.artist || parsed.album ? undefined : 'filename'),
    warnings,
  };
}


/**
 * Keeps only the first 4 MiB and last 128 bytes while a selected file is streamed.
 * This allows ID3v2/WAV/FLAC headers and an ID3v1 tail tag to be parsed without
 * buffering or decoding the complete audio file a second time.
 */
export class AudioMetadataWindowCollector {
  private readonly head = new Uint8Array(AUDIO_METADATA_HEAD_BYTES);
  private headLength = 0;
  private readonly tail = new Uint8Array(AUDIO_METADATA_TAIL_BYTES);
  private tailLength = 0;

  append(chunk: Uint8Array): void {
    if (!(chunk instanceof Uint8Array)) throw new TypeError('Ожидался блок аудиоданных.');
    if (chunk.length === 0) return;

    const headCount = Math.min(chunk.length, this.head.length - this.headLength);
    if (headCount > 0) {
      this.head.set(chunk.subarray(0, headCount), this.headLength);
      this.headLength += headCount;
    }

    const suffix = chunk.subarray(Math.max(0, chunk.length - this.tail.length));
    if (suffix.length >= this.tail.length) {
      this.tail.set(suffix.subarray(suffix.length - this.tail.length));
      this.tailLength = this.tail.length;
      return;
    }

    const overflow = Math.max(0, this.tailLength + suffix.length - this.tail.length);
    if (overflow > 0) {
      this.tail.copyWithin(0, overflow, this.tailLength);
      this.tailLength -= overflow;
    }
    this.tail.set(suffix, this.tailLength);
    this.tailLength += suffix.length;
  }

  parse(fileName: string, fileSizeBytes: number): AudioMetadata {
    return parseAudioMetadata({
      head: this.head.subarray(0, this.headLength),
      tail: this.tail.subarray(0, this.tailLength),
      fileName,
      fileSizeBytes,
    });
  }

  get capturedHeadBytes(): number { return this.headLength; }
  get capturedTailBytes(): number { return this.tailLength; }
}
