import { Buffer } from 'node:buffer';
import { AudioMetadataWindowCollector, parseAudioMetadata } from '../src/lib/audioMetadata';

let failures = 0;
let assertions = 0;
function check(name: string, condition: boolean): void {
  assertions += 1;
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}
function equalBytes(...parts: Uint8Array[]): Uint8Array {
  return new Uint8Array(Buffer.concat(parts.map((part) => Buffer.from(part))));
}
function syncsafe(value: number): Uint8Array {
  return Uint8Array.from([
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ]);
}
function id3Frame(id: string, value: string): Uint8Array {
  const text = Buffer.from(value, 'utf8');
  const body = equalBytes(Uint8Array.of(3), text);
  return equalBytes(
    Buffer.from(id, 'ascii'),
    syncsafe(body.length),
    Uint8Array.of(0, 0),
    body,
  );
}
function makeMp3WithId3(): Uint8Array {
  const frames = equalBytes(
    id3Frame('TIT2', 'Ночная репетиция'),
    id3Frame('TPE1', 'Studio Band'),
    id3Frame('TALB', 'Practice Sessions'),
  );
  const id3 = equalBytes(
    Buffer.from('ID3', 'ascii'),
    Uint8Array.of(4, 0, 0),
    syncsafe(frames.length),
    frames,
  );
  const mpegOffset = id3.length;
  const frame = new Uint8Array(64);
  frame.set([0xff, 0xfb, 0x90, 0x64], 0); // MPEG-1 Layer III, 128 kbps, 44.1 kHz, stereo
  const xing = 4 + 32;
  frame.set(Buffer.from('Xing', 'ascii'), xing);
  frame.set([0, 0, 0, 1], xing + 4); // frame-count field present
  frame.set([0, 0, 0, 100], xing + 8);
  const output = new Uint8Array(mpegOffset + frame.length);
  output.set(id3);
  output.set(frame, mpegOffset);
  return output;
}
function makeMp3Frame(): Uint8Array {
  return Uint8Array.of(0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0);
}
function chunk(id: string, payload: Uint8Array): Uint8Array {
  const header = Buffer.alloc(8);
  header.write(id, 0, 4, 'ascii');
  header.writeUInt32LE(payload.length, 4);
  return equalBytes(header, payload, payload.length & 1 ? Uint8Array.of(0) : new Uint8Array());
}
function makeWav(title: string | Uint8Array = 'Vocal take', artist: string | Uint8Array = 'Music Master', album?: string): Uint8Array {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(2, 2);
  fmt.writeUInt32LE(44100, 4);
  fmt.writeUInt32LE(176400, 8);
  fmt.writeUInt16LE(4, 12);
  fmt.writeUInt16LE(16, 14);

  const infoName = typeof title === 'string' ? Buffer.from(title + '\0', 'utf8') : Buffer.from(title);
  const infoArtist = typeof artist === 'string' ? Buffer.from(artist + '\0', 'utf8') : Buffer.from(artist);
  const infoParts: Uint8Array[] = [
    Buffer.from('INFO', 'ascii'),
    chunk('INAM', infoName),
    chunk('IART', infoArtist),
  ];
  if (album !== undefined) infoParts.push(chunk('IPRD', Buffer.from(album + '\0', 'utf8')));
  const info = equalBytes(...infoParts);
  const data = new Uint8Array(88200); // 0.5 s of 44.1 kHz, stereo, 16-bit PCM
  const body = equalBytes(
    Buffer.from('WAVE', 'ascii'),
    chunk('fmt ', fmt),
    chunk('LIST', info),
    chunk('data', data),
  );
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(body.length, 4);
  return equalBytes(header, body);
}
function le32(value: number): Uint8Array {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value, 0);
  return new Uint8Array(bytes);
}
function flacBlock(type: number, payload: Uint8Array, last: boolean): Uint8Array {
  return equalBytes(
    Uint8Array.of((last ? 0x80 : 0) | type, (payload.length >> 16) & 255, (payload.length >> 8) & 255, payload.length & 255),
    payload,
  );
}
function vorbisComments(values: string[]): Uint8Array {
  const vendor = Buffer.from('MUSIC MASTER', 'utf8');
  const items = values.map((value) => {
    const encoded = Buffer.from(value, 'utf8');
    return equalBytes(le32(encoded.length), encoded);
  });
  return equalBytes(le32(vendor.length), vendor, le32(items.length), ...items);
}
function makeFlac(): Uint8Array {
  const stream = new Uint8Array(34);
  const rate = 44100, channels = 2, bits = 16, samples = 88200;
  stream[10] = (rate >> 12) & 255;
  stream[11] = (rate >> 4) & 255;
  stream[12] = ((rate & 15) << 4) | ((channels - 1) << 1) | ((bits - 1) >> 4);
  stream[13] = ((bits - 1) & 15) << 4;
  stream[14] = (samples >>> 24) & 255;
  stream[15] = (samples >>> 16) & 255;
  stream[16] = (samples >>> 8) & 255;
  stream[17] = samples & 255;
  const comments = vorbisComments([
    'TITLE=Песня для тренировки',
    'ARTIST=Учебная группа',
    'ALBUM=Уроки',
  ]);
  return equalBytes(
    Buffer.from('fLaC', 'ascii'),
    flacBlock(0, stream, false),
    flacBlock(4, comments, true),
    Uint8Array.of(0xff, 0xf8, 0x00, 0x00),
  );
}

const mp3 = makeMp3WithId3();
const mp3Meta = parseAudioMetadata({
  head: mp3, fileName: 'lesson.mp3', fileSizeBytes: 50000,
});
check('MP3 codec detected', mp3Meta.codec === 'mp3');
check('ID3v2 title decoded as UTF-8', mp3Meta.title === 'Ночная репетиция');
check('ID3v2 artist parsed', mp3Meta.artist === 'Studio Band');
check('ID3v2 album parsed', mp3Meta.album === 'Practice Sessions');
check('Xing frame count provides duration', mp3Meta.durationMs === Math.round(100 * 1152 / 44100 * 1000));
check('MP3 sample rate parsed', mp3Meta.sampleRateHz === 44100);
check('MP3 channel count parsed', mp3Meta.channels === 2);
check('Xing duration is not marked as an estimate', mp3Meta.durationIsEstimated === false);

const wav = makeWav();
const wavMeta = parseAudioMetadata({
  head: wav, fileName: 'take.wav', fileSizeBytes: wav.length,
});
check('WAV codec detected', wavMeta.codec === 'wav');
check('WAV RIFF INFO title parsed', wavMeta.title === 'Vocal take');
check('WAV artist parsed', wavMeta.artist === 'Music Master');
check('WAV sample rate parsed', wavMeta.sampleRateHz === 44100);
check('WAV channels parsed', wavMeta.channels === 2);
check('WAV bit depth parsed', wavMeta.bitDepth === 16);
check('WAV PCM duration is calculated from data size and byte rate', wavMeta.durationMs === 500);

const utf8Wav = makeWav('Ночная репетиция', 'Музыкальный мастер', 'Уроки 2026');
const utf8WavMeta = parseAudioMetadata({
  head: utf8Wav, fileName: 'exported-track.wav', fileSizeBytes: utf8Wav.length,
});
check('WAV RIFF INFO decodes UTF-8 Cyrillic title from exported audio', utf8WavMeta.title === 'Ночная репетиция');
check('WAV RIFF INFO decodes UTF-8 Cyrillic artist from exported audio', utf8WavMeta.artist === 'Музыкальный мастер');
check('WAV RIFF INFO decodes UTF-8 album from exported audio', utf8WavMeta.album === 'Уроки 2026');
check('UTF-8 RIFF/INFO tags keep the correct metadata source', utf8WavMeta.tagSource === 'riff-info');

const legacyWav = makeWav('Legacy title', Uint8Array.of(0x43, 0x61, 0x66, 0xe9, 0x00));
const legacyWavMeta = parseAudioMetadata({
  head: legacyWav, fileName: 'legacy-info.wav', fileSizeBytes: legacyWav.length,
});
check('WAV RIFF INFO keeps legacy single-byte artist metadata readable', legacyWavMeta.artist === 'Café');

const flac = makeFlac();
const flacMeta = parseAudioMetadata({
  head: flac, fileName: 'practice.flac', fileSizeBytes: flac.length,
});
check('FLAC codec detected', flacMeta.codec === 'flac');
check('Vorbis title supports Cyrillic UTF-8', flacMeta.title === 'Песня для тренировки');
check('Vorbis artist parsed', flacMeta.artist === 'Учебная группа');
check('Vorbis album parsed', flacMeta.album === 'Уроки');
check('FLAC sample rate parsed from STREAMINFO', flacMeta.sampleRateHz === 44100);
check('FLAC channel count parsed from STREAMINFO', flacMeta.channels === 2);
check('FLAC bit depth parsed from STREAMINFO', flacMeta.bitDepth === 16);
check('FLAC duration parsed from total sample count', flacMeta.durationMs === 2000);

const id3v1 = Buffer.alloc(128);
id3v1.write('TAG', 0, 3, 'ascii');
id3v1.write('Old title', 3, 30, 'ascii');
id3v1.write('Old artist', 33, 30, 'ascii');
id3v1.write('Old album', 63, 30, 'ascii');
const id3v1Meta = parseAudioMetadata({
  head: makeMp3Frame(), tail: new Uint8Array(id3v1),
  fileName: 'legacy.mp3', fileSizeBytes: 40000,
});
check('ID3v1 fallback title parsed from tail window', id3v1Meta.title === 'Old title');
check('ID3v1 fallback artist parsed from tail window', id3v1Meta.artist === 'Old artist');
check('CBR MP3 duration is marked as estimated', id3v1Meta.durationIsEstimated === true);

const fallback = parseAudioMetadata({
  head: new Uint8Array(), fileName: 'My rehearsal.wav', fileSizeBytes: 10,
});
check('Filename fallback used when metadata is absent', fallback.title === 'My rehearsal' && fallback.tagSource === 'filename');
const invalidSize = parseAudioMetadata({
  head: makeMp3Frame(), fileName: 'empty.mp3', fileSizeBytes: 0,
});
check('Zero-sized file returns a safe metadata result', invalidSize.codec === 'unknown' && invalidSize.warnings.length > 0);
const malformed = parseAudioMetadata({
  head: Uint8Array.of(0x49, 0x44, 0x33, 4, 0, 0, 0xff, 0xff, 0xff, 0xff),
  fileName: 'broken.mp3', fileSizeBytes: 10,
});
check('Malformed ID3 header does not throw', malformed.codec === 'mp3' && malformed.title === 'broken');



// The native importer receives audio in 48 KiB chunks. Exercise tiny and uneven
// chunks too, so the prefix and rolling 128-byte tail stay correct at boundaries.
const streamedCollector = new AudioMetadataWindowCollector();
const streamedInput = equalBytes(makeMp3Frame(), new Uint8Array(257).fill(0x55), new Uint8Array(id3v1));
for (let offset = 0; offset < streamedInput.length;) {
  const count = Math.min(((offset * 7) % 41) + 1, streamedInput.length - offset);
  streamedCollector.append(streamedInput.subarray(offset, offset + count));
  offset += count;
}
const streamedMeta = streamedCollector.parse('streamed.mp3', streamedInput.length);
check('Streaming metadata collector preserves the final ID3v1 title across chunks', streamedMeta.title === 'Old title');
check('Streaming metadata collector preserves the final ID3v1 artist across chunks', streamedMeta.artist === 'Old artist');
check('Streaming metadata collector caps its tail window at 128 bytes', streamedCollector.capturedTailBytes === 128);

const streamedId3Collector = new AudioMetadataWindowCollector();
for (let offset = 0; offset < mp3.length;) {
  const count = Math.min(17, mp3.length - offset);
  streamedId3Collector.append(mp3.subarray(offset, offset + count));
  offset += count;
}
const streamedId3Meta = streamedId3Collector.parse('streamed-id3.mp3', mp3.length);
check('Streaming metadata collector preserves ID3v2 UTF-8 title across chunk boundaries', streamedId3Meta.title === 'Ночная репетиция');
check('Streaming metadata collector captures at most the first 4 MiB', streamedId3Collector.capturedHeadBytes <= 4 * 1024 * 1024);

if (failures > 0) {
  console.error(`Audio metadata checks failed: ${failures}/${assertions}`);
  process.exitCode = 1;
} else {
  console.log(`All audio metadata checks passed: ${assertions}/${assertions}`);
}
