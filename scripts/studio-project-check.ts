import { MAX_PROJECT_AUDIO_BYTES, MAX_PROJECT_FILE_BYTES, MAX_PROJECT_TRACKS, MIN_PROJECT_OFFSET_MS, parseStudioProjectText, summarizeStudioProject } from '../src/studio/project-format';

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
function documentWith(audio: unknown = { '1': { L: pcm, R: pcm } }, tracks: unknown[] = [baseTrack], meta: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: 'music-master-ai-studio-project', version: 1,
    meta: { v: 1, bpm: 120, nextId: 2, latency: 15, metro: true, countIn: false, settings: {}, preset: 'std', tracks, ...meta },
    audio,
  });
}
function rejects(raw: string): boolean {
  try { parseStudioProjectText(raw); return false; } catch { return true; }
}

const parsed = parseStudioProjectText(documentWith());
const summary = summarizeStudioProject(parsed.meta);
const longPcm = base64Float32(Array.from({ length: 4410 }, (_, index) => index / 4410));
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
check('Отклоняет нецелочисленную границу обрезки',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 1.5, trimEndSample: 2205 }])));
check('Отклоняет границу за длиной исходного PCM',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 0, trimEndSample: 4411 }])));
check('Отклоняет выделенную область короче 20 мс',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 0, trimEndSample: 400 }])));
check('Отклоняет перевёрнутые границы выделения',
  rejects(documentWith({ '1': { L: longPcm, R: null } }, [{ ...baseTrack, trimStartSample: 3000, trimEndSample: 2000 }])));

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
check('Лимит файла оставляет место для Base64 над 64 МБ PCM', MAX_PROJECT_FILE_BYTES > MAX_PROJECT_AUDIO_BYTES);
check('Лимит дорожек не допускает неограниченный импорт', MAX_PROJECT_TRACKS === 64);

console.log(failures ? `\\nПровалено проверок .mmproj: ${failures}` : '\\nВсе проверки .mmproj пройдены');
process.exit(failures ? 1 : 0);
