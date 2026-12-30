import fs from 'node:fs';
import vm from 'node:vm';
import { Buffer } from 'node:buffer';
import { prepareImportedAudioChannel } from '../src/studio/dsp';
import {
  encodeAudioChunk,
  getAudioMimeType,
  NATIVE_AUDIO_CHUNK_BYTES,
  NATIVE_AUDIO_MAX_BYTES,
  NATIVE_AUDIO_PROGRESS_BYTES,
} from '../src/lib/audioImportProtocol';

const longSource = new Float32Array(181_250).fill(0.125); // 181.25 seconds at 1 kHz
const fullDuration = prepareImportedAudioChannel(longSource, 1000, 1000, 181.251);
check('181.25-second imported audio is not cut at the former 180-second boundary',
  !fullDuration.cut && fullDuration.samples.length === longSource.length);
const resampledLong = prepareImportedAudioChannel(longSource, 1000, 2000, 181.251);
check('Resampling preserves the full duration of a source longer than three minutes',
  !resampledLong.cut && Math.abs(resampledLong.samples.length / 2000 - 181.25) < 0.001);
const explicitCut = prepareImportedAudioChannel(longSource, 1000, 1000, 180);
check('The import helper still reports a cut when an explicit shorter limit is passed',
  explicitCut.cut && explicitCut.samples.length === 180_000);
let failures = 0;
function check(name: string, condition: boolean): void {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}
for (const length of [0, 1, 2, 3, 4, 5, 7, 48 * 1024]) {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length) & 255);
  check(`base64 round-trip for ${length} bytes`,
    Buffer.from(encodeAudioChunk(bytes), 'base64').equals(Buffer.from(bytes)));
}
check('audio chunk size is 48 KiB', NATIVE_AUDIO_CHUNK_BYTES === 48 * 1024);
check('Audio import has no fixed 150 MiB cap',
  NATIVE_AUDIO_MAX_BYTES === Number.MAX_SAFE_INTEGER);
check('progress updates are throttled to 512 KiB', NATIVE_AUDIO_PROGRESS_BYTES === 512 * 1024);
const studioImportSource = fs.readFileSync('src/studio/app.js', 'utf8');
check('Studio import uses memory-aware PCM preparation instead of unconditional channel copies',
  studioImportSource.includes('E.prepareImportedAudioChannel') &&
  !studioImportSource.includes('x = Float32Array.from(x);'));
check('Studio import releases compressed and decoded buffers before storing the track',
  studioImportSource.includes('file = null;') &&
  studioImportSource.includes('ab = null;') &&
  studioImportSource.includes('buf = null;'));
check('Studio no longer declares a three-minute project or recording constant',
  !studioImportSource.includes('MAXSEC') && studioImportSource.includes('MAX_PROJECT_SECONDS'));
check('Recording PCM collection is not capped at a fixed three-minute sample count',
  !studioImportSource.includes('MAXSEC * RATE') &&
  studioImportSource.includes('E.collectPcmChunks(r.chunks, r.total, startIdx, Number.MAX_SAFE_INTEGER)'));
check('Studio automation, clip movement and generated repeats have no 180-second ceiling',
  !studioImportSource.includes('0, 180') &&
  !studioImportSource.includes('180000') &&
  !studioImportSource.includes('MAXSEC'));
check('Studio import keeps the complete decoded source duration instead of the 180-second cap',
  studioImportSource.includes('buf.duration + 1 / sr') &&
  !studioImportSource.includes('RATE,\\n          MAXSEC'));
check('Studio track WAV export includes every clip sample without the analysis-duration cap',
  studioImportSource.includes('var frames = Math.min(Math.floor(rendered.play), rendered.L.length);') &&
  !studioImportSource.includes('rendered.L.length, MAXSEC * RATE'));
check('Studio WAV export switches to RF64 instead of rejecting RIFF-overflow sizes',
  studioImportSource.includes('var exportLayout = E.wav16Layout(frames, infoBytes);') &&
  studioImportSource.includes('var exportBytes = exportLayout.totalBytes;') &&
  !studioImportSource.includes('exportBytes > 0xffffffff'));
check('Imported studio clips retain their complete duration on the project timeline',
  studioImportSource.includes('var base = pitchedSamples / RATE;') &&
  studioImportSource.includes('return Math.ceil(m * 10) / 10;') &&
  !studioImportSource.includes('return Math.min(MAXSEC, Math.ceil(m * 10) / 10);'));
check('Pitch-shift duration scaling is no longer bounded by classic RIFF size',
  studioImportSource.includes('play = E.scalePlaybackLength(sourceLengthBeforePitch, playbackLengthBeforePitch, L.length, Number.MAX_SAFE_INTEGER)') &&
  !studioImportSource.includes('Math.floor(0xffffffff / 4)') &&
  !studioImportSource.includes('play = E.scalePlaybackLength(sourceLengthBeforePitch, playbackLengthBeforePitch, L.length, MAXSEC * RATE)'));
const trackImportSource = fs.readFileSync('src/track/app.js', 'utf8');
check('Track analysis prefers embedded title metadata and releases the source File',
  trackImportSource.includes("var metadataTitle = metadata && typeof metadata.title === 'string'") &&
  trackImportSource.includes("var fileName = metadataTitle || file.name || 'Трек';") &&
  trackImportSource.includes('file = null;'));
const studioTemplateSource = fs.readFileSync('src/studio/template.html', 'utf8');
check('Studio displays saved ARTIST and ALBUM beside the track name after project restore',
  studioImportSource.includes('var metadataLabel = [t.artist, t.album]') &&
  studioImportSource.includes("class: 'track-meta'") &&
  studioImportSource.includes('text: metadataLabel') &&
  studioImportSource.includes('trackIdentity,') &&
  studioImportSource.includes("h('span', { class: 'name', text: t.name })"));
check('Studio metadata line is optional and empty metadata keeps the compact legacy title',
  studioImportSource.includes(": h('span', { class: 'name', text: t.name });") &&
  studioImportSource.includes("typeof value === 'string' && value.trim()"));
check('Studio metadata is rendered as text and visually truncated on narrow screens',
  studioImportSource.includes('text: metadataLabel') &&
  studioImportSource.includes("'aria-label': 'Исполнитель и альбом: ' + metadataLabel") &&
  studioTemplateSource.includes('.track .track-meta { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'));
check('Only imported audio files expose the ARTIST/ALBUM editor',
  studioImportSource.includes("metadataButton = t.L && t.kind === 'file'") &&
  studioImportSource.includes("text: 'Теги'") && studioImportSource.includes('metadataButton,'));
check('Metadata editor has bounded, accessible artist and album inputs',
  studioImportSource.includes('maxLength: 120') &&
  studioImportSource.includes("'aria-label': 'Исполнитель'") &&
  studioImportSource.includes("'aria-label': 'Альбом'"));
check('Saving tags normalizes and autosaves both fields to the project',
  studioImportSource.includes('E.normalizeTrackMetadataField(artistInput.value)') &&
  studioImportSource.includes('E.normalizeTrackMetadataField(albumInput.value)') &&
  studioImportSource.includes('changed(true, t.id)'));
check('Cancel closes the metadata editor without writing track fields',
  studioImportSource.includes('onclick: function () { closeTrackMetadataEditor(true); }') &&
  studioImportSource.includes('function closeTrackMetadataEditor(restoreFocus)'));
check('Opening the metadata editor moves keyboard focus to the artist field',
  studioImportSource.includes('artistInput.focus()'));
check('Escape closes the metadata editor and restores focus to the tag button',
  studioImportSource.includes("metadataEditor.addEventListener('keydown'") &&
  studioImportSource.includes("if (ev.key === 'Escape')") &&
  studioImportSource.includes('closeTrackMetadataEditor(true)'));
check('Tag editor exposes its expanded state and controlled region accessibly',
  studioImportSource.includes("metadataButton.setAttribute('aria-controls', metadataEditorId)") &&
  studioImportSource.includes("metadataButton.setAttribute('aria-expanded', 'true')") &&
  studioImportSource.includes("id: metadataEditorId"));
check('Saving restores focus to the rebuilt tag button after the track rerenders',
  studioImportSource.includes("document.querySelector('[data-track-meta-id=\"' + savedTrackId + '\"]')") &&
  studioImportSource.includes('nextButton.focus()'));
check('Metadata editor controls expose a visible keyboard focus indicator',
  studioTemplateSource.includes('.track-meta-editor input:focus-visible') &&
  studioTemplateSource.includes('outline-offset:2px'));
check('Metadata editor styles remain responsive on narrow mobile screens',
  studioTemplateSource.includes('.track-meta-editor') &&
  studioTemplateSource.includes('@media (max-width:520px) { .track-meta-editor { grid-template-columns:1fr; }'));
const nativeImportSource = fs.readFileSync('src/lib/nativeAudioImport.ts', 'utf8');
const studioViewSource = fs.readFileSync('src/studio/StudioView.tsx', 'utf8');
check('Native project picker streams to EOF and has no 100 MiB cap',
  studioViewSource.includes('while (size === 0 || read < size)') &&
  !studioViewSource.includes('100 * 1024 * 1024'));
check('Studio project transfer serializes PCM to chunks instead of one large Base64 JSON string',
  studioImportSource.includes('function makeProjectJsonTransfer') &&
  studioImportSource.includes('function* appendAudioBase64') &&
  !studioImportSource.includes('rawBytes > 64*1024*1024'));
check('Project import has no fixed 110 MiB WebView text ceiling',
  !studioImportSource.includes('110 * 1024 * 1024'));
check('Studio and Track audio receivers use safe-integer accounting, not 150 MiB caps',
  studioImportSource.includes('var maxBytes = Number.MAX_SAFE_INTEGER') &&
  fs.readFileSync('src/track/app.js', 'utf8').includes('var maxBytes = Number.MAX_SAFE_INTEGER'));

const projectExportStart = studioImportSource.indexOf('  function projectAudioSources()');
const projectExportEnd = studioImportSource.indexOf('  async function exportProject()', projectExportStart);
const projectExportSource = projectExportStart >= 0 && projectExportEnd > projectExportStart
  ? studioImportSource.slice(projectExportStart, projectExportEnd)
  : '';
let makeProjectJsonTransfer: ((meta: unknown, exportedAt: string) => { size: number; chunks: Generator<Uint8Array> }) | null = null;
try {
  const pcmLeft = Float32Array.from({ length: 40000 }, (_, index) => Math.sin(index / 11) * 0.25);
  const pcmRight = Float32Array.from([0.125, -0.25, 0.5]);
  const sandbox: Record<string, unknown> = {
    S: { tracks: [
      { kind: 'file', sourceId: 11, L: pcmLeft, R: null },
      { kind: 'voice', sourceId: 12, L: pcmRight, R: pcmRight },
    ] },
    genKind: (track: { kind: string }) => ['inst', 'drums', 'sound'].includes(track.kind),
    audioSourceId: (track: { sourceId: number }) => track.sourceId,
    b64: (bytes: Uint8Array) => Buffer.from(bytes).toString('base64'),
    TextEncoder,
  };
  vm.runInNewContext(
    projectExportSource + '\nthis.makeProjectJsonTransfer = makeProjectJsonTransfer;',
    sandbox,
    { timeout: 1000 },
  );
  makeProjectJsonTransfer = sandbox.makeProjectJsonTransfer as typeof makeProjectJsonTransfer;
  if (!makeProjectJsonTransfer) throw new Error('Project serializer did not initialize.');
  const metadata = { v: 1, bpm: 120, tracks: [{ id: 1, name: 'Large session' }] };
  const transfer = makeProjectJsonTransfer(metadata, '2026-12-30T00:00:00.000Z');
  const chunks = Array.from(transfer.chunks);
  const bytes = Buffer.concat(chunks.map((part) => Buffer.from(part)));
  const serialized = bytes.toString('utf8');
  const parsed = JSON.parse(serialized) as {
    format: string;
    version: number;
    exportedAt: string;
    meta: unknown;
    audio: Record<string, { L: string; R: string | null }>;
  };
  const expectedLeft = Buffer.from(new Uint8Array(
    pcmLeft.buffer, pcmLeft.byteOffset, pcmLeft.byteLength,
  )).toString('base64');
  const expectedRight = Buffer.from(new Uint8Array(
    pcmRight.buffer, pcmRight.byteOffset, pcmRight.byteLength,
  )).toString('base64');
  check('Project JSON generator emits exact declared byte count and valid JSON',
    transfer.size === bytes.length && parsed.format === 'music-master-ai-studio-project' &&
    parsed.version === 2 && parsed.exportedAt === '2026-12-30T00:00:00.000Z');
  check('Project JSON generator preserves both PCM channels and mono sources',
    parsed.audio['11']?.L === expectedLeft && parsed.audio['11']?.R === null &&
    parsed.audio['12']?.L === expectedRight && parsed.audio['12']?.R === expectedRight);
  check('Project JSON generator sends full 96 KiB blocks and a bounded final block',
    chunks.length > 1 && chunks.slice(0, -1).every((part) => part.byteLength === 96 * 1024) &&
    chunks[chunks.length - 1].byteLength > 0 && chunks[chunks.length - 1].byteLength <= 96 * 1024);
} catch (error) {
  check('Project JSON generator serializes a large project correctly',
    false);
  console.error(error instanceof Error ? error.message : String(error));
}

check('native picker emits measured progress and final byte total',
  nativeImportSource.includes("t: 'aud-progress'") &&
  nativeImportSource.includes('NATIVE_AUDIO_PROGRESS_BYTES') &&
  nativeImportSource.includes('total: reportedSize'));
check('common audio extensions map to MIME types',
  getAudioMimeType('voice.MP3') === 'audio/mpeg' &&
  getAudioMimeType('session.wav') === 'audio/wav' &&
  getAudioMimeType('take.m4a') === 'audio/mp4' &&
  getAudioMimeType('bass.flac') === 'audio/flac');
check('unknown extensions use generic MIME type',
  getAudioMimeType('recording.unknown') === 'application/octet-stream');

const importSource = fs.readFileSync('src/lib/nativeAudioImport.ts', 'utf8');
check('zero/unknown picker size is allowed and the file is read to EOF',
  /const reportedSize = source\.size \?\? 0/.test(importSource) &&
  /while \(true\)/.test(importSource));
check('audio import reads bounded chunks and only guards integer overflow',
  /NATIVE_AUDIO_MAX_BYTES - read/.test(importSource) &&
  /remainingSafeBytes/.test(importSource) &&
  /Number\.isSafeInteger\(read\)/.test(importSource) &&
  !/150\s*\*\s*1024\s*\*\s*1024/.test(importSource));
check('native import collects bounded metadata while streaming and sends it with aud-end',
  importSource.includes('new AudioMetadataWindowCollector()') &&
  importSource.includes('metadataWindow.append(bytes)') &&
  /t: 'aud-end', id, i: index, size: read, metadata: metadataWindow\.parse\(name, read\)/.test(importSource));
check('Studio uses embedded title, artist and album metadata on audio import',
  studioImportSource.includes('metadataTitle') && studioImportSource.includes('metadataArtist') &&
  studioImportSource.includes('metadataAlbum') && studioImportSource.includes("(metadataAlbum ? ' · ' + metadataAlbum : '')") &&
  studioImportSource.includes('message.metadata') &&
  studioImportSource.includes('artist: metadataArtist || undefined, album: metadataAlbum || undefined'));
check('Studio persists ARTIST and ALBUM in both local metadata and .mmproj exports',
  (studioImportSource.match(/artist:t\.artist\|\|undefined,album:t\.album\|\|undefined/g) || []).length === 2);
check('Studio restores ARTIST and ALBUM from .mmproj and local IndexedDB metadata',
  (studioImportSource.match(/artist:m\.artist,album:m\.album/g) || []).length === 2);
check('Imported file and voice tracks expose an individual WAV export action',
  studioImportSource.includes("text: 'WAV'") &&
  studioImportSource.includes('onclick: function () { exportTrackWav(t); }'));
check('Individual WAV export serializes INFO tags and exact native transfer sizes',
  studioImportSource.includes('E.encodeWav16InfoChunks(stereo.L, stereo.R, RATE, chunkBytes, tags)') &&
  studioImportSource.includes('E.wavInfoChunkByteLength(tags)') &&
  studioImportSource.includes('var totalChunks = Math.ceil(totalBytes / chunkBytes);'));
check('Individual WAV export includes track gain, pan and time-shifted automation',
  studioImportSource.includes('gain: E.fromDb(track.gainDb)') &&
  studioImportSource.includes('pan: track.pan') &&
  studioImportSource.includes('shiftedAutomation(track.automation && track.automation.gain, startSec)') &&
  studioImportSource.includes('shiftedAutomation(track.automation && track.automation.pan, startSec)'));
check('Track uses embedded title and artist metadata on audio import',
  trackImportSource.includes('metadataTitle') && trackImportSource.includes('metadataArtist') &&
  trackImportSource.includes('metadataAlbum') && trackImportSource.includes("(metadataAlbum ? ' · ' + metadataAlbum : '')") &&
  trackImportSource.includes('message.metadata'));

class TestFile {
  name: string;
  type: string;
  bytes: Buffer;
  constructor(parts: Uint8Array[], name: string, options: { type?: string }) {
    this.name = name;
    this.type = options.type ?? '';
    this.bytes = Buffer.concat(parts.map((part) => Buffer.from(part)));
  }
}
function createReceiver(html: string, label: string) {
  const start = html.search(/window\.__nativeAudioReceive\s*=/);
  const end = html.indexOf('})();', start);
  if (start < 0 || end < 0) throw new Error(`${label}: native receiver not found in generated page`);
  const receiverSource = html.slice(start, end + 5);
  const statuses: Array<{ message: string; error: boolean }> = [];
  const loaded: Array<{ file: TestFile; metadata?: unknown }> = [];
  const context = {
    window: {} as { __nativeAudioReceive?: (message: unknown) => void },
    atob: (value: string) => Buffer.from(value, 'base64').toString('binary'),
    File: TestFile,
    loadFile: (file: TestFile, metadata?: unknown) => loaded.push({ file, metadata }),
    status: (message: string, error?: boolean) => statuses.push({ message, error: !!error }),
    setStatus: (message: string, error?: boolean) => statuses.push({ message, error: !!error }),
  };
  vm.runInNewContext(receiverSource, context, { timeout: 1000 });
  if (!context.window.__nativeAudioReceive) throw new Error(`${label}: receiver did not initialize`);
  return { send: context.window.__nativeAudioReceive, statuses, loaded };
}
function htmlFromGeneratedTs(path: string, exportName: string): string {
  const source = fs.readFileSync(path, 'utf8');
  const marker = `export const ${exportName} = `;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`Generated HTML export missing: ${path}`);
  const raw = source.slice(start + marker.length).trim();
  if (!raw.endsWith(';')) throw new Error(`Generated HTML export malformed: ${path}`);
  return JSON.parse(raw.slice(0, -1).trim()) as string;
}
const pages = [
  { label: 'Studio', html: fs.readFileSync('src/studio/studio.built.html', 'utf8') },
  { label: 'Track', html: htmlFromGeneratedTs('src/track/trackHtml.ts', 'TRACK_HTML') },
];
for (const page of pages) {
  const canceled = createReceiver(page.html, page.label);
  canceled.send({ t: 'aud-cancel', id: 'cancel-before-start' });
  check(`${page.label}: cancel is displayed before transfer starts`,
    canceled.statuses.some((s) => !s.error && s.message.includes('отменён')));

  const pickerError = createReceiver(page.html, page.label);
  pickerError.send({ t: 'aud-error', id: 'error-before-start', message: 'File picker failed' });
  check(`${page.label}: picker error is displayed before transfer starts`,
    pickerError.statuses.some((s) => s.error && s.message === 'File picker failed'));

  const receiver = createReceiver(page.html, page.label);
  const payload = Uint8Array.from([11, 22, 33, 44, 55]);
  receiver.send({ t: 'aud-start', id: 'valid', name: 'test.wav', mime: 'audio/wav', size: payload.length });
  receiver.send({ t: 'aud-chunk', id: 'valid', i: 0, b: encodeAudioChunk(payload.subarray(0, 2)) });
  receiver.send({ t: 'aud-progress', id: 'valid', size: 2, total: payload.length });
  receiver.send({ t: 'aud-chunk', id: 'valid', i: 1, b: encodeAudioChunk(payload.subarray(2)) });
  receiver.send({ t: 'aud-progress', id: 'valid', size: payload.length, total: payload.length });
  const fixtureMetadata = { codec: 'wav', title: 'Vocal take', artist: 'Music Master', album: 'Practice' };
  receiver.send({ t: 'aud-end', id: 'valid', i: 2, size: payload.length, metadata: fixtureMetadata });
  check(`${page.label}: ordered chunks reconstruct the original file`,
    receiver.loaded.length === 1 &&
    receiver.loaded[0].file.bytes.equals(Buffer.from(payload)) &&
    receiver.loaded[0].file.name === 'test.wav' &&
    receiver.loaded[0].file.type === 'audio/wav');
  check(`${page.label}: parsed metadata reaches the audio loader`,
    JSON.stringify(receiver.loaded[0]?.metadata) === JSON.stringify(fixtureMetadata));
  check(`${page.label}: known-size import displays percentage progress`,
    receiver.statuses.some((s) => s.message === 'Импорт аудио: 40%') &&
    receiver.statuses.some((s) => s.message === 'Импорт аудио: 100%'));

  const unknownSize = createReceiver(page.html, page.label);
  unknownSize.send({ t: 'aud-start', id: 'unknown-size', name: 'unknown.wav', mime: 'audio/wav', size: 0 });
  unknownSize.send({ t: 'aud-chunk', id: 'unknown-size', i: 0, b: encodeAudioChunk(payload.subarray(0, 3)) });
  unknownSize.send({ t: 'aud-progress', id: 'unknown-size', size: 3, total: 0 });
  unknownSize.send({ t: 'aud-chunk', id: 'unknown-size', i: 1, b: encodeAudioChunk(payload.subarray(3)) });
  unknownSize.send({ t: 'aud-end', id: 'unknown-size', i: 2, size: payload.length });
  check(`${page.label}: unknown picker size is accepted when final byte count matches`,
    unknownSize.loaded.length === 1 &&
    unknownSize.loaded[0].file.bytes.equals(Buffer.from(payload)));
  check(`${page.label}: unknown-size import displays transferred megabytes`,
    unknownSize.statuses.some((s) => s.message.includes('Импорт аудио: ') && s.message.includes('МБ')));

  const badProgress = createReceiver(page.html, page.label);
  badProgress.send({ t: 'aud-start', id: 'bad-progress', size: payload.length });
  badProgress.send({ t: 'aud-chunk', id: 'bad-progress', i: 0, b: encodeAudioChunk(payload.subarray(0, 2)) });
  badProgress.send({ t: 'aud-progress', id: 'bad-progress', size: 3, total: payload.length });
  check(`${page.label}: inconsistent progress byte counts are rejected`,
    badProgress.loaded.length === 0 &&
    badProgress.statuses.some((s) => s.error && s.message.includes('прогресс')));

  const empty = createReceiver(page.html, page.label);
  empty.send({ t: 'aud-start', id: 'empty', size: 0 });
  empty.send({ t: 'aud-end', id: 'empty', i: 0, size: 0 });
  check(`${page.label}: an empty file is rejected even when start size is unknown`,
    empty.loaded.length === 0 && empty.statuses.some((s) => s.error));

  const declaredMismatch = createReceiver(page.html, page.label);
  declaredMismatch.send({ t: 'aud-start', id: 'declared-mismatch', size: payload.length + 1 });
  declaredMismatch.send({ t: 'aud-chunk', id: 'declared-mismatch', i: 0, b: encodeAudioChunk(payload) });
  declaredMismatch.send({ t: 'aud-end', id: 'declared-mismatch', i: 1, size: payload.length });
  check(`${page.label}: a mismatch against a known declared size is rejected`,
    declaredMismatch.loaded.length === 0 && declaredMismatch.statuses.some((s) => s.error));

  const wrongOrder = createReceiver(page.html, page.label);
  wrongOrder.send({ t: 'aud-start', id: 'order', size: 4 });
  wrongOrder.send({ t: 'aud-chunk', id: 'order', i: 1, b: encodeAudioChunk(Uint8Array.from([1, 2])) });
  check(`${page.label}: out-of-order chunks are rejected`,
    wrongOrder.loaded.length === 0 && wrongOrder.statuses.some((s) => s.error));

  const incomplete = createReceiver(page.html, page.label);
  incomplete.send({ t: 'aud-start', id: 'short', size: 4 });
  incomplete.send({ t: 'aud-chunk', id: 'short', i: 0, b: encodeAudioChunk(Uint8Array.from([1, 2])) });
  incomplete.send({ t: 'aud-end', id: 'short', i: 1 });
  check(`${page.label}: incomplete files are rejected`,
    incomplete.loaded.length === 0 && incomplete.statuses.some((s) => s.error));

  const largeDeclaration = createReceiver(page.html, page.label);
  largeDeclaration.send({ t: 'aud-start', id: 'large', size: 150 * 1024 * 1024 + 1 });
  check(`${page.label}: a file slightly above 150 MiB is not rejected by a fixed cap`,
    largeDeclaration.loaded.length === 0 &&
    !largeDeclaration.statuses.some((s) => s.error) &&
    largeDeclaration.statuses.some((s) => s.message.includes('Подготовка')));

  const fractionalSize = createReceiver(page.html, page.label);
  fractionalSize.send({ t: 'aud-start', id: 'fractional', size: 1.5 });
  check(`${page.label}: non-integer declared file sizes are rejected`,
    fractionalSize.loaded.length === 0 && fractionalSize.statuses.some((s) => s.error));
}

for (const [path, eventToken] of [
  ['src/studio/app.js', `if (window.ReactNativeWebView) post({ t: 'aud-pick' })`],
  ['src/track/app.js', `JSON.stringify({ t: 'aud-pick' })`],
] as const) {
  const source = fs.readFileSync(path, 'utf8');
  check(`${path}: native picker event is wired`, source.includes(eventToken));
}
for (const path of ['src/studio/app.js', 'src/track/app.js']) {
  const sourceWithProgress = fs.readFileSync(path, 'utf8');
  check(`${path}: receiver handles progress events`, sourceWithProgress.includes("message.t === 'aud-progress'") && sourceWithProgress.includes('Импорт аудио: '));
  const source = fs.readFileSync(path, 'utf8');
  check(`${path}: browser file picker fallback remains available`, source.includes("$('file').click()"));
}
for (const path of ['src/studio/StudioView.tsx', 'src/track/TrackView.tsx']) {
  const source = fs.readFileSync(path, 'utf8');
  check(`${path}: React Native receives aud-pick messages`, source.includes('pickNativeAudioFile') && source.includes('aud-pick'));
}

if (failures > 0) {
  console.error(`Native audio import checks failed: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('All native audio import checks passed.');
}
