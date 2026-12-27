# Stage 54 — отображение названия альбома при импорте

## Выполнено
- Studio и Track теперь отображают три основных текстовых поля аудиотега: TITLE (имя файла/дорожки), ARTIST и ALBUM.
- Значения ARTIST и ALBUM ограничены 120 символами в UI; отсутствующие или пустые поля не добавляют разделители.
- Потоковый формат импорта и audio payload не изменяются; данные метаданных приходят в том же сообщении `aud-end`.
- Добавлены source-level регрессии для обоих экранов, что album field читается и попадает в статус после загрузки.

## Проверки
```bash
node scripts/build-studio.js
node scripts/build-track.js
npm run typecheck
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
```

## Ограничения
- Текстовые сведения показываются в статусе импорта; сохранение отдельных полей artist/album в проектный файл ещё не реализовано.
