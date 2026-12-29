# Stage 66 — Android keyboard smoke touch targeting

## Причина Stage65 FAIL
- APK job завершился SUCCESS, но Android API 35 smoke test остановился на C♯4.
- C4 подтвердил note-on/note-off; при C♯4 accessibility selected=false и active_voices=0.
- Отчёт показал, что автоматизация касалась верхнего пустого padding родительской кнопки, а не фактической области подписи ноты: matched_bounds=[502,1693][578,1746], tap_bounds=[379,1651][703,1850], touch_y=1682.
- Старый запас системной gesture-зоны составлял 12% высоты экрана (230 px на AVD 1920 px), из-за чего точка касания прижималась к верхней границе родительской кнопки.

## Исправление
- Уменьшен консервативный запас до max(120 px, 6% высоты экрана).
- Координата касания теперь выбирается по центру фактического accessibility-узла подписи клавиши, если он находится внутри кликабельного родителя.
- Если подпись не помещается в родительский bounds, сохраняется fallback на центр родителя с безопасным ограничением по Y.
- Исправлено regex-выражение разбора bounds для matched label.

## Проверка
- Локально: `python3 -m py_compile scripts/android-emulator-audio-smoke.py`.
- Геометрия из Stage65: C♯4 label center = (540, 1719); новая безопасная граница при 1920 px и 6% margin = 1800 px, поэтому точка остаётся внутри кликабельной кнопки и выше gesture guard.
- Окончательная приёмка только после GitHub Actions: APK job SUCCESS, 12/12 note-on, 12/12 note-off, 0 зависших голосов, без FATAL EXCEPTION/ANR.
- Физический Android и акустическая задержка динамика этим эмуляторным тестом не подтверждаются.

## Повторная диагностика Stage66 (29.12.2026)
- Run #52578057063: APK job завершился SUCCESS, APK и ZIP исходников созданы и загружены; полный workflow завершился FAILURE только на Android emulator smoke.
- Эмулятор подтвердил C4: selected=true, active_voices=1; после отпускания selected=false, active_voices=0.
- На C♯4 тест касался точки (540,1719), которая совпадает с видимым положением центрального системного gesture indicator на скриншоте `android-emulator-key-press.png`. Клавиша не получила note-on; при этом Oboe продолжал работать: callback_count=3525, processed_frames=1745984, silence_frames=0, callback_failures=0, stream_errors=0, xrun count=0. Это указывает на проблему маршрута касания/оверлея, а не доказывает неисправность синтезатора.
- Commit `14a08fdfeedceb0748cf147d7736683f2850a0e7`: X остаётся привязан к центру подписи ноты, Y переносится в безопасный центр кликабельной кнопки, ниже системного gesture indicator и выше нижней системной зоны.
- Повторная приёмка обязательна: 12/12 note-on, 12/12 note-off, 0 зависших голосов. Пока это изменение не подтверждено новым CI.


## Исправление позиционирования касания по C♯4 (29.12.2026)
- Run #52590711460 (commit `2e51e3249c911bb0feb2d01680e01a958b7c3d35`): Release APK job завершился SUCCESS, Android emulator smoke завершился FAILURE на C♯4.
- Отчёт подтвердил C4 note-on/note-off (selected=true / active_voices=1, затем selected=false / active_voices=0). Для C♯4 координата была `(540,1750)` — центр родительской кнопки, тогда как подпись находилась в `[502,1693][578,1746]`; на скриншоте системный gesture indicator пересекал подпись. `selected=false`, active_voices=0 во всех пяти наблюдениях. Это сбой доставки UI-касания, а не доказанный дефект синтезатора.
- Oboe на эмуляторе работал: 48 kHz, callback_count=3472, processed_frames=1719360, silence_frames=0, callback_failures=0, stream_errors=0, latency estimate 108.0 ms, xrun=0; AudioFlinger underruns=0. Измерение относится к виртуальному аудиотракту.
- В `scripts/android-emulator-audio-smoke.py` точка касания теперь выбирается по центру подписи ноты. Если подпись оказывается внутри системной gesture-зоны, тест прокручивает страницу небольшими шагами и повторно проверяет её положение; пустой верхний padding кнопки больше не считается безопасной целью. Gesture guard возвращён к 12% высоты экрана.
- Локальная приёмка этого изменения: `python3 -m py_compile scripts/android-emulator-audio-smoke.py` и геометрические тесты безопасной точки. Результат нового GitHub Actions прогона ещё ожидается; 12/12 клавиш пока не подтверждены.


## Регрессионное исправление границ клавиши в Android smoke-test (29.12.2026)
- При статическом разборе изменения коммита `563adb0fe72ec2aafcb9ed164619e08242bc756a` обнаружено, что вложенная функция `tap_bounds_are_safe()` обращалась к `x1/x2` до присваивания координат текущей клавиши.
- Это могло вызвать `UnboundLocalError` перед первой проверкой note-on, независимо от исправленного положения C♯4.
- Commit `0b371f58f0c010fdf11b6889b03483905d423baf` исправляет область видимости: границы `left/right` теперь читаются непосредственно из `candidate["tap_bounds"]`; проверка центра метки использует эти локальные значения.
- Следующий CI должен пройти `py_compile`, затем Android Oboe smoke. Приёмка остаётся неизменной: 12/12 note-on, 12/12 note-off, 0 зависших голосов. Результат ещё не подтверждён.

## Run #487 — C♯4 hit-target regression (29.12.2026)
- Release APK job завершился SUCCESS; GitHub artifacts: `music-master-apk` (26,512,363 bytes) и `music-master-source` (1,191,415 bytes).
- Android API 35 загрузился; `py_compile` прошёл. В smoke-test C4 подтвердил note-on/note-off, но C♯4 не включила голос; тест остановился до остальных 11 клавиш.
- По отчёту Run #487: Oboe 48 kHz, фактический буфер 1,920 кадров / 40 ms, latency estimate 110.8 ms, xrun=0, callback_failures=0, stream_errors=0, silence_frames=0. Это не доказывает ошибку DSP; проблема остаётся в доставке касания или UI-состоянии C♯4.
- Новый коммит `e50675c496b5b9e9088d5f75bedb5f21d4723228`: после прокрутки тест проверяет безопасность центра кликабельного родителя и использует именно его центр вместо центра TextView подписи. В JSON диагностики добавлено `tap_strategy=clickable_parent_center`.
- Следующая приёмка: `py_compile`, затем Android API 35 smoke на 12/12 note-on и 12/12 note-off, без зависших голосов. Пока результат не подтверждён.

## Run #489 — диагностика доставки касания в обработчик клавиши (29.12.2026)
- APK job завершился SUCCESS (67/67 шагов); Android API 35 smoke завершился FAILURE на C♯4.
- Отчёт: C4 note-on/note-off PASS; C♯4 пять раз selected=false / active_voices=0 при координате касания (541,1507), внутри accessibility-кнопки `[379,1408][703,1607]`. Отклонение от системной навигации исключено геометрически.
- Oboe: callback_count=3754, processed_frames=1889280, silence_frames=0, callback_failures=0, stream_errors=0; AudioFlinger parsed xrun=1; оценка latency 128.2 ms. Показания относятся к Android API 35 emulator.
- Сборка прошла все проверки, включая native C++/DSP, WAV уроки, fallback, minute soak и Android package; итоговый workflow FAILURE только из-за emulator smoke. npm audit review и двухчасовой soak пропущены.
- Коммит `ac83ee6a5b6ca5f7c8eb4e6519472414bebc7f6d`: в smoke mode добавлена видимая/accessible диагностика `Последнее касание клавиши`, обновляемая в самом начале `noteOn()`. Следующий прогон покажет, дошло ли касание C♯4 до JS-обработчика или потерялось на уровне React Native hit testing.
- Это диагностическое изменение, а не исправление подтверждённой причины. Приёмка 12/12 остаётся невыполненной.
