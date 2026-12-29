# Stage 64 — адаптивная настройка буфера Oboe

## Изменения
- Подключён штатный `oboe::LatencyTuner` для output stream только при фактически выбранном AAudio и поддержке `getXRunCount()`.
- Тюнер создаётся после открытия потока и до `requestStart()`; его lifetime ограничен lifetime потока.
- Тюнер вызывается из конца `onAudioReady()`, как рекомендует Oboe. Он повышает размер буфера при xruns, начиная с минимального размера в два burst и ограничивая рост capacity.
- После настройки перечитывается фактический `getBufferSizeInFrames()`; именно этот размер публикуется через `bufferFrames`.
- Для OpenSL ES / API без xrun поддержки тюнер не создаётся; UI показывает, что адаптация недоступна, без ложного обещания.
- Добавлена fail-safe диагностика `bufferTunerAvailable`; старые/неполные native bridges по-прежнему дают null вместо падения.
- Расширен emulator smoke report: он фиксирует доступность адаптивного тюнера рядом с уже существующими буферными параметрами.

## Проверки CI
- `native-audio-diagnostics-check.ts`: диагностика nullable, legacy compatibility, обработка исключения tuner metadata.
- `native-audio-diagnostics-check.js`: проверка условий AAudio/xrun, жизненного цикла LatencyTuner и callback helper.
- Android Gradle APK build: проверка реальной компиляции C++/TurboModule.
- Android API 35 x86_64 emulator smoke: Oboe stream + 12 клавиш; report дополняет tuner availability.

## Ограничения
- Изменяется только стратегия buffer tuning и диагностическое отображение; синтез, PCM, голосовые очереди и DSP не меняются.
- Oboe LatencyTuner на этом этапе активен только на AAudio с доступным xrun counter; OpenSL ES остаётся без автоматического tuning.
- Успешный emulator smoke не измеряет end-to-end акустическую задержку и не заменяет тест на реальном Android-устройстве.
- Bluetooth, физический loopback, несколько SoC и iOS AudioUnit пока не тестировались.
