# Stage 51 — Надёжный импорт аудио с неизвестной длиной

## Изменения

- Исправлен сценарий Document Picker, который возвращает размер файла как 0 или неизвестный.
- Импортёр читает файл порциями до EOF вместо использования метаданных размера как условия завершения.
- Лимит 150 MiB проверяется по фактически прочитанным байтам; на границе запрашивается дополнительный байт для выявления превышения.
- Если поставщик сообщает размер, фактическое количество прочитанных байтов сверяется с ним.
- Сообщение aud-end содержит измеренный итоговый размер.
- WebView-приёмники Studio и Track принимают неизвестный размер на старте, но требуют положительный подтверждённый размер на завершении.
- Сохранены проверки порядка чанков, фактического размера, максимального объёма и несовпадения известного размера.
- Пересобраны встроенные страницы Studio и Track.
- GitHub Actions теперь запускает полный Android pipeline для pull request; публикация APK в Releases пропускается для pull request.

## Команды проверки

```bash
npm ci
node scripts/build-studio.js
node scripts/build-track.js
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
npm run typecheck
```

## Сборка

GitHub Actions собирает Android APK для pull request и сохраняет его как artifact. Публикация в Releases включена для push в main/master и ручного запуска, но не для pull request.

## Ограничения

Локальные npm, TypeScript, Android Gradle и физические тесты в среде разработки не запускались. Итоговый статус следует проверять в GitHub Actions для этого pull request.