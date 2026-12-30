import { MAX_PROJECT_AUDIO_BYTES, MAX_PROJECT_FILE_BYTES, MAX_PROJECT_TRACKS, MIN_PROJECT_OFFSET_MS, normalizeTrackMetadataField, parseStudioProjectText, summarizeStudioProject } from '../src/studio/project-format';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (!condition) failures++;
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
function base64Float32(values: number[]): string {
  const floats = new Float32Array(values);
  const bytes = new Uint8Array(floats.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
const pcm = base64Float32([0.25, -0.5, 0]);
const baseTrack = {
  id: 1, kind: 'voice', name: 'Lead', gainDb: 0, pan: 0, mute: false, solo: false,
  offset: 0, params: null, fx: {}, automation: {}, repeats: 0, clean: false,
};
function documentWith(audio: unknown = { '1': { L: pcm, R: pcm } }, tracks: unknown[] = [baseTrack], meta: Record<string, unknown> = {}, version = 1) {
  return JSON.stringify({
    format: 'music-master-ai-studio-project', version,
    meta: { v: 1, bpm: 120, nextId: 2, latency: 15, metro: true, countIn: false, settings: {}, preset: 'std', tracks, ...meta },
    audio,
  });
}
function rejects(raw: string): boolean {
  try { parseStudioProjectText(raw); return false; } catch { return true; }
}
check('Ручное редактирование метаданных обрезает пробелы по краям',
  normalizeTrackMetadataField('  Artist Name  ') === 'Artist Name');
check('Ручное редактирование метаданных сохраняет пустые поля как undefined',
  normalizeTrackMetadataField('   ') === undefined && normalizeTrackMetadataField('') === undefined);
check('Ручное редактирование метаданных ограничивает поле 120 символами',
  normalizeTrackMetadataField('A'.repeat(140)) === 'A'.repeat(120));
check('Ручное редактирование игнорирует нестроковые значения',
  normalizeTrackMetadataField(null) === undefined && normalizeTrackMetadataField(42) === undefined);

const legacyVersion1Project = parseStudioProjectText(documentWith());
check('Совместимость: старые резервные копии версии 1 продолжают открываться',
  legacyVersion1Project.meta.tracks.length === 1);
check('Совместимость: проекты без ARTIST/ALBUM по-прежнему открываются без метаданных',
  legacyVersion1Project.meta.tracks[0].artist === undefined && legacyVersion1Project.meta.tracks[0].album === undefined);
const taggedProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [
  { ...baseTrack, artist: 'Music Master', album: 'Practice Session' },
], {}, 2));
check('Метаданные ARTIST и ALBUM проходят через парсер резервной копии',
  taggedProject.meta.tracks[0].artist === 'Music Master' && taggedProject.meta.tracks[0].album === 'Practice Session');
const boundedTagProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [
  { ...baseTrack, artist: 'A'.repeat(140), album: 'B'.repeat(140) },
], {}, 2));
check('ARTIST и ALBUM ограничиваются 120 символами при открытии проекта',
  boundedTagProject.meta.tracks[0].artist?.length === 120 && boundedTagProject.meta.tracks[0].album?.length === 120);
check('Повреждённые типы ARTIST/ALBUM отклоняются',
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [{ ...baseTrack, artist: 42 }], {}, 2)) &&
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [{ ...baseTrack, album: {} }], {}, 2)));
const version2Project = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [baseTrack], {}, 2));
check('Формат версии 2 принимается для проектов с общими исходниками',
  version2Project.meta.tracks.length === 1 && version2Project.meta.tracks[0].sourceId === 1);
check('Формат версии 2 сохраняет полную длину PCM',
  version2Project.meta.tracks[0].L?.length === 3);
check('Неизвестная версия 3 отклоняется явно',
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [baseTrack], {}, 3)));

const parsed = parseStudioProjectText(documentWith());
const summary = summarizeStudioProject(parsed.meta);
const longPcm = base64Float32(Array.from({ length: 4410 }, (_, index) => index / 4410));
const sharedProject = parseStudioProjectText(documentWith({ '1': { L: longPcm, R: null } }, [
  { ...baseTrack, id: 1, sourceId: 1, segmentStartSample: 0, segmentEndSample: 2205, trimStartSample: 0, trimEndSample: 2205 },
  { ...baseTrack, id: 2, sourceId: 1, segmentStartSample: 2205, segmentEndSample: 4410, trimStartSample: 2205, trimEndSample: 4410 },
], { nextId: 3 }));
const sharedSummary = summarizeStudioProject(sharedProject.meta);
check('Разрезанные клипы используют один исходный PCM-буфер',
  sharedProject.meta.tracks.length === 2 &&
  sharedProject.meta.tracks[0].L === sharedProject.meta.tracks[1].L);
check('Разрезанные клипы сохраняют собственные непересекающиеся сегменты',
  sharedProject.meta.tracks[0].segmentEndSample === sharedProject.meta.tracks[1].segmentStartSample &&
  sharedProject.meta.tracks[0].trimEndSample === 2205 &&
  sharedProject.meta.tracks[1].trimStartSample === 2205);
check('Предпросмотр считает общий исходник только один раз',
  sharedSummary.audioTrackCount === 2 && sharedSummary.audioBytes === 4410 * 4);
check('Общие аудиосегменты сохраняют единый sourceId',
  sharedProject.meta.tracks[0].sourceId === 1 && sharedProject.meta.tracks[1].sourceId === 1);
const highSourceIdProject = parseStudioProjectText(documentWith({ '99': { L: longPcm, R: null } }, [
  { ...baseTrack, id: 1, sourceId: 99, segmentStartSample: 0, segmentEndSample: 4410, trimStartSample: 0, trimEndSample: 4410 },
], { nextId: 2 }));
check('Следующий ID учитывает исходники, даже если исходный клип уже удалён',
  highSourceIdProject.meta.nextId === 100);
check('Общий исходник можно хранить одним ключом .mmproj независимо от ID клипов',
  sharedProject.meta.tracks.every(track => track.sourceId === 1));

const trimmedProject = parseStudioProjectText(documentWith({ '1': { L: longPcm, R: longPcm } }, [
  { ...baseTrack, trimStartSample: 441, trimEndSample: 2205 },
]));
check('Неразрушающая обрезка: .mmproj сохраняет начало и конец в сэмплах',
  trimmedProject.meta.tracks[0].trimStartSample === 441 &&
  trimmedProject.meta.tracks[0].trimEndSample === 2205);
check('Неразрушающая обрезка: исходный PCM остаётся полной длины',
  trimmedProject.meta.tracks[0].L?.length === 4410);
check('Неразрушающая обрезка: предпросмотр учитывает видимую длительность',
  summarizeStudioProject(trimmedProject.meta).audioDurationSeconds === 0.05);
check('Старый .mmproj без метаданных обрезки открывает весь исходный файл',
  parsed.meta.tracks[0].trimStartSample === 0 && parsed.meta.tracks[0].trimEndSample === 3);
const tinyFullRegion = parseStudioProjectText(documentWith({ '1': { L: pcm, R: null } }, [
  { ...baseTrack, trimStartSample: 0, trimEndSample: 3 },
]));
check('Совместимость: полный исходник короче 20 мс можно сохранить без обрезки',
  tinyFullRegion.meta.tracks[0].trimStartSample === 0 &&
  tinyFullRegion.meta.tracks[0].trimEndSample === 3);
const tinySegmentProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: null } }, [
  { ...baseTrack, sourceId: 1, segmentStartSample: 0, segmentEndSample: 3, trimStartSample: 0, trimEndSample: 3 },
]));
check('Совместимость: короткий полный сегмент с новыми метаданными сохраняется',
  tinySegmentProject.meta.tracks[0].segmentStartSample === 0 &&
  tinySegmentProject.meta.tracks[0].segmentEndSample === 3);
check('Отклоняет нецелочисленную границу обрезки',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 1.5, trimEndSample: 2205 }])));
check('Отклоняет границу за длиной исходного PCM',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 0, trimEndSample: 4411 }])));
check('Отклоняет выделенную область короче 20 мс',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 0, trimEndSample: 400 }])));
check('Отклоняет перевёрнутые границы выделения',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 3000, trimEndSample: 2000 }])));
check('Отклоняет границу сегмента за длиной исходного PCM',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, segmentStartSample: 0, segmentEndSample: 4411 }])));
check('Отклоняет выделение за пределами сегмента',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, segmentStartSample: 1000, segmentEndSample: 3000, trimStartSample: 900, trimEndSample: 2000 }])));


check('Предпросмотр считает число дорожек', summary.trackCount === 1);
check('Предпросмотр считает размер PCM', summary.audioBytes === 24);
check('Предпросмотр учитывает длительность аудиодорожки', summary.audioDurationSeconds > 0 && summary.audioDurationSeconds < 1);
check('Предпросмотр считает аудиодорожки', summary.audioTrackCount === 1);
check('Предпросмотр различает типы дорожек', summary.counts.voice === 1 && summary.counts.file === 0);

check('Открывает корректный стерео-проект', parsed.meta.tracks.length === 1 && parsed.meta.bpm === 120);
check('Старые проекты без настроек Fade восстанавливаются без изменений',
  parsed.meta.tracks[0].fadeInMs === 0 && parsed.meta.tracks[0].fadeOutMs === 0);
const fadedProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [
  { ...baseTrack, fadeInMs: 120, fadeOutMs: 240 },
]));
check('Экспортированный Fade сохраняется в резервной копии и восстанавливается',
  fadedProject.meta.tracks[0].fadeInMs === 120 && fadedProject.meta.tracks[0].fadeOutMs === 240);
check('Импорт отклоняет отрицательную длительность Fade',
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [{ ...baseTrack, fadeInMs: -1 }])));
check('Импорт отклоняет Fade выше безопасного лимита 3000 мс',
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [{ ...baseTrack, fadeOutMs: 3001 }])));
const beyondThreeMinutesProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [
  { ...baseTrack, offset: 181_000 },
]));
check('Резервная копия принимает дорожку с позицией позже трёх минут',
  beyondThreeMinutesProject.meta.tracks[0].offset === 181_000);
const negativeOffsetProject = parseStudioProjectText(documentWith({ '1': { L: pcm, R: pcm } }, [
  { ...baseTrack, offset: MIN_PROJECT_OFFSET_MS },
]));
check('Восстанавливает допустимый отрицательный сдвиг дорожки −2000 мс',
  negativeOffsetProject.meta.tracks[0].offset === -2000);
check('Отклоняет сдвиг за пределами ползунка студии',
  rejects(documentWith({ '1': { L: pcm, R: pcm } }, [
    { ...baseTrack, offset: MIN_PROJECT_OFFSET_MS - 1 },
  ])));
check('Восстанавливает точные PCM-отсчёты слева', parsed.meta.tracks[0].L?.[0] === 0.25 && parsed.meta.tracks[0].L?.[1] === -0.5);
check('Восстанавливает правый PCM-канал', parsed.meta.tracks[0].R?.length === 3 && parsed.meta.tracks[0].R?.[2] === 0);
check('Выставляет nextId выше максимального ID', parsed.meta.nextId === 2);
check('Поддерживает сгенерированные дорожки без PCM', parseStudioProjectText(documentWith({}, [
  { ...baseTrack, kind: 'inst', params: { inst: 'piano', n: 1 }, id: 7 },
])).meta.tracks[0].kind === 'inst');
check('Отклоняет неподдерживаемый формат', rejects(documentWith(undefined, [baseTrack], { bpm: 120 } ).replace('music-master-ai-studio-project', 'other-project')));
check('Отклоняет некорректный BPM', rejects(documentWith({ '1': { L: pcm, R: pcm } }, [baseTrack], { bpm: 999 })));
check('Отклоняет повторяющиеся ID', rejects(documentWith({ '1': { L: pcm, R: pcm } }, [baseTrack, { ...baseTrack, id: 1 }])));
check('Отклоняет дорожку без аудио', rejects(documentWith({}, [baseTrack])));
check('Отклоняет повреждённый Base64', rejects(documentWith({ '1': { L: '***?', R: null } }, [baseTrack])));
check('Отклоняет несовпадающую длину L/R', rejects(documentWith({ '1': { L: pcm, R: base64Float32([0]) } }, [baseTrack])));
check('Отклоняет PCM с NaN', rejects(documentWith({ '1': { L: base64Float32([Number.NaN]), R: null } }, [baseTrack])));
check('Файл проекта не имеет фиксированного 350 MiB предела', MAX_PROJECT_FILE_BYTES === Number.MAX_SAFE_INTEGER);
check('Исходные PCM-данные не имеют фиксированного 256 MiB предела', MAX_PROJECT_AUDIO_BYTES === Number.MAX_SAFE_INTEGER);
check('Лимит дорожек не допускает неограниченный импорт', MAX_PROJECT_TRACKS === 64);

console.log(failures ? `\\nПровалено проверок .mmproj: ${failures}` : '\\nВсе проверки .mmproj пройдены');
process.exit(failures ? 1 : 0);
