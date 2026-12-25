import fs from 'node:fs';
import { canRetryInstrumentMonoPlayback, runWithInstrumentMonoFallback } from '../src/music/instrumentAudioFallback';

const player = fs.readFileSync('src/lib/player.ts', 'utf8');
const readiness = fs.readFileSync('src/music/audioPlayerReadiness.ts', 'utf8');
const playbackGate = fs.readFileSync('src/music/audioPlaybackGate.ts', 'utf8');
const piecePlayer = fs.readFileSync('src/lib/piecePlayer.ts', 'utf8');
const lessonStartup = fs.readFileSync('src/music/lessonStartup.ts', 'utf8');
const rhythmScreen = fs.readFileSync('src/app/rhythm/[id].tsx', 'utf8');
const pieceScreen = fs.readFileSync('src/app/piece/[inst]/[n].tsx', 'utf8');

function check(name: string, ok: boolean): void {
  console.log((ok ? 'OK   ' : 'FAIL ') + name);
  if (!ok) process.exitCode = 1;
}

check('WAV persistence validates the complete PCM container before storing it',
  player.includes("import { inspectPcmWav } from '../music/wav'") && player.includes('inspectPcmWav(wav);'));
check('WAV persistence is asynchronous', /export async function persist\(wav: Uint8Array\): Promise<Stored>/.test(player));
check('Native WAV write is awaited before returning a playable URI', /await file\.write\(wav\)/.test(player));
check('Written WAV size is checked before playback', /file\.size !== wav\.byteLength/.test(player));
check('Drum lesson acquires a bounded shared WAV-cache lease before creating its player',
  player.includes('const lessonAudioFileCache = createAudioFileCache<Stored>({') &&
  player.includes('maxEntries: 3') &&
  player.includes('maxBytes: 12 * 1024 * 1024') &&
  player.includes('export function persistCached(wav: Uint8Array): Promise<Stored>') &&
  player.includes('return lessonAudioFileCache.acquire(wav);') &&
  player.includes('const stored = await persistCached(rendered.wav);') &&
  player.indexOf('const stored = await persistCached(rendered.wav);') < player.indexOf('createAudioPlayer({ uri: stored.uri }'));
check('Melodic lesson acquires a shared WAV-cache lease before creating its stereo player',
  piecePlayer.includes('const stored = await persistCached(rendered.wav);') &&
  piecePlayer.indexOf('const stored = await persistCached(rendered.wav);') < piecePlayer.indexOf('const createInstrumentPlayer =') &&
  piecePlayer.includes('createAudioPlayer(null, { updateInterval: 200 })') &&
  piecePlayer.includes('attemptPlayer.replace({ uri: source.uri })') &&
  piecePlayer.includes('const monoStored = await persist(downmixPcmWavToMono(rendered.wav));'));
check('Both lesson players release their WAV-cache lease during teardown',
  player.includes('const st = storedRef.current;') &&
  player.includes('storedRef.current = null;') &&
  player.includes('st?.dispose();') &&
  piecePlayer.includes('const st = storedRef.current;') &&
  piecePlayer.includes('storedRef.current = null;') &&
  piecePlayer.includes('st?.dispose();'));

check('Instrument lessons request exclusive audio focus while playing', /interruptionMode:\s*mode/.test(player) && /ensureAudioMode\(mode: AudioInterruptionMode = 'doNotMix'\)/.test(player));
check('Global audio mode changes are serialized through a shared queue',
  player.includes("import { createAudioModeQueue } from '../music/audioModeQueue'") &&
  player.includes('const requestAudioMode = createAudioModeQueue<AudioInterruptionMode>') &&
  player.includes('return requestAudioMode(mode);'));
const audioOutput = fs.readFileSync('src/music/audioOutput.ts', 'utf8');
check('Both lesson players share the independently tested audio-output configuration',
  player.includes("import { configureAudibleOutput, describeAudioPlaybackFailure, shouldTreatPlaybackStopAsInterruption } from '../music/audioOutput'") &&
  piecePlayer.includes("import { configureAudibleOutput, describeAudioPlaybackFailure, shouldTreatPlaybackStopAsInterruption } from '../music/audioOutput'") &&
  audioOutput.includes('player.muted = false;') &&
  audioOutput.includes('player.volume = clampLessonVolume(volume);') &&
  audioOutput.includes('export function shouldTreatPlaybackStopAsInterruption') &&
  player.includes('configureAudibleOutput(player, 1);') &&
  piecePlayer.includes('configureAudibleOutput(created, cur.volume);') &&
  piecePlayer.includes('configureAudibleOutput(player, volume);'));
const fallbackPolicy = fs.readFileSync('src/music/instrumentAudioFallback.ts', 'utf8');
check('Android instrument lessons use the shared, tested eligibility policy and retain stereo-first mono fallback',
  piecePlayer.includes("import { canRetryInstrumentMonoPlayback, runWithInstrumentMonoFallback } from '../music/instrumentAudioFallback'") &&
  piecePlayer.includes('canRetry: () => canRetryInstrumentMonoPlayback({') &&
  piecePlayer.includes('downmixPcmWavToMono(rendered.wav)') &&
  piecePlayer.includes('runWithInstrumentMonoFallback') &&
  piecePlayer.includes('releaseFailedAttempt: releasePlayerForRetry') &&
  piecePlayer.includes('загрузка стерео WAV в аудиоплеер') &&
  piecePlayer.includes('загрузка резервного моно WAV') &&
  fallbackPolicy.includes('export function canRetryInstrumentMonoPlayback') &&
  fallbackPolicy.includes("input.platform === 'android'") &&
  fallbackPolicy.includes('!input.cancelled') &&
  fallbackPolicy.includes('input.requestIsCurrent') &&
  fallbackPolicy.includes('input.sourceChannels === 2') &&
  canRetryInstrumentMonoPlayback({ platform: 'android', cancelled: false, requestIsCurrent: true, sourceChannels: 2 }) &&
  !canRetryInstrumentMonoPlayback({ platform: 'ios', cancelled: false, requestIsCurrent: true, sourceChannels: 2 }) &&
  !canRetryInstrumentMonoPlayback({ platform: 'android', cancelled: true, requestIsCurrent: true, sourceChannels: 2 }) &&
  !canRetryInstrumentMonoPlayback({ platform: 'android', cancelled: false, requestIsCurrent: false, sourceChannels: 2 }) &&
  !canRetryInstrumentMonoPlayback({ platform: 'android', cancelled: false, requestIsCurrent: true, sourceChannels: 1 }));
check('Both lesson players configure regular native playback status updates',
  player.includes('createAudioPlayer({ uri: stored.uri }, { updateInterval: 200 })') &&
  piecePlayer.includes('createAudioPlayer(null, { updateInterval: 200 })') &&
  piecePlayer.includes('attemptPlayer.replace({ uri: source.uri })') &&
  piecePlayer.includes("const statusSubscription = attemptPlayer.addListener('playbackStatusUpdate'"));
check('Instrument player subscribes before attaching WAV and checks synchronous source errors before readiness wait',
  piecePlayer.indexOf("const statusSubscription = attemptPlayer.addListener('playbackStatusUpdate'") >= 0 &&
  piecePlayer.indexOf("const statusSubscription = attemptPlayer.addListener('playbackStatusUpdate'") <
    piecePlayer.indexOf('attemptPlayer.replace({ uri: source.uri })') &&
  piecePlayer.indexOf('attemptPlayer.replace({ uri: source.uri })') <
    piecePlayer.indexOf('if (startupError) throw startupError;', piecePlayer.indexOf('attemptPlayer.replace({ uri: source.uri })')) &&
  piecePlayer.indexOf('if (startupError) throw startupError;', piecePlayer.indexOf('attemptPlayer.replace({ uri: source.uri })')) <
    piecePlayer.indexOf('await waitForAudioPlayerReady(attemptPlayer, 10000, readinessController.signal)'));
check('Playback gates propagate a native error immediately when one is reported',
  playbackGate.includes('getError?: () => Error | null') &&
  playbackGate.includes('const nativeError = getError?.()') &&
  piecePlayer.includes('() => startupError'));
check('Instrument mono fallback covers native playback start and timeline validation, not only WAV loading',
  piecePlayer.includes('const startInstrumentAttempt = async (source: Stored, fallback: boolean)') &&
  piecePlayer.includes('tryStereo: () => startInstrumentAttempt(stored, false)') &&
  piecePlayer.includes('return startInstrumentAttempt(monoStored, true)') &&
  piecePlayer.includes('() => startupError') &&
  piecePlayer.includes('await waitForPlaybackStart(') &&
  piecePlayer.includes('await waitForPlaybackProgress('));
check('Both lesson players wait until the playback timeline advances',
  player.includes('await waitForPlaybackProgress(') && piecePlayer.includes('await waitForPlaybackProgress(') &&
  player.includes('() => player.currentTime') && piecePlayer.includes('() => attemptPlayer.currentTime') && piecePlayer.includes('const pos = player.currentTime'));
check('Both lesson players wait for native playback to become active after play()',
  player.includes('await waitForPlaybackStart(') && piecePlayer.includes('await waitForPlaybackStart(') &&
  player.includes('() => player.playing') && piecePlayer.includes('() => attemptPlayer.playing') &&
  player.includes('readinessController.signal') && piecePlayer.includes('readinessController.signal'));
check('Both lesson players wait until Expo Audio reports the WAV source loaded',
  player.includes('await waitForAudioPlayerReady(player, 10000, readinessController.signal)') &&
  piecePlayer.includes('await waitForAudioPlayerReady(attemptPlayer, 10000, readinessController.signal)') &&
  piecePlayer.includes("fallback ? 'загрузка резервного моно WAV' : 'загрузка стерео WAV в аудиоплеер'"));
check('Player readiness has timeout, load-error and cancellation paths in the dedicated helper',
  player.includes("import { waitForAudioPlayerReady } from '../music/audioPlayerReadiness'") &&
  readiness.includes('status.isLoaded') && readiness.includes('status.error') &&
  readiness.includes('Истекло время ожидания загрузки аудио урока') &&
  readiness.includes("signal?.addEventListener('abort', onAbort") &&
  readiness.includes("signal?.removeEventListener('abort', onAbort)"));
check('Both lesson players cancel pending readiness waits during teardown',
  player.includes('readinessAbortRef.current?.abort()') &&
  piecePlayer.includes('readinessAbortRef.current?.abort()') &&
  player.includes('10000, readinessController.signal') &&
  piecePlayer.includes('10000, readinessController.signal'));
check('Both lesson players overlap audio-session setup with WAV generation and cache persistence',
  player.includes('const prepared = await prepareLessonStartup(') &&
  piecePlayer.includes('const prepared = await prepareLessonStartup(') &&
  (player.includes('return ensureAudioMode();') || player.includes('await ensureAudioMode();')) &&
  (piecePlayer.includes('return ensureAudioMode();') || piecePlayer.includes('await ensureAudioMode();')) &&
  player.includes('renderLoopCached(cur.pattern, cur.bpm, cur.metronome)') &&
  piecePlayer.includes('renderPieceCached(cur.score, cur.bpm, cur.metronome, cur.timbre)') &&
  player.includes('await persistCached(rendered.wav)') &&
  piecePlayer.includes('await persistCached(rendered.wav)'));
check('Parallel startup waits for both prerequisites and disposes the WAV lease when session setup fails',
  lessonStartup.includes('Promise.allSettled') &&
  lessonStartup.includes('audioResult.value.dispose()') &&
  lessonStartup.includes('sessionResult.status === \'rejected\'') &&
  player.includes('prepared.dispose();') &&
  piecePlayer.includes('prepared.dispose();'));
check('Parallel startup preserves precise stage diagnostics for both preparation paths',
  player.includes('error instanceof LessonStartupPreparationError ? error.stage : playbackStage') &&
  piecePlayer.includes('error instanceof LessonStartupPreparationError ? error.stage : playbackStage') &&
  lessonStartup.includes('подготовка WAV') &&
  lessonStartup.includes('настройка аудиосессии'));
check('Both lesson players stop when navigation focus is lost',
  player.includes("import { useFocusEffect } from 'expo-router';") &&
  piecePlayer.includes("import { useFocusEffect } from 'expo-router';") &&
  (player.match(/useFocusEffect\(/g) ?? []).length === 1 &&
  (piecePlayer.match(/useFocusEffect\(/g) ?? []).length === 1 &&
  (player.match(/return \(\) => stop\(\);/g) ?? []).length === 1 &&
  (piecePlayer.match(/return \(\) => stop\(\);/g) ?? []).length === 1);
check('Both lesson players detect OS audio interruptions after playback has started',
  (player.match(/let playbackWasActive = false/g) ?? []).length === 1 &&
  (piecePlayer.match(/let playbackWasActive = false/g) ?? []).length === 1 &&
  player.includes('status.playing') && piecePlayer.includes('status.playing') &&
  player.includes('Воспроизведение прервано системой') &&
  piecePlayer.includes('Воспроизведение прервано системой'));
check('both lesson players ignore temporary native buffering when detecting interruptions',
  player.includes('shouldTreatPlaybackStopAsInterruption(status, playbackWasActive)') &&
  piecePlayer.includes('shouldTreatPlaybackStopAsInterruption(status, playbackWasActive)') &&
  audioOutput.includes('status.isBuffering !== true') &&
  audioOutput.includes('status.mediaServicesDidReset !== true'));
check('Manually created Expo Audio players remove their primary status subscription before release',
  player.includes("const statusSubscription = player.addListener('playbackStatusUpdate'") &&
  piecePlayer.includes("const statusSubscription = attemptPlayer.addListener('playbackStatusUpdate'") &&
  player.includes('if (my === tokenRef.current && playerRef.current === player)') &&
  piecePlayer.includes('if (my === tokenRef.current && playerRef.current === attemptPlayer)') &&
  player.includes('statusSubscription.remove();') &&
  piecePlayer.includes('statusSubscription.remove();') &&
  player.includes('statusSubscriptionRef.current?.remove();') &&
  piecePlayer.includes('statusSubscriptionRef.current?.remove();') &&
  player.includes('statusSubscriptionRef.current = null;') &&
  piecePlayer.includes('statusSubscriptionRef.current = null;') &&
  player.includes('pl.release()') && piecePlayer.includes('pl.release()'));
check('Player errors are surfaced in both lesson screens',
  player.includes('playbackStatusUpdate') && piecePlayer.includes('playbackStatusUpdate') &&
  rhythmScreen.includes('player.error') && pieceScreen.includes('player.error'));



check('both lesson players label the actual startup stage where playback fails',
  player.includes("let playbackStage = 'подготовка';") &&
  piecePlayer.includes("let playbackStage = 'подготовка';") &&
  player.includes('const failureStage = error instanceof LessonStartupPreparationError ? error.stage : playbackStage;') &&
  piecePlayer.includes('const failureStage = error instanceof LessonStartupPreparationError ? error.stage : playbackStage;') &&
  player.includes('describeAudioPlaybackFailure(failureStage, error)') &&
  piecePlayer.includes('describeAudioPlaybackFailure(failureStage, error)'));
check('both lesson players keep native runtime errors separate from initial startup failures',
  player.includes("describeAudioPlaybackFailure('активное воспроизведение'") &&
  piecePlayer.includes("describeAudioPlaybackFailure('активное воспроизведение'") &&
  audioOutput.includes('export function describeAudioPlaybackFailure'));

console.log('OK audio storage and playback contract');

async function testInstrumentMonoFallback(): Promise<void> {
  let released = 0;
  let monoCalls = 0;
  const stereoResult = await runWithInstrumentMonoFallback({
    canRetry: () => true,
    tryStereo: async () => 'stereo-player',
    releaseFailedAttempt: () => { released++; },
    tryMono: async () => { monoCalls++; return 'mono-player'; },
  });
  check('Stereo lesson player is preserved when initial creation/loading succeeds',
    stereoResult === 'stereo-player' && released === 0 && monoCalls === 0);

  for (const failStage of ['createAudioPlayer', 'load stereo WAV']) {
    let attempted = 0;
    let cleanup = 0;
    let fallback = 0;
    const player = await runWithInstrumentMonoFallback({
      canRetry: () => true,
      tryStereo: async () => {
        attempted++;
        throw new Error(failStage + ' failed');
      },
      releaseFailedAttempt: () => { cleanup++; },
      tryMono: async () => { fallback++; return 'mono-player'; },
    });
    check('Mono fallback recovers when stereo ' + failStage + ' throws',
      player === 'mono-player' && attempted === 1 && fallback === 1 && cleanup === 1);
  }

  let blockedMonoCalls = 0;
  let originalError = '';
  try {
    await runWithInstrumentMonoFallback({
      canRetry: () => false,
      tryStereo: async () => { throw new Error('not Android or cancelled'); },
      releaseFailedAttempt: () => { throw new Error('must not release without retry'); },
      tryMono: async () => { blockedMonoCalls++; return 'mono-player'; },
    });
  } catch (error) {
    originalError = error instanceof Error ? error.message : String(error);
  }
  check('Mono retry is skipped when platform/cancellation guard rejects it',
    originalError === 'not Android or cancelled' && blockedMonoCalls === 0);

  let doubleCleanup = 0;
  let combinedError = '';
  try {
    await runWithInstrumentMonoFallback({
      canRetry: () => true,
      tryStereo: async () => { throw new Error('stereo decode failed'); },
      releaseFailedAttempt: () => { doubleCleanup++; },
      tryMono: async () => { throw new Error('mono player creation failed'); },
    });
  } catch (error) {
    combinedError = error instanceof Error ? error.message : String(error);
  }
  check('Failed stereo and mono attempts report both causes and clean up both players',
    combinedError.includes('stereo decode failed') &&
    combinedError.includes('mono player creation failed') &&
    doubleCleanup === 2);
}

void testInstrumentMonoFallback().then(() => {
  if (process.exitCode) throw new Error('Audio storage/playback contract failed');
  console.log('All instrument mono-fallback checks passed.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
