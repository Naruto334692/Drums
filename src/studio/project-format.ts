/**
 * Проверка и декодирование резервных копий студии (.mmproj).
 * Не меняет состояние микшера: сначала проверяет весь документ и только затем возвращает дорожки.
 */
export const STUDIO_PROJECT_FORMAT = 'music-master-ai-studio-project';
export const STUDIO_PROJECT_VERSION = 2;
/** No product-level project/audio byte cap. Number.MAX_SAFE_INTEGER is the
 * largest byte count JavaScript can validate exactly; available RAM and the
 * platform file system remain the actual resource boundaries. */
export const MAX_PROJECT_FILE_BYTES = Number.MAX_SAFE_INTEGER;
export const MAX_PROJECT_AUDIO_BYTES = Number.MAX_SAFE_INTEGER;
export const MAX_PROJECT_TRACKS = 64;
export const MAX_PROJECT_SECONDS = Number.MAX_SAFE_INTEGER / 1000;
/** Минимальный сдвиг дорожки совпадает с ползунком студии «Сдвиг». */
export const MIN_PROJECT_OFFSET_MS = -2000;
export const PROJECT_SAMPLE_RATE = 44100;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_INDEX = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64.length; i++) table[BASE64.charCodeAt(i)] = i;
  return table;
})();

export interface ProjectTrack {
  id: number;
  kind: 'voice' | 'file' | 'inst' | 'drums' | 'sound';
  name: string;
  /** Optional metadata read from the imported audio file. */
  artist?: string;
  album?: string;
  gainDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  offset: number;
  params: Record<string, unknown> | null;
  fx: Record<string, unknown>;
  automation: Record<string, unknown>;
  repeats: number;
  clean: boolean;
  fadeInMs: number;
  fadeOutMs: number;
  fadeInCurve: number;
  fadeOutCurve: number;
  crossfadeMs: number;
  crossfadePeerId: number;
  sourceId: number;
  segmentStartSample?: number;
  segmentEndSample?: number;
  trimStartSample?: number;
  trimEndSample?: number;
  L?: Float32Array;
  R?: Float32Array | null;
}

export interface ParsedStudioProject {
  meta: {
    v: 1;
    bpm: number;
    nextId: number;
    latency: number;
    metro: boolean;
    countIn: boolean;
    settings: Record<string, unknown>;
    preset: string;
    tracks: ProjectTrack[];
  };
}

function fail(message: string): never {
  throw new Error(message);
}

function finiteNumber(value: unknown, fallback: number, min: number, max: number, field: string): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail(`В проекте некорректное поле «${field}».`);
  }
  return value;
}

function optionalMetadataText(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return fail(`В проекте некорректное текстовое поле «${field}».`);
  const normalized = value.trim().slice(0, 120);
  return normalized || undefined;
}

/** Normalizes an editable track tag before it is stored in the local project. */
export function normalizeTrackMetadataField(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().slice(0, 120);
  return normalized || undefined;
}

function base64ByteLength(value: unknown, field: string): number {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return fail(`Аудиоданные дорожки повреждены (${field}).`);
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const length = (value.length / 4) * 3 - padding;
  if (!Number.isSafeInteger(length) || length <= 0 || length % 4 !== 0) return fail(`Некорректная длина PCM (${field}).`);
  return length;
}

function decodeFloat32(value: string, field: string): Float32Array {
  const byteLength = base64ByteLength(value, field);
  const bytes = new Uint8Array(byteLength);
  let out = 0;
  for (let i = 0; i < value.length; i += 4) {
    const c0 = BASE64_INDEX[value.charCodeAt(i)];
    const c1 = BASE64_INDEX[value.charCodeAt(i + 1)];
    const c2 = value[i + 2] === '=' ? 0 : BASE64_INDEX[value.charCodeAt(i + 2)];
    const c3 = value[i + 3] === '=' ? 0 : BASE64_INDEX[value.charCodeAt(i + 3)];
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return fail(`Недопустимый Base64 в аудио (${field}).`);
    const block = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (out < byteLength) bytes[out++] = (block >>> 16) & 255;
    if (out < byteLength) bytes[out++] = (block >>> 8) & 255;
    if (out < byteLength) bytes[out++] = block & 255;
  }
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, byteLength / 4);
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i]) || Math.abs(samples[i]) > 16) {
      return fail(`Аудиоданные содержат недопустимые значения (${field}).`);
    }
  }
  return samples;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseStudioProjectText(raw: string): ParsedStudioProject {
  if (typeof raw !== 'string' || raw.length < 2 || raw.length > MAX_PROJECT_FILE_BYTES) {
    return fail('Файл проекта пустой или превышает точность счётчика JavaScript.');
  }

  let root: unknown;
  try {
    root = JSON.parse(raw);
  } catch {
    return fail('Файл .mmproj не является корректным JSON.');
  }
  if (!isRecord(root) || root.format !== STUDIO_PROJECT_FORMAT ||
      (root.version !== 1 && root.version !== STUDIO_PROJECT_VERSION)) {
    return fail('Формат проекта не поддерживается. Открываются резервные копии версий 1 и 2.');
  }

  const sourceMeta = root.meta;
  const sourceAudio = root.audio;
  if (!isRecord(sourceMeta) || !Array.isArray(sourceMeta.tracks) || !isRecord(sourceAudio)) {
    return fail('В резервной копии отсутствуют настройки или список дорожек.');
  }
  if (sourceMeta.v !== 1 || sourceMeta.tracks.length < 1 || sourceMeta.tracks.length > MAX_PROJECT_TRACKS) {
    return fail('Количество дорожек или версия метаданных не поддерживается.');
  }

  const bpm = finiteNumber(sourceMeta.bpm, 100, 30, 300, 'BPM');
  const nextId = finiteNumber(sourceMeta.nextId, 1, 1, 2147483647, 'nextId');
  const latency = finiteNumber(sourceMeta.latency, 0, 0, 500, 'latency');
  const settings = isRecord(sourceMeta.settings) ? sourceMeta.settings : {};
  const preset = typeof sourceMeta.preset === 'string' ? sourceMeta.preset.slice(0, 40) : 'std';

  const ids = new Set<number>();
  const tracks: ProjectTrack[] = [];
  let totalAudioBytes = 0;
  const decodedSources = new Map<number, { L: Float32Array; R: Float32Array | null }>();
  const usedAudioKeys = new Set<string>();

  for (let index = 0; index < sourceMeta.tracks.length; index++) {
    const source = sourceMeta.tracks[index];
    if (!isRecord(source)) return fail(`Метаданные дорожки №${index + 1} повреждены.`);
    const id = finiteNumber(source.id, 0, 1, 2147483647, 'track.id');
    if (!Number.isInteger(id) || ids.has(id)) return fail('В проекте повторяются или повреждены ID дорожек.');
    ids.add(id);
    const sourceId = finiteNumber(source.sourceId, id, 1, 2147483647, 'sourceId');
    if (!Number.isSafeInteger(sourceId)) return fail('В проекте некорректный ID исходной аудиозаписи.');

    const kind = source.kind;
    if (kind !== 'voice' && kind !== 'file' && kind !== 'inst' && kind !== 'drums' && kind !== 'sound') {
      return fail(`Тип дорожки №${index + 1} не поддерживается.`);
    }
    const name = typeof source.name === 'string' && source.name.trim() ? source.name.slice(0, 120) : `Дорожка ${id}`;
    const artist = optionalMetadataText(source.artist, 'artist');
    const album = optionalMetadataText(source.album, 'album');
    const params = isRecord(source.params) ? source.params : null;
    if ((kind === 'inst' || kind === 'drums' || kind === 'sound') && !params) {
      return fail(`У сгенерированной дорожки «${name}» нет параметров.`);
    }

    const track: ProjectTrack = {
      id,
      kind,
      name,
      artist,
      album,
      gainDb: finiteNumber(source.gainDb, 0, -120, 24, 'gainDb'),
      pan: finiteNumber(source.pan, 0, -1, 1, 'pan'),
      mute: source.mute === true,
      solo: source.solo === true,
      offset: finiteNumber(source.offset, 0, MIN_PROJECT_OFFSET_MS, MAX_PROJECT_SECONDS * 1000, 'offset'),
      params,
      fx: isRecord(source.fx) ? source.fx : {},
      automation: isRecord(source.automation) ? source.automation : {},
      repeats: finiteNumber(source.repeats, 1, 0, 100000, 'repeats'),
      clean: source.clean === true,
      fadeInMs: finiteNumber(source.fadeInMs, 0, 0, 3000, 'fadeInMs'),
      fadeOutMs: finiteNumber(source.fadeOutMs, 0, 0, 3000, 'fadeOutMs'),
      fadeInCurve: finiteNumber(source.fadeInCurve, 50, 0, 100, 'fadeInCurve'),
      fadeOutCurve: finiteNumber(source.fadeOutCurve, 50, 0, 100, 'fadeOutCurve'),
      crossfadeMs: finiteNumber(source.crossfadeMs, 100, 20, 3000, 'crossfadeMs'),
      crossfadePeerId: finiteNumber(source.crossfadePeerId, 0, 0, 2147483647, 'crossfadePeerId'),
      sourceId,
    };

    if (kind === 'voice' || kind === 'file') {
      const audioKey = String(sourceId);
      const cachedSource = decodedSources.get(sourceId);
      if (cachedSource) {
        track.L = cachedSource.L;
        track.R = cachedSource.R;
      } else {
        const pair = sourceAudio[audioKey];
        if (!isRecord(pair) || typeof pair.L !== 'string') {
          return fail(`В копии нет исходного аудио для дорожки «${name}».`);
        }
        const leftBytes = base64ByteLength(pair.L, `${audioKey}.L`);
        const rightBytes = pair.R === null || pair.R === undefined ? 0 : base64ByteLength(pair.R, `${audioKey}.R`);
        if (rightBytes && rightBytes !== leftBytes) return fail(`Стереоканалы исходника «${name}» имеют разную длину.`);
        totalAudioBytes += leftBytes + rightBytes;
        if (!Number.isSafeInteger(totalAudioBytes) || totalAudioBytes < 0) {
          return fail('Размер аудиоданных превышает точность счётчика JavaScript.');
        }
        const decoded = {
          L: decodeFloat32(pair.L, `${audioKey}.L`),
          R: rightBytes ? decodeFloat32(pair.R as string, `${audioKey}.R`) : null,
        };
        decodedSources.set(sourceId, decoded);
        track.L = decoded.L;
        track.R = decoded.R;
      }
      usedAudioKeys.add(audioKey);
      const hasSegmentMetadata = source.segmentStartSample !== undefined || source.segmentEndSample !== undefined;
      const segmentStart = finiteNumber(source.segmentStartSample, 0, 0, track.L.length, 'segmentStartSample');
      const segmentEnd = finiteNumber(source.segmentEndSample, track.L.length, 0, track.L.length, 'segmentEndSample');
      if (!Number.isSafeInteger(segmentStart) || !Number.isSafeInteger(segmentEnd) ||
          segmentEnd <= segmentStart ||
          (hasSegmentMetadata && !(segmentStart === 0 && segmentEnd === track.L.length) && segmentEnd - segmentStart < Math.round(PROJECT_SAMPLE_RATE * 0.02))) {
        return fail(`В проекте повреждены границы сегмента «${name}».`);
      }
      const hasTrimMetadata = source.trimStartSample !== undefined || source.trimEndSample !== undefined;
      const trimStart = finiteNumber(source.trimStartSample, segmentStart, segmentStart, segmentEnd, 'trimStartSample');
      const trimEnd = finiteNumber(source.trimEndSample, segmentEnd, segmentStart, segmentEnd, 'trimEndSample');
      if (!Number.isSafeInteger(trimStart) || !Number.isSafeInteger(trimEnd) ||
          trimEnd <= trimStart ||
          (hasTrimMetadata && !(trimStart === segmentStart && trimEnd === segmentEnd) &&
            trimEnd - trimStart < Math.round(PROJECT_SAMPLE_RATE * 0.02))) {
        return fail(`В проекте некорректные границы выделения «${name}».`);
      }
      track.segmentStartSample = segmentStart;
      track.segmentEndSample = segmentEnd;
      track.trimStartSample = trimStart;
      track.trimEndSample = trimEnd;
    }

    tracks.push(track);
  }

  for (const sourceId of Object.keys(sourceAudio)) {
    if (!usedAudioKeys.has(sourceId)) return fail('В аудиоданных есть исходник, на который не ссылается ни одна дорожка.');
  }

  return {
    meta: {
      v: 1,
      bpm,
      nextId: Math.max(nextId, ...tracks.map((track) => track.id + 1), ...tracks.map((track) => track.sourceId + 1)),
      latency,
      metro: sourceMeta.metro !== false,
      countIn: sourceMeta.countIn !== false,
      settings,
      preset,
      tracks,
    },
  };
}


export interface StudioProjectSummary {
  trackCount: number;
  audioTrackCount: number;
  audioBytes: number;
  audioDurationSeconds: number;
  counts: Record<ProjectTrack['kind'], number>;
  trackNames: string[];
}

export function summarizeStudioProject(meta: ParsedStudioProject['meta']): StudioProjectSummary {
  const counts: StudioProjectSummary['counts'] = { voice: 0, file: 0, inst: 0, drums: 0, sound: 0 };
  let audioBytes = 0;
  let audioTrackCount = 0;
  let audioDurationSeconds = 0;
  const countedSources = new Set<number>();
  for (const track of meta.tracks) {
    counts[track.kind]++;
    if (!track.L) continue;
    audioTrackCount++;
    if (!countedSources.has(track.sourceId)) {
      countedSources.add(track.sourceId);
      audioBytes += track.L.byteLength + (track.R?.byteLength ?? 0);
    }
    audioDurationSeconds = Math.max(audioDurationSeconds, track.offset / 1000 + (track.trimEndSample ?? track.L.length) / PROJECT_SAMPLE_RATE);
  }
  return { trackCount: meta.tracks.length, audioTrackCount, audioBytes, audioDurationSeconds, counts, trackNames: meta.tracks.slice(0, 5).map((track) => track.name) };
}