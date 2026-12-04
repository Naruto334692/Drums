# Stage 52 — Парсинг метаданных музыкальных файлов

## Выполнено

- Добавлен независимый TypeScript-парсер метаданных MP3, WAV и FLAC без сторонних библиотек и без декодирования PCM.
- MP3: ID3v2.2/2.3/2.4 текстовые кадры TITLE/ARTIST/ALBUM, ID3v1 как резервный источник, MPEG Layer III параметры, Xing/Info длительность по frame count и оценка CBR длительности.
- WAV: RIFF/WAVE, fmt, data и LIST/INFO; частота дискретизации, каналы, глубина, длительность PCM по размеру data/byteRate.
- FLAC: STREAMINFO, Vorbis Comments, частота, каналы, bit depth и длительность по total samples.
- Добавлен UTF-8 декодер для текстовых тегов, включая кириллицу; парсер ограничивает анализируемый префикс 4 MiB.
- Реализованы fallback названия по имени файла и безопасные предупреждения для повреждённых/обрезанных метаданных.
- Добавлены синтетические проверки каждого формата.
- GitHub Actions запускает новый audio metadata check перед Android prebuild.

## Точные файлы

- `src/lib/audioMetadata.ts`
- `scripts/audio-metadata-check.ts`
- `.github/workflows/build-apk.yml`

## Проверка

```bash
npx esbuild scripts/audio-metadata-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/audio-metadata-check.js
node /tmp/audio-metadata-check.js
npm run typecheck
```

## Ограничения

Этот этап добавляет и проверяет чистый парсер, но пока не подключает его к системному файловому импорту/экрану библиотеки. Чтение ограниченного head/tail окна из Expo File и сохранение метаданных в локальную библиотеку — следующий шаг. MP3 duration без Xing/Info помечается как оценочная.