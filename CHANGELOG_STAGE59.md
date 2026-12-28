# Stage 59 — отдельный WAV-экспорт аудиодорожки с тегами

## Выполнено
- В заголовках импортированных файлов и записей голоса появилась кнопка WAV.
- Экспортирует только выбранную дорожку, без соседних инструментов и других дорожек проекта.
- Применяет FX/очистку/фейды, текущую громкость и панораму, а также gain/pan automation дорожки.
- Вставляет RIFF LIST/INFO: INAM (название), IART (исполнитель), IPRD (альбом); текст ограничен 120 символами, NUL-символы безопасно заменяются.
- Сохраняет потоковую передачу с фиксированными 96-КБ частями для нативного моста; обычный экспорт микса/мастера не меняется.
- Добавлены проверки RIFF размеров, UTF-8 тегов, размеров частей и source-level проверки кнопки/параметров экспорта.

## Проверки
```bash
node --check src/studio/app.js
npm run typecheck
npx esbuild scripts/studio-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/studio-check.js
node /tmp/studio-check.js
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
node scripts/build-studio.js
```

## Границы этапа
- Теги добавляются к экспортируемому WAV; исходный MP3/WAV/FLAC и исходники аудио не изменяются.
- Экспорт доступен для импортированных аудиофайлов и записей голоса.
- Требуются CI, APK и Android emulator smoke после коммита.
