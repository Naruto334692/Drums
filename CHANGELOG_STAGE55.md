# Stage 55 — сохранение метаданных аудиодорожек

## Выполнено
- Импортированные ARTIST и ALBUM теперь входят в объект аудиодорожки.
- Оба поля сохраняются в локальной метаинформации IndexedDB при автосохранении и восстановлении проекта.
- Оба поля включаются в резервную копию `.mmproj` и восстанавливаются при её открытии.
- Парсер `.mmproj` поддерживает старые проекты без новых полей; новые строки нормализуются, пустые значения пропускаются, длина ограничена 120 символами.
- Добавлены проверки round-trip, обратной совместимости, ограничения длины и отклонения неправильных типов.

## Проверки
```bash
node scripts/build-studio.js
npm run typecheck
npx esbuild scripts/studio-project-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/studio-project-check.js
node /tmp/studio-project-check.js
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
```

## Границы этапа
- Изменяется только метаинформация дорожки; PCM, транспорт аудиофайлов, DSP и формат аудиоданных не меняются.
- Физическое устройство не проверялось этим этапом; после отправки коммита требуется CI и повторная APK-сборка.
