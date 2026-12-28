# Stage 57 — ручное редактирование метаданных аудиодорожки

## Выполнено
- Для импортированных аудиофайлов добавлена кнопка «Теги» в заголовке дорожки.
- Редактор открывает два поля: исполнитель (ARTIST) и альбом (ALBUM); оба ограничены 120 символами.
- «Сохранить» очищает внешние пробелы, нормализует пустые значения и вызывает штатное автосохранение проекта.
- «Отмена» закрывает редактор без изменения объекта дорожки.
- Данные остаются в локальном проекте/резервной копии `.mmproj`; сам исходный аудиофайл не переписывается.
- Добавлены unit-тесты нормализации и source-level регрессии редактора.

## Проверки
```bash
node --check src/studio/app.js
npm run typecheck
npx esbuild scripts/studio-project-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/studio-project-check.js
node /tmp/studio-project-check.js
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
node scripts/build-studio.js
```

## Границы этапа
- Редактор меняет только метаданные локального проекта. Теги внутри исходного MP3/WAV/FLAC не перезаписываются.
- Не меняются PCM, транспорт импорта, DSP и формат аудиоданных.
- Нужна проверка CI, APK и Android emulator smoke после коммита.
