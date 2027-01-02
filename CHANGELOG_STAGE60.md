# Stage 60 — корректный UTF-8 round-trip для тегов WAV

## Выполнено
- Исправлено чтение RIFF/LIST/INFO в `src/lib/audioMetadata.ts`: кириллические TITLE, ARTIST и ALBUM из экспортированных WAV теперь декодируются как UTF-8.
- Перед декодированием проверяется целостность UTF-8 последовательностей, включая overlong-кодировки, суррогаты и значения за пределами Unicode.
- Для старых WAV с однобайтовыми тегами сохранён fallback к прежнему чтению байтов без перекодирования.
- Добавлены тесты повторного импорта русскоязычных тегов и совместимости со старым однобайтовым ARTIST.
- PCM, RIFF-структура, аудиотранспорт, Oboe и DSP не менялись.

## Проверки
- `npm run typecheck`
- `node scripts/build-studio.js`
- `npx esbuild scripts/audio-metadata-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/audio-metadata-check.js && node /tmp/audio-metadata-check.js`
- GitHub Actions: полная сборка APK, проверка ZIP и Android Emulator Oboe smoke.

## Границы этапа
- Исправление относится к чтению метаданных RIFF/INFO; оно не меняет PCM и не гарантирует поддержку всех нестандартных кодировок WAV из сторонних программ.
- Физический телефон, Bluetooth и фактическая акустическая задержка не проверяются эмулятором.
