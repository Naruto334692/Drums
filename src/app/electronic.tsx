import {useEffect, useRef, useState} from 'react';
import {useLocalSearchParams} from 'expo-router';
import {AppState, Platform, Pressable, View} from 'react-native';
import {Btn, Chip, Screen, T} from '../components/ui';
import {midiFreq} from '../music/core';
import {
  getNativeAudioDiagnostics, getNativeAudioStatus, prepareNativeAudio, releaseNativeTone,
  scheduleNativeTone, stopNativeAudio, type NativeAudioDiagnostics, type NativeAudioStatus,
} from '../lib/nativeAudio';
import {getNativeAudioBufferConstraint} from '../lib/nativeAudioDiagnostics';
import {useTheme} from '../lib/theme';

const KEYS = [
  {midi:60,label:'C4',name:'До'}, {midi:61,label:'C♯4',name:'До♯'},
  {midi:62,label:'D4',name:'Ре'}, {midi:63,label:'D♯4',name:'Ре♯'},
  {midi:64,label:'E4',name:'Ми'}, {midi:65,label:'F4',name:'Фа'},
  {midi:66,label:'F♯4',name:'Фа♯'}, {midi:67,label:'G4',name:'Соль'},
  {midi:68,label:'G♯4',name:'Соль♯'}, {midi:69,label:'A4',name:'Ля'},
  {midi:70,label:'A♯4',name:'Ля♯'}, {midi:71,label:'B4',name:'Си'},
] as const;
const WAVEFORMS = [
  {id:0 as const,label:'Синус',description:'Мягкий чистый тон'},
  {id:1 as const,label:'Треугольник',description:'Тёплый тембр'},
  {id:2 as const,label:'Пила',description:'Яркий синтезатор'},
  {id:3 as const,label:'Квадрат',description:'Ретро / 8-bit'},
] as const;

export default function ElectronicScreen() {
  const c = useTheme();
  const {smokeTest} = useLocalSearchParams<{smokeTest?: string}>();
  const smokeTestMode = smokeTest === '1';
  const [status,setStatus] = useState<NativeAudioStatus>(()=>getNativeAudioStatus());
  const [diagnostics,setDiagnostics] = useState<NativeAudioDiagnostics>(()=>getNativeAudioDiagnostics());
  const [waveform,setWaveform] = useState<(typeof WAVEFORMS)[number]['id']>(0);
  const [activeNotes,setActiveNotes] = useState<Set<number>>(()=>new Set());
  const [message,setMessage] = useState('');
  const [lastTouchedNote,setLastTouchedNote] = useState('нет');
  const activeIds = useRef(new Map<number,number>());
  const nextVoiceId = useRef(1);
  const statusRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The smoke test reads accessibility state from UiAutomator. Avoid periodic
  // telemetry-driven accessibility events in that mode, but refresh stream and
  // callback-health counters once after each note transition.
  const refreshSmokeStatus = () => {
    if (!smokeTestMode) return;
    if (statusRefreshTimer.current !== null) clearTimeout(statusRefreshTimer.current);
    statusRefreshTimer.current = setTimeout(() => {
      statusRefreshTimer.current = null;
      setStatus(getNativeAudioStatus());
      setDiagnostics(getNativeAudioDiagnostics());
    },350);
  };

  const retryAudio = () => {
    const prepared = prepareNativeAudio({sampleRateHz:48000,bufferFrames:128});
    const current = getNativeAudioStatus();
    setStatus(current);
    setMessage(!current.available
      ? 'Нативный аудиомодуль недоступен в этой сборке.'
      : !prepared || !current.running
        ? 'Не удалось открыть аудиопоток. Проверь вывод звука и повтори попытку.'
        : 'Аудиопоток снова подключён. Можно играть.');
  };

  useEffect(() => {
    let alive = true;
    const start = () => {
      const prepared = prepareNativeAudio({sampleRateHz:48000,bufferFrames:128});
      const current = getNativeAudioStatus();
      if (alive) {
        setStatus(current);
        setMessage(!current.available
          ? (Platform.OS === 'ios'
              ? 'AudioUnit для iOS ещё не реализован. Уроки доступны через обычный Expo Audio.'
              : 'Нативный аудиомодуль отсутствует в этой сборке.')
          : !prepared || !current.running
            ? 'Не удалось открыть аудиопоток. Повтори вход в раздел или проверь вывод звука.'
            : 'Поток готов. Удерживай клавишу, чтобы играть ноту.');
      }
    };
    start();
    const subscription = AppState.addEventListener('change',(state) => {
      if (state !== 'active') {
        stopNativeAudio();
        activeIds.current.clear();
        if (alive) {
          setActiveNotes(new Set());
          setStatus(getNativeAudioStatus());
        }
      } else {
        start();
      }
    });
    const timer = smokeTestMode ? null : setInterval(() => {
      if (alive) setStatus(getNativeAudioStatus());
    },500);
    const diagnosticsTimer = smokeTestMode ? null : setInterval(() => {
      if (alive) setDiagnostics(getNativeAudioDiagnostics());
    },1000);
    return () => {
      alive = false;
      if (timer !== null) clearInterval(timer);
      if (diagnosticsTimer !== null) clearInterval(diagnosticsTimer);
      if (statusRefreshTimer.current !== null) {
        clearTimeout(statusRefreshTimer.current);
        statusRefreshTimer.current = null;
      }
      subscription.remove();
      activeIds.current.clear();
      stopNativeAudio();
    };
  },[smokeTestMode]);

  const noteOn = (midi:number) => {
    const touched = KEYS.find((note)=>note.midi===midi);
    if (touched) setLastTouchedNote(touched.label);
    const current = getNativeAudioStatus();
    if (!current.running || !current.sampleRateHz) {
      setMessage('Аудиодвижок не запущен. Повтори вход в раздел или проверь вывод звука.');
      return;
    }
    const previousId = activeIds.current.get(midi);
    const startFrame = current.currentFrame;
    if (previousId !== undefined &&
        !releaseNativeTone({startFrame,voiceId:previousId})) {
      stopNativeAudio();
      activeIds.current.clear();
      setActiveNotes(new Set());
      setStatus(getNativeAudioStatus());
      setMessage('Не удалось отпустить предыдущую ноту. Поток остановлен для защиты от зависшего звука.');
      return;
    }
    const voiceId = nextVoiceId.current;
    nextVoiceId.current = voiceId >= 0xffffffff ? 1 : voiceId + 1;
    const accepted = scheduleNativeTone({
      startFrame,voiceId,frequencyHz:midiFreq(midi),gain:0.32,pan:0,waveform,
    },current.sampleRateHz);
    if (!accepted) {
      setMessage('Очередь аудиокоманд заполнена или нота вне диапазона. Отпусти клавиши и повтори.');
      return;
    }
    activeIds.current.set(midi,voiceId);
    setActiveNotes((previous) => {
      const next = new Set(previous);
      next.add(midi);
      return next;
    });
    refreshSmokeStatus();
  };

  const noteOff = (midi:number) => {
    const voiceId = activeIds.current.get(midi);
    if (voiceId === undefined) return;
    activeIds.current.delete(midi);
    const current = getNativeAudioStatus();
    const accepted = current.running && releaseNativeTone({
      startFrame:current.currentFrame,voiceId,
    });
    setActiveNotes((previous) => {
      const next = new Set(previous);
      next.delete(midi);
      return next;
    });
    if (accepted) refreshSmokeStatus();
    if (!accepted) {
      stopNativeAudio();
      activeIds.current.clear();
      setActiveNotes(new Set());
      setStatus(getNativeAudioStatus());
      setMessage('Команда отпускания не прошла. Поток остановлен, чтобы избежать зависшей ноты.');
    }
  };

  const blockMs = status.running && status.sampleRateHz > 0
    ? status.bufferFrames / status.sampleRateHz * 1000 : 0;
  const bufferConstraint = getNativeAudioBufferConstraint(status.sampleRateHz, diagnostics);

  return (
    <Screen>
      <View style={{gap:5}}>
        <T v="eyebrow">Практика с нативным синтезатором</T>
        <T v="h2" accessibilityRole="header">Электронная клавиатура</T>
        <T v="small" muted>
          12 клавиш C4–B4, до 16 одновременных голосов, четыре осциллятора. Нажми и удерживай клавишу; отпусти, чтобы началось затухание.
        </T>
      </View>
      <View style={{borderWidth:1,borderColor:status.running?c.ok:c.line,backgroundColor:c.surface,padding:13,gap:5}}>
        <T v="eyebrow" style={{color:status.running?c.ok:c.muted}}>
          {status.running?'НАТИВНЫЙ АУДИОПОТОК АКТИВЕН':status.available?'АУДИОПОТОК НЕ ЗАПУЩЕН':'НАТИВНЫЙ МОДУЛЬ НЕДОСТУПЕН'}
        </T>
        <T v="small" muted>
          {status.running
            ? `Частота ${status.sampleRateHz} Гц · активных голосов ${status.activeVoices} · буфер ${status.bufferFrames} кадров (${blockMs.toFixed(1)} мс)`
            : message}
        </T>
        {smokeTestMode ? <T v="small" muted accessibilityLabel={`Последнее касание клавиши: ${lastTouchedNote}`}>Последнее касание клавиши: {lastTouchedNote}</T> : null}
        {status.running ? <T v="small" muted>Длительность блока не равна измеренной задержке до динамика.</T> : null}
        {status.running ? <T v="small" muted>
          {diagnostics.estimatedLatencyMs !== null
            ? `Оценка задержки Oboe: ${diagnostics.estimatedLatencyMs.toFixed(1)} мс`
            : 'Оценка задержки Oboe недоступна на этом устройстве'}
          {' · '}
          {diagnostics.xRunCount !== null
            ? `срывов буфера: ${diagnostics.xRunCount}`
            : 'счётчик срывов недоступен'}
          {' · '}
          {diagnostics.requestedBufferFrames !== null
            ? `запрошено ${diagnostics.requestedBufferFrames} кадров`
            : 'запрошенный буфер: н/д'}
          {' · '}
          {diagnostics.framesPerBurst !== null
            ? `framesPerBurst ${diagnostics.framesPerBurst}`
            : 'framesPerBurst н/д'}
          {' · '}
          {diagnostics.bufferCapacityFrames !== null
            ? `capacity ${diagnostics.bufferCapacityFrames} кадров`
            : 'capacity н/д'}
          {' · '}
          {diagnostics.bufferTunerAvailable === true
            ? 'адаптация буфера AAudio: доступна'
            : diagnostics.bufferTunerAvailable === false
              ? 'адаптация буфера AAudio: недоступна'
              : 'адаптация буфера AAudio: н/д'}
        </T> : null}
        {status.running && bufferConstraint.latencyTunerMinimumBufferFrames !== null ? (
          <T v="small" muted>
            {'Минимум LatencyTuner: 2 burst = ' +
              bufferConstraint.latencyTunerMinimumBufferFrames + ' кадров (' +
              bufferConstraint.latencyTunerMinimumBufferMs?.toFixed(1) + ' мс). '}
            {bufferConstraint.requestedBufferBelowTunerMinimum === true
              ? 'Запрошенная цель ниже этой границы и не является фактическим размером выходного буфера.'
              : 'Это нижняя граница тюнера; активный размер потока показан выше.'}
          </T>
        ) : null}
        {status.running ? <T v="small" muted>
          {diagnostics.callbackCount !== null
            ? `callback: ${diagnostics.callbackCount}`
            : 'callback: недоступно'}
          {' · '}
          {diagnostics.processedFrames !== null
            ? `обработано кадров: ${diagnostics.processedFrames}`
            : 'обработанные кадры: недоступны'}
        </T> : null}
        {status.running ? <T v="small" muted>
          {diagnostics.silenceFrames !== null
            ? `кадров аварийной тишины: ${diagnostics.silenceFrames}`
            : 'аварийная тишина: недоступно'}
          {' · '}
          {diagnostics.callbackFailureCount !== null
            ? `ошибок callback: ${diagnostics.callbackFailureCount}`
            : 'ошибки callback: недоступны'}
          {' · '}
          {diagnostics.streamErrorCount !== null
            ? `ошибок потока: ${diagnostics.streamErrorCount}`
            : 'ошибки потока: недоступны'}
        </T> : null}
      </View>
      {status.available && !status.running ? (
        <Btn kind="ink" small label="Повторить подключение аудио"
          onPress={retryAudio} style={{alignSelf:'flex-start'}} />
      ) : null}
      <View style={{gap:8}}>
        <T v="eyebrow">Тембр</T>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
          {WAVEFORMS.map((item)=><Chip key={item.id} label={item.label} on={waveform===item.id}
            onPress={()=>setWaveform(item.id)}/>)}
        </View>
        <T v="small" muted>{WAVEFORMS.find((item)=>item.id===waveform)?.description}</T>
      </View>
      <View style={{gap:8}}>
        <T v="eyebrow">Клавиши · C4–B4</T>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
          {KEYS.map((note)=>{
            const active=activeNotes.has(note.midi);
            return <Pressable key={note.midi} onPressIn={()=>noteOn(note.midi)}
              onPressOut={()=>noteOff(note.midi)} disabled={!status.running}
              accessibilityRole="button"
              accessibilityLabel={smokeTestMode
                ? `Нота ${note.name}, ${note.label}, активных голосов ${status.activeVoices}`
                : `Нота ${note.name}, ${note.label}`}
              accessibilityState={{selected:active,disabled:!status.running}}
              style={({pressed})=>({
                flexBasis:'30%',flexGrow:1,minHeight:76,
                justifyContent:'center',alignItems:'center',gap:5,
                borderWidth:1,borderColor:active?c.accent:c.ink,
                backgroundColor:active?c.accent:c.surface,
                opacity:!status.running?0.35:pressed?0.78:1,
              })}>
              <T v="h3" style={{color:active?c.onInk:c.fg}}>{note.label}</T>
              <T v="small" style={{color:active?c.onInk:c.muted}}>{note.name}</T>
            </Pressable>;
          })}
        </View>
      </View>
      {message && status.running ? <T v="small" muted>{message}</T> : null}
    </Screen>
  );
}
