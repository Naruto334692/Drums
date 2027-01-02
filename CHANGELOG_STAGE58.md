# Stage 58 — клавиатурная доступность редактора ARTIST/ALBUM

## Выполнено
- При открытии редактора фокус автоматически переводится в поле исполнителя.
- Клавиша Escape закрывает редактор без сохранения и возвращает фокус на кнопку «Теги».
- Отмена возвращает фокус на кнопку дорожки; после сохранения фокус восстанавливается на заново отрисованной кнопке той же дорожки.
- Кнопка раскрытия синхронизирует `aria-expanded` и `aria-controls`, а область редактора имеет стабильный уникальный ID.
- Добавлен видимый `:focus-visible` индикатор для полей и кнопок редактора.
- Добавлены source-level регрессии для управления фокусом и доступности.

## Проверки
```bash
node --check src/studio/app.js
npm run typecheck
npx esbuild scripts/native-audio-import-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/native-audio-import-check.js
node /tmp/native-audio-import-check.js
node scripts/build-studio.js
```

## Границы этапа
- Не меняются значения ARTIST/ALBUM, IndexedDB, формат `.mmproj`, PCM, импортный протокол и DSP.
- Требуются CI, APK и Android emulator smoke после отправки коммита.
