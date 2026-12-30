/** No arbitrary import-size cap. The exact-integer ceiling is a JavaScript
 * protocol boundary, not a product limit; storage and available device memory
 * determine how large a selected source can be decoded. */
export const NATIVE_AUDIO_MAX_BYTES = Number.MAX_SAFE_INTEGER;
export const NATIVE_AUDIO_CHUNK_BYTES = 48 * 1024;
export const NATIVE_AUDIO_PROGRESS_BYTES = 512 * 1024;

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4',
  aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/opus',
  flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff',
};

export function getAudioMimeType(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME[extension] ?? 'application/octet-stream';
}

export function encodeAudioChunk(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    out += chars[a >> 2] +
      chars[((a & 3) << 4) | (b >> 4)] +
      (hasB ? chars[((b & 15) << 2) | (c >> 6)] : '=') +
      (hasC ? chars[c & 63] : '=');
  }
  return out;
}
