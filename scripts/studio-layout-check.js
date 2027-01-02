const fs = require('node:fs');
const template = fs.readFileSync('src/studio/template.html', 'utf8');
const generatedSource = fs.readFileSync('src/studio/studioHtml.ts', 'utf8');
const workflow = fs.readFileSync('.github/workflows/build-apk.yml', 'utf8');
const app = fs.readFileSync('src/studio/app.js', 'utf8');
const audio = fs.readFileSync('src/music/audio.ts', 'utf8');
const projectFormat = fs.readFileSync('src/studio/project-format.ts', 'utf8');
const dspSource = fs.readFileSync('src/studio/dsp.ts', 'utf8');
const layoutProjectFormatCheck = projectFormat.includes('trimStartSample') && projectFormat.includes('trimEndSample') && projectFormat.includes('hasTrimMetadata');
const marker = 'export const STUDIO_HTML = ';
const at = generatedSource.indexOf(marker);
if (at < 0) throw new Error('Встроенная страница студии не найдена.');
const html = JSON.parse(generatedSource.slice(at + marker.length).trim().replace(/;$/, ''));
const checks = [
  ['Навигация DAW присутствует в исходном шаблоне', template.includes('class="daw-nav"')],
  ['Навигация DAW присутствует во встроенной странице', html.includes('class="daw-nav"')],
  ['Playlist связан с рабочей областью дорожек', template.includes('id="playlist"') && html.includes('id="playlist"')],
  ['Browser связан с инструментами и звуками', template.includes('id="browser"') && html.includes('id="browser"')],
  ['Mixer связан с мастер-шиной', template.includes('id="mixer"') && html.includes('id="mixer"')],
  ['Кнопка Step Sequencer доступна в Browser', template.includes('data-add="rack"') && html.includes('data-add="rack"')],
  ['Кнопка Piano Roll доступна в Browser', template.includes('data-add="piano"') && html.includes('data-add="piano"')],
  ['Piano Roll содержит сетку нот, velocity и выбор длины', template.includes('.piano-cell') && template.includes('.piano-inspector') && app.includes('function renderPianoPanel')],
  ['Piano Roll создаёт обычную сохраняемую звуковую дорожку', app.includes("sound: 'pianoRoll'") && app.includes('E.renderPianoRoll') && app.includes('function commitPianoPanel')],
  ['Piano Roll поддерживает перетаскивание и изменение длины касанием', app.includes('attachPianoNoteGesture') && app.includes('pointermove') && template.includes('.note-tail-end')],
  ['Клавиши Piano Roll прослушиваются по нажатию', app.includes('function previewPianoKey') && app.includes('Прослушать ноту')],
  ['Piano Roll содержит квантование MIDI и настройку Swing', app.includes('quantizePianoRollNotes') && app.includes('Swing 50–66 процентов') && app.includes('params.swing')],
  ['Piano Roll содержит копирование и вставку MIDI-нот', app.includes('copyPianoRollNote') && app.includes('pastePianoRollNote')],
  ['Piano Roll содержит редактор огибающих громкости и высоты', app.includes('gainStart') && app.includes('pitchStart') && app.includes('piano-envelope-grid') && template.includes('.piano-envelope-grid')],
  ['Аудиоклипы имеют неразрушающие fade-in и fade-out', app.includes('Плавный вход') && app.includes('Плавное затухание') && app.includes('E.applyClipFades') && html.includes('Плавный вход')],
  ['Fade сохраняются в локальном проекте и резервной копии', app.includes('fadeInMs:t.fadeInMs||0') && app.includes('fadeOutMs:t.fadeOutMs||0') && app.includes('m.fadeInMs') && app.includes('m.fadeOutMs')],
  ['Аудиодорожки voice/file можно разрезать в позиции курсора проекта', app.includes("text: 'Разрезать'") && app.includes('function splitTrack(t)') && app.includes('splitAbsoluteSample = activeStart + splitSample') && app.includes('segmentEndSample = splitAbsoluteSample')],
  ['Разрезание сохраняет исходный PCM, общую ссылку, настройки и историю undo/redo', app.includes('sourceId: originalSourceId') && app.includes('L: t.L') && app.includes('offset: t.offset') && app.includes('fx: E.copyTrackFx(t.fx)') && app.includes('saveSoon(rightTrack.id)') && app.includes('changed(true, t.id)')],
  ['Разрезание ограничено лимитом проекта и проверяет обе стороны клипа', app.includes('S.tracks.length >= MAX_TRACKS') && app.includes('(activeEnd - activeStart) - splitSample < minimumSamples')],
  ['Разрезание не копирует и не обрезает исходные PCM-массивы', app.includes('L: t.L') && app.includes('R: t.R') && !app.includes('t.L = split.left.L') && !app.includes('t.L = split.left')],
  ['Аудиоклип можно дублировать рядом без копирования исходного PCM', app.includes("text: 'Копия'") && app.includes('function duplicateAudioClip(t)') && app.includes('sourceId: audioSourceId(t)') && app.includes('L: t.L') && app.includes('R: t.R || null') && app.includes('E.duplicateClipOffsetMs(t.offset, startSample, endSample, RATE)') && app.includes('changed(true, copy.id)')],
  ['Удаление фрагмента не удаляет общий источник, пока его использует другой сегмент', app.includes('sourceStillUsed') && app.includes('audioStorageKey(t) === audioStorageKey(removed)')],
  ['Оба сегмента используют общую полную форму волны источника', app.includes('rightTrack.pk = t.pk') && app.includes('L: t.L') && app.includes('R: t.R')],
  ['Потоковый экспорт .mmproj записывает один PCM для общего sourceId', app.includes('function projectAudioSources()') && app.includes('var seen = Object.create(null)') && app.includes('if (seen[sourceId]) continue;') && app.includes('sources.push({ id: sourceId, L: track.L, R: track.R || null })') && app.includes('function makeProjectJsonTransfer') && app.includes('JSON.stringify(String(source.id))')],
  ['Резервные копии сохраняют формат версии 2 и импорт поддерживает версии 1 и 2', app.includes('"version":2,"exportedAt":') && app.includes('var chunkCount = Math.ceil(transfer.size / (96 * 1024))') && projectFormat.includes('STUDIO_PROJECT_VERSION = 2') && projectFormat.includes('root.version !== 1')],
  ['Локальное восстановление загружает общий PCM один раз', app.includes('restoredAudioSources[String(t.sourceId)]') && app.includes('idbGet(sourceKey)')],
  ['IndexedDB сохраняет один PCM по sourceId для всех сегментов и не дублирует запись', app.includes('sourceWrites[key]') && app.includes('keep[key]') && app.includes('audioStorageKey(track)')],
  ['Удаление общего PCM сериализовано с сохранением и Undo/Redo', app.includes('function idbDel(k)') && app.includes('return enqueueIdbWrite(function ()') && app.includes('function idbClear()')],
  ['Следующий ID не пересекается с сохранённым sourceId', projectFormat.includes('track.sourceId + 1')],


  ['Аудиоклипы можно перемещать перетаскиванием, а обычный щелчок по-прежнему ставит курсор', app.includes("addEventListener('pointerdown'") && app.includes("addEventListener('pointermove'") && app.includes('E.moveTrackOffset') && app.includes('suppressSeekClick')],
  ['Slip mode смещает PCM внутри клипа, сохраняя временную позицию и длительность', app.includes("text: 'Slip'") && app.includes('slipMode = !slipMode') && app.includes('E.slipClipRegion(') && app.includes('setClipRegion(t, slip.startSample, slip.endSample)') && app.includes('t.offset = slip.offsetMs') && app.includes('is-slipping')],
  ['Slip mode учитывает музыкальную сетку и границы общего source segment', app.includes('sg.segmentStartSample') && app.includes('sg.segmentEndSample') && app.includes('snapSamples') && app.includes('E.timelineSnapMs(S.bpm, gridMode)')],

  ['Скрытые части исходной волны видны приглушённо за пределами выбранного фрагмента', app.includes('var segmentStart = clipSegmentStartSample(t)') && app.includes('var segmentEnd = clipSegmentEndSample(t)') && app.includes('hiddenPeak = peakRange(t, sourceTimeA, sourceTimeB, segmentStart)') && app.includes('if (gx >= selectedA && gx < selectedZ) continue')],
  ['При перетаскивании ручек выделенная волна обновляется в реальном времени', app.includes('t.previewTrimStartSample = edge ===') && app.includes('t.previewTrimEndSample = edge ===') && app.includes('drawLane(t, cv)') && app.includes('delete t.previewTrimStartSample')],
  ['Длительность таймлайна позволяет вернуть скрытый хвост исходника', app.includes('if (t.L) m = Math.max(m, t.offset / 1000 + clipSegmentEndSample(t) / RATE)')],
  ['Начало и конец аудиоклипа меняются неразрушающими ручками без среза исходного PCM', app.includes('clip-trim-handle') && app.includes('function attachTrimHandle') && app.includes('setClipRegion(t, nextStart, nextEnd)') && app.includes('changed(true, t.id)') && !app.includes('E.trimPcm(t.L, t.R || null, from, to, RATE)') && template.includes('.clip-trim-handle')],
  ['Границы аудиоклипа учитываются в микшере, отображении и DSP-кэше', app.includes('function clipStartSample(t)') && app.includes('function clipEndSample(t)') && app.includes('clipLengthSamples(t)') && app.includes('trackStartSec(t)') && app.includes('sourceOffset + ta * RATE') && app.includes('activeL = t.L.subarray(sourceStart, sourceEnd)')],
  ['Границы аудиоклипа сохраняются в локальном проекте и резервной копии', app.includes('trimStartSample:t.L?clipStartSample(t):undefined') && app.includes('trimEndSample:t.L?clipEndSample(t):undefined') && app.includes('E.normalizeClipRegion(t.L.length') && layoutProjectFormatCheck],
  ['Playlist предоставляет музыкальную сетку для привязки клипов', template.includes('id="snapGrid"') && html.includes('id="snapGrid"') && app.includes('E.timelineSnapMs(S.bpm')],
  ['Изменение музыкальной сетки перерисовывает деления таймлайна', app.includes("if ($('snapGrid'))") && app.includes('gridMode') && app.includes('gridStep') && app.includes('g.stroke()')],

  ['Смежные сегменты одного исходника объединяются без пересоздания PCM', app.includes("text: 'Объединить'") && app.includes('function audioTracksAreJoinable') && app.includes('audioSourceId(left) !== audioSourceId(right)') && app.includes('left.segmentEndSample = rightSegmentEnd') && !app.includes('E.joinPcm(left.L.subarray') && app.includes('changed(true, left.id)')],
  ['Объединение блокируется при активных эффектах, чистке голоса или автоматизации', app.includes('!!left.clean || !!right.clean') && app.includes('neutralFx') && app.includes('emptyAutomation')],
  ['Копирование, разрезание и объединение сохраняют внешние пользовательские Fade-кривые', app.includes('fadeInCurve: Number.isFinite(t.fadeInCurve) ? t.fadeInCurve : 50') && app.includes('var originalFadeOutCurve = Number.isFinite(t.fadeOutCurve) ? t.fadeOutCurve : 50') && app.includes('fadeOutCurve: originalFadeOutCurve') && app.includes('left.fadeOutCurve = Number.isFinite(right.fadeOutCurve) ? right.fadeOutCurve : 50')],
  ['На каждой дорожке есть переключатель всех восьми автоматизаций DSP', app.includes("value:'gain', optionLabel:'Авто: громкость'") && app.includes("value:'pan', optionLabel:'Авто: панорама'") && app.includes("value:'delay', optionLabel:'Авто: Delay'") && app.includes("value:'reverb', optionLabel:'Авто: Reverb'") && app.includes("value:'low', optionLabel:'Авто: EQ НЧ'") && app.includes("value:'mid', optionLabel:'Авто: EQ СЧ'") && app.includes("value:'high', optionLabel:'Авто: EQ ВЧ'") && app.includes("value:'comp', optionLabel:'Авто: компрессор'") && app.includes('timelineAutomationConfig(t, automationModeSelect.value)')],
  ['Точки всех восьми кривых отображаются и редактируются в диапазонах параметров DSP', app.includes('var automationRange = timelineAutomationConfig(t, automationMode)') && app.includes('var definition = timelineAutomationConfig(t, automationMode)') && app.includes('t.automation[automationMode]') && app.includes('gesture.label')],
  ['Текущее значение выбранной автоматизации синхронно с курсором и воспроизведением', app.includes("class: 'automation-readout'") && app.includes('automationReadout.__automationTrack = t') && app.includes('automationReadout.__automationMode = automationMode') && app.includes('E.evaluateAutomation(points, pos, automationConfig.fallback)') && app.includes('formatTimelineAutomationValue(automationMode, value)') && app.includes("document.querySelectorAll('.automation-readout')") && app.includes('updateClock();')],
  ['Кривые громкости и панорамы рисуются на волновой форме с редактируемыми точками', app.includes('var automationPoints = automationPreview') && app.includes('E.evaluateAutomation(automationPoints, at, automationRange.fallback)') && app.includes('automationPoints.forEach(function (point)') && app.includes("label:'ГРОМКОСТЬ'") && app.includes("label:'ПАНОРАМА'")],
  ['Точки автоматизации добавляются и перетаскиваются с ограничением 200 на параметр', app.includes('function finishAutomationGesture(ev, cancelled)') && app.includes('draft.push({ time: time, value: value })') && app.includes('points.length >= 200') && app.includes('gesture.pointIndex') && app.includes('gesture.points') && app.includes('E.normalizeAutomationPoints(')],
  ['Режим автоматизации не запускает перетаскивание аудиоклипа и не перемещает курсор по нажатию', app.includes('if (automationMode !== \'off\') return;') && app.includes('if (automationMode !== \'off\') {') && app.includes('suppressSeekClick = true')],
  ['Редактирование автоматизации сохраняет точки и поддерживает Undo', app.includes('t.automation[gesture.mode] = normalized') && app.includes('changed(false)') && app.includes('timelineAutomationPreview')],
  ['Выбранная точка видимо выделяется и удаляется кнопкой или клавишей Delete/Backspace', app.includes('var selectedAutomationPoint = timelineAutomationSelections[t.id]') && app.includes("class: 'sm automation-delete'") && app.includes('deleteSelectedAutomationPoint()') && app.includes("ev.key !== 'Delete'") && app.includes("ev.key !== 'Backspace'") && app.includes('timelineAutomationSelections[t.id] = {') && app.includes('automationDeleteButton.disabled = false')],

  ['Кроссфейд доступен для соседних независимых аудиоклипов и проверяет обработку/границы', app.includes("text: crossfadePair.active ? 'Настроить переход' : 'Кроссфейд'") && app.includes('function findCrossfadePair') && app.includes('function hasNeutralClipProcessing') && app.includes('E.planAdjacentCrossfade(') && app.includes('audioSourceId(track) === audioSourceId(other)')],
  ['Кроссфейд сдвигает правый клип и задаёт парные Fade без изменения PCM', app.includes('pair.right.offset = plan.rightOffsetMs') && app.includes('pair.left.fadeOutMs = plan.fadeMs') && app.includes('pair.right.fadeInMs = plan.fadeMs') && app.includes('pair.left.crossfadePeerId = pair.right.id') && app.includes('saveSoon(pair.right.id)') && app.includes('trackAudioCache.delete(pair.left)')],
  ['DSP-планировщик кроссфейда ограничивает сэмплы, время и границы проекта', dspSource.includes('export function planAdjacentCrossfade') && dspSource.includes('maxFadeSamples') && dspSource.includes('oneSampleMs')],
  ['Кроссфейд можно регулировать после создания через взаимную связь двух клипов', app.includes('crossfadePeerId === other.id') && app.includes('crossfadePeerId = pair.right.id') && app.includes('crossfadeDurationControl') && app.includes('applyAdjacentCrossfade(track, Number(input.value))')],
  ['Fade-кривые рисуются и перетаскиваются непосредственно на таймлайне', app.includes('drawFadeCurve(') && app.includes('clip-fade-curve-handle') && app.includes('attachFadeCurveHandle') && app.includes('E.evaluateClipFadeGain(0.5') && template.includes('.clip-fade-curve-handle')],
  ['DSP применяет редактируемые кривые Fade, сохраняя значения старых проектов', dspSource.includes('export function evaluateClipFadeGain') && dspSource.includes('fadeInCurve = 50') && dspSource.includes('fadeOutCurve = 50') && app.includes('t.fadeInCurve') && app.includes('t.fadeOutCurve')],
  ['Длительность и кривые кроссфейда сохраняются в локальном проекте и .mmproj', app.includes('crossfadePeerId:t.crossfadePeerId||undefined') && app.includes('fadeInCurve:Number.isFinite(t.fadeInCurve)') && projectFormat.includes('crossfadePeerId: finiteNumber(source.crossfadePeerId, 0') && projectFormat.includes('fadeOutCurve: finiteNumber(source.fadeOutCurve, 50, 0, 100,')],

  ['Аудиодвижок применяет огибающие gain и pitch по времени ноты', audio.includes('const gainCurve =') && audio.includes('pitchStart + (pitchEnd - pitchStart) * progress')],
  ['Стойка Step Sequencer встроена в HTML и имеет мобильную прокрутку', template.includes('.rack-steps') && html.includes('.rack-step-scroll')],
  ['Step Sequencer создаёт отдельные синхронные дорожки', app.includes('function commitRackPanel') && app.includes("kind: 'sound'") && app.includes('E.STEP_RACK_PRESETS')],
  ['Кнопка записи ведёт к настройкам микрофона', template.includes('href="#voiceInput"') && html.includes('href="#voiceInput"')],
  ['Адаптивная сетка для широких экранов', template.includes('@media (min-width:900px)') && html.includes('@media (min-width:900px)')],
  ['CI создаёт ZIP исходников, проверяет целостность и публикует его рядом с APK', workflow.includes('git archive --format=zip --prefix=music-master-ai/ HEAD -o music-master-ai-source.zip') && workflow.includes('unzip -t music-master-ai-source.zip') && workflow.includes('name: Сохранить архив исходников как артефакт сборки') && workflow.includes('music-master.apk music-master-ai-source.zip')],
  ['Сборка встроенной страницы выполняется в CI до тестов', workflow.includes('node scripts/build-studio.js') && workflow.indexOf('node scripts/build-studio.js') < workflow.indexOf('node scripts/studio-layout-check.js')],
];
let failures = 0;
for (const [name, ok] of checks) { console.log((ok ? 'OK   ' : 'FAIL ') + name); if (!ok) failures++; }
if (failures) process.exitCode = 1;
else console.log('All studio DAW layout checks passed.');
