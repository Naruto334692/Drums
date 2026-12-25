import { monitorEventLoopDelay } from 'node:perf_hooks';
import { writeFileSync, appendFileSync } from 'node:fs';
import { createAudioFileCache, type AudioFileHandle } from '../src/lib/audioFileCache';
import { INSTRUMENTS, getPiece, totalOf } from '../src/music/catalog';
import { renderPieceCached } from '../src/music/audio';
import { patterns } from '../src/data/course';
import { renderLoopCached } from '../src/lib/synth';
import { createAudioModeQueue } from '../src/music/audioModeQueue';
import { prepareLessonStartup, LessonStartupPreparationError } from '../src/music/lessonStartup';
import {
  waitForAudioPlayerReady,
  type AudioPlayerReadinessStatus,
  type AudioPlayerReadinessPort,
} from '../src/music/audioPlayerReadiness';
import {
  waitForPlaybackStart,
  waitForPlaybackProgress,
  type AudioPlaybackSubscription,
} from '../src/music/audioPlaybackGate';

type Fault = 'none' | 'storage' | 'session' | 'load' | 'play' | 'progress' | 'abort';
type Mode = 'melodic' | 'drums';
type SoakStatus = AudioPlayerReadinessStatus & {
  playing?: boolean;
  isBuffering?: boolean;
};

const MiB = 1024 * 1024;
const durationSeconds = Number(process.env.AUDIO_SOAK_SECONDS ?? 7200);
if (!Number.isFinite(durationSeconds) || durationSeconds < 20 || durationSeconds > 7200) {
  throw new RangeError('AUDIO_SOAK_SECONDS must be between 20 and 7200.');
}
const durationMs = durationSeconds * 1000;
const cycleDelayMs = Math.max(250, Math.min(15_000, durationMs / 120));
const reportEveryMs = Math.min(60_000, Math.max(5_000, durationMs / 6));
const reportPath = process.env.AUDIO_SOAK_REPORT;
const startedAt = performance.now();
const endAt = startedAt + durationMs;
const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

let cycles = 0;
let successfulStarts = 0;
let expectedFaults = 0;
let recoveredFaults = 0;
let createdFiles = 0;
let disposedFiles = 0;
let renderSamples = 0;
let renderMaxMs = 0;
let renderSlowCount = 0;
let maxListenerCount = 0;
let runtimeErrors = 0;
let interruptions = 0;
let runtimeRecoveries = 0;
let interruptionRecoveries = 0;
let pendingRuntimeRecovery = false;
let pendingInterruptionRecovery = false;
let unexpectedErrors: string[] = [];
let lastReportAt = startedAt;
let maxRssBytes = 0;
let maxHeapBytes = 0;
let maxEventLoopP99Ms = 0;
let maxEventLoopDelayMs = 0;
const renderTimes: number[] = [];
const memorySamples: Array<{
  elapsedSeconds: number;
  rssMiB: number;
  heapUsedMiB: number;
  externalMiB: number;
  eventLoopP99Ms: number;
  eventLoopMaxMs: number;
}> = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

const audioFileCache = createAudioFileCache({
  maxEntries: 3,
  maxBytes: 12 * MiB,
  create: async (bytes: Uint8Array): Promise<AudioFileHandle> => {
    await sleep(2);
    if (failNextStorageWrite) {
      failNextStorageWrite = false;
      throw new Error('injected WAV cache write failure');
    }
    const id = ++createdFiles;
    return {
      uri: `memory://music-master-soak/${id}/${bytes.byteLength}`,
      dispose: () => { disposedFiles += 1; },
    };
  },
});
let failNextStorageWrite = false;

const audioModeQueue = createAudioModeQueue<Mode>(async (_mode) => {
  await sleep(2);
});

class SoakPlayer implements AudioPlayerReadinessPort {
  private loaded = false;
  private active = false;
  private time = 0;
  private listeners = new Set<(status: SoakStatus) => void>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private released = false;

  get isLoaded(): boolean { return this.loaded; }
  get playing(): boolean { return this.active; }
  get currentTime(): number { return this.time; }
  get listenerCount(): number { return this.listeners.size; }

  addListener(
    event: 'playbackStatusUpdate',
    listener: (status: SoakStatus) => void,
  ): AudioPlaybackSubscription {
    if (event !== 'playbackStatusUpdate') throw new Error('Unexpected player event.');
    if (this.released) throw new Error('Listener added after player release.');
    this.listeners.add(listener);
    let removed = false;
    return {
      remove: () => {
        if (removed) return;
        removed = true;
        this.listeners.delete(listener);
      },
    };
  }

  emit(status: SoakStatus): void {
    if (this.released) return;
    for (const listener of [...this.listeners]) listener(status);
  }

  replace(_uri: string, fault: Fault): void {
    setTimeout(() => {
      if (this.released) return;
      if (fault === 'load') {
        this.emit({ error: 'injected decoder/source failure' });
        return;
      }
      this.loaded = true;
      this.emit({ isLoaded: true });
    }, 5);
  }

  play(fault: Fault): void {
    if (this.released || fault === 'play') return;
    this.active = true;
    this.emit({ isLoaded: true, playing: true, isBuffering: false });
    this.tickTimer = setInterval(() => {
      if (!this.active || this.released) return;
      if (fault !== 'progress') this.time += 0.1;
      this.emit({ isLoaded: true, playing: true, isBuffering: false });
    }, 100);
  }

  interrupt(): void {
    if (!this.active || this.released) return;
    this.active = false;
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    this.emit({ playing: false, isBuffering: false });
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.active = false;
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    this.listeners.clear();
  }
}

interface ActivePlayback {
  player: SoakPlayer;
  lease: AudioFileHandle;
  runtimeSubscription: AudioPlaybackSubscription;
}

let activePlayback: ActivePlayback | null = null;

function releaseActivePlayback(): void {
  const active = activePlayback;
  activePlayback = null;
  if (!active) return;
  active.runtimeSubscription.remove();
  active.player.release();
  active.lease.dispose();
}

function renderNextWav(cycle: number): { wav: Uint8Array; mode: Mode; label: string } {
  // One in five transitions exercises the drum renderer; the others rotate all
  // four melodic catalogs with a different lesson number and real tempo.
  if (cycle % 5 === 4) {
    const pattern = patterns[(cycle * 17) % patterns.length];
    check(!!pattern, 'Drum lesson catalog unexpectedly empty.');
    const bpm = 72 + (cycle % 110);
    const rendered = renderLoopCached(pattern, bpm, cycle % 2 === 0);
    return { wav: rendered.wav, mode: 'drums', label: `drums/#${pattern.id}` };
  }
  const instrument = INSTRUMENTS[cycle % INSTRUMENTS.length];
  const number = ((cycle * 73) % totalOf(instrument.id)) + 1;
  const piece = getPiece(instrument.id, number);
  check(!!piece, `Missing ${instrument.id} lesson #${number} during soak.`);
  const timbre = instrument.id === 'sy'
    ? (['piano', 'organ', 'pad'] as const)[cycle % 3]
    : 'piano';
  const bpm = Math.max(40, Math.min(240, piece.bpm + (cycle % 7) - 3));
  const rendered = renderPieceCached(piece.score, bpm, cycle % 2 === 0, timbre);
  return { wav: rendered.wav, mode: 'melodic', label: `${instrument.id}/#${number}` };
}

function faultForCycle(cycle: number): Fault {
  const firstFaults: Fault[] = ['none', 'storage', 'session', 'load', 'play', 'progress', 'abort'];
  if (cycle < firstFaults.length) return firstFaults[cycle];
  if (cycle % 53 === 0) {
    const faults: Fault[] = ['storage', 'session', 'load', 'play', 'progress', 'abort'];
    return faults[(Math.floor(cycle / 53) - 1) % faults.length];
  }
  return 'none';
}

async function attemptStart(cycle: number, fault: Fault, wav: Uint8Array, mode: Mode): Promise<boolean> {
  if (fault === 'storage') failNextStorageWrite = true;
  const audioMode = mode;
  let lease: AudioFileHandle;
  try {
    lease = await prepareLessonStartup(
      () => audioFileCache.acquire(wav),
      async () => {
        await audioModeQueue(audioMode);
        if (fault === 'session') throw new Error('injected audio-session setup failure');
      },
      { audio: 'подготовка WAV', session: 'настройка аудиосессии' },
    );
  } catch (error) {
    if (fault !== 'storage' && fault !== 'session') throw error;
    const stage = error instanceof LessonStartupPreparationError ? error.stage : '';
    check(
      fault === 'storage' ? stage === 'подготовка WAV' : stage === 'настройка аудиосессии',
      `Unexpected preparation failure stage at cycle ${cycle}: ${stage} / ${errorMessage(error)}`,
    );
    expectedFaults += 1;
    return false;
  }

  const player = new SoakPlayer();
  const controller = new AbortController();
  try {
    player.replace(lease.uri, fault);
    if (fault === 'abort') {
      setTimeout(() => controller.abort(), 1);
    }
    await waitForAudioPlayerReady(player, 700, controller.signal);
    player.play(fault);
    await waitForPlaybackStart(
      () => player.playing,
      (listener) => player.addListener('playbackStatusUpdate', () => listener()),
      700,
      controller.signal,
    );
    await waitForPlaybackProgress(
      () => player.currentTime,
      (listener) => player.addListener('playbackStatusUpdate', () => listener()),
      700,
      0.02,
      controller.signal,
    );
  } catch (error) {
    player.release();
    lease.dispose();
    if (!['load', 'play', 'progress', 'abort'].includes(fault)) throw error;
    const message = errorMessage(error);
    const validFailure =
      fault === 'load' ? message.includes('injected decoder/source failure') :
      fault === 'play' ? message.includes('не подтвердил начало воспроизведения') :
      fault === 'progress' ? message.includes('позиция аудио не изменилась') :
      message.includes('отменена');
    check(validFailure, `Unexpected ${fault} failure at cycle ${cycle}: ${message}`);
    expectedFaults += 1;
    return false;
  }

  const runtimeSubscription = player.addListener('playbackStatusUpdate', (status) => {
    if (activePlayback?.player !== player) return;
    if (status.error) {
      runtimeErrors += 1;
      pendingRuntimeRecovery = true;
      releaseActivePlayback();
    } else if (status.playing === false && status.isBuffering !== true) {
      interruptions += 1;
      pendingInterruptionRecovery = true;
      releaseActivePlayback();
    }
  });
  const previous = activePlayback;
  activePlayback = { player, lease, runtimeSubscription };
  previous?.runtimeSubscription.remove();
  previous?.player.release();
  previous?.lease.dispose();
  successfulStarts += 1;
  if (pendingRuntimeRecovery) { runtimeRecoveries += 1; pendingRuntimeRecovery = false; }
  if (pendingInterruptionRecovery) { interruptionRecoveries += 1; pendingInterruptionRecovery = false; }
  maxListenerCount = Math.max(maxListenerCount, player.listenerCount);
  check(player.listenerCount === 1, 'Transient playback listeners leaked after a successful start.');
  return true;
}

function snapshotMemory(): void {
  if (typeof global.gc === 'function') global.gc();
  const memory = process.memoryUsage();
  maxRssBytes = Math.max(maxRssBytes, memory.rss);
  maxHeapBytes = Math.max(maxHeapBytes, memory.heapUsed);
  const elapsedSeconds = (performance.now() - startedAt) / 1000;
  const eventLoopP99Ms = histogram.percentile(99) / 1e6;
  const eventLoopMaxMs = histogram.max / 1e6;
  maxEventLoopP99Ms = Math.max(maxEventLoopP99Ms, eventLoopP99Ms);
  maxEventLoopDelayMs = Math.max(maxEventLoopDelayMs, eventLoopMaxMs);
  const row = {
    elapsedSeconds: Math.round(elapsedSeconds),
    rssMiB: Number((memory.rss / MiB).toFixed(1)),
    heapUsedMiB: Number((memory.heapUsed / MiB).toFixed(1)),
    externalMiB: Number((memory.external / MiB).toFixed(1)),
    eventLoopP99Ms: Number(eventLoopP99Ms.toFixed(1)),
    eventLoopMaxMs: Number(eventLoopMaxMs.toFixed(1)),
  };
  memorySamples.push(row);
  if (reportPath) appendFileSync(reportPath, JSON.stringify(row) + '\n');
  console.log('AUDIO_SOAK_SAMPLE ' + JSON.stringify(row));
  histogram.reset();
}

async function main(): Promise<void> {
  if (reportPath) {
    writeFileSync(reportPath, JSON.stringify({
      type: 'header',
      durationSeconds,
      cycleDelayMs,
      catalogs: [...INSTRUMENTS.map((item) => item.id), 'drums'],
      cacheLimits: { entries: 3, bytes: 12 * MiB },
      notes: 'Node soak of real renderers, cache leases and player lifecycle mocks; not a physical Android acoustic test.',
    }) + '\n');
  }
  console.log('AUDIO_SOAK_START ' + JSON.stringify({
    durationSeconds, cycleDelayMs, catalogs: [...INSTRUMENTS.map((item) => item.id), 'drums'],
  }));

  process.on('unhandledRejection', (reason) => {
    unexpectedErrors.push('unhandledRejection: ' + errorMessage(reason));
  });

  let nextReportAt = performance.now() + reportEveryMs;
  let nextCycleAt = performance.now();
  while (performance.now() < endAt) {
    // Recreate the runtime error and audio-focus interruption paths while a
    // lesson is actually active, then require the next transition to recover.
    if (activePlayback && cycles > 0 && cycles % 29 === 0) {
      activePlayback.player.emit({ error: 'injected runtime decoder failure' });
      check(activePlayback === null && pendingRuntimeRecovery,
        'Runtime decoder error did not release the active player and its WAV lease.');
    }
    if (activePlayback && cycles > 0 && cycles % 31 === 0) {
      activePlayback.player.interrupt();
      check(activePlayback === null && pendingInterruptionRecovery,
        'Audio-focus interruption did not release the active player and its WAV lease.');
    }
    const cycleStarted = performance.now();
    const fault = faultForCycle(cycles);
    const source = renderNextWav(cycles);
    const renderMs = performance.now() - cycleStarted;
    renderTimes.push(renderMs);
    renderSamples += 1;
    renderMaxMs = Math.max(renderMaxMs, renderMs);
    if (renderMs > 500) renderSlowCount += 1;

    const started = await attemptStart(cycles, fault, source.wav, source.mode);
    if (fault !== 'none') {
      if (started) throw new Error(`Injected ${fault} fault unexpectedly succeeded at cycle ${cycles}.`);
      if (activePlayback && !activePlayback.player.playing) {
        throw new Error(`Existing playback stopped after recoverable ${fault} fault at cycle ${cycles}.`);
      }
    } else if (!started) {
      throw new Error(`A normal audio start failed at cycle ${cycles}.`);
    }

    cycles += 1;
    const stats = audioFileCache.stats();
    check(stats.entries <= 3, `Audio cache exceeded entry budget: ${stats.entries}`);
    check(stats.bytes <= 12 * MiB, `Audio cache exceeded byte budget: ${stats.bytes}`);
    check(stats.activeLeases <= 1, `Unexpected active audio-file leases: ${stats.activeLeases}`);
    if (activePlayback) {
      check(activePlayback.player.playing, 'Current player unexpectedly stopped during the soak.');
      check(activePlayback.player.listenerCount === 1, 'Current player has leaked status subscriptions.');
    }

    if (fault !== 'none' && activePlayback) recoveredFaults += 1;
    if (performance.now() >= nextReportAt) {
      snapshotMemory();
      nextReportAt = performance.now() + reportEveryMs;
    }

    nextCycleAt += cycleDelayMs;
    const waitMs = Math.min(Math.max(0, nextCycleAt - performance.now()), Math.max(0, endAt - performance.now()));
    if (waitMs > 0) await sleep(waitMs);
  }

  snapshotMemory();
  const elapsedSeconds = (performance.now() - startedAt) / 1000;
  const minCycles = Math.max(8, Math.floor(durationMs / (cycleDelayMs + 1000)));
  check(cycles >= minCycles, `Soak produced too few transitions: ${cycles} < ${minCycles}`);
  check(successfulStarts >= Math.max(2, Math.floor(cycles / 3)), 'Too few successful playback starts.');
  check(expectedFaults >= 6, `Not all injected failure scenarios were exercised: ${expectedFaults}`);
  check(recoveredFaults >= 6, `Not all recoverable failures returned to playback: ${recoveredFaults}`);
  check(runtimeErrors >= 1 && runtimeRecoveries >= 1, 'Runtime player errors were not recovered.');
  check(interruptions >= 1 && interruptionRecoveries >= 1, 'Audio-focus interruptions were not recovered.');
  check(renderSamples === cycles, 'A render sample was lost.');
  check(renderMaxMs < 10_000, `A single renderer blocked the event loop for ${renderMaxMs.toFixed(1)} ms`);
  check(maxEventLoopP99Ms < 1500, `Event-loop p99 delay exceeded 1.5 seconds: ${maxEventLoopP99Ms.toFixed(1)} ms`);
  check(maxEventLoopDelayMs < 5000, `Maximum event-loop delay exceeded 5 seconds: ${maxEventLoopDelayMs.toFixed(1)} ms`);
  check(unexpectedErrors.length === 0, unexpectedErrors.join('; ') || 'Unexpected unhandled asynchronous error.');

  releaseActivePlayback();
  audioFileCache.clear();
  const finalCache = audioFileCache.stats();
  check(finalCache.entries === 0 && finalCache.bytes === 0 && finalCache.activeLeases === 0,
    'Audio file cache did not become empty after final teardown.');
  check(createdFiles === disposedFiles,
    `Audio file resources leaked: created ${createdFiles}, disposed ${disposedFiles}`);

  if (typeof global.gc === 'function') global.gc();
  const finalMemory = process.memoryUsage();
  const initialRss = memorySamples[0]?.rssMiB ?? (process.memoryUsage().rss / MiB);
  const finalRssMiB = finalMemory.rss / MiB;
  const heapGrowthMiB = Math.max(0, (finalMemory.heapUsed / MiB) - (memorySamples[0]?.heapUsedMiB ?? finalMemory.heapUsed / MiB));
  check(finalRssMiB - initialRss < 512, 'Resident memory grew by more than 512 MiB.');
  check(heapGrowthMiB < 128, 'Retained heap grew by more than 128 MiB after cleanup.');

  histogram.disable();
  const summary = {
    durationSeconds: Number(elapsedSeconds.toFixed(1)),
    cycles,
    successfulStarts,
    expectedFaults,
    recoveredFaults,
    runtimeErrors,
    runtimeRecoveries,
    interruptions,
    interruptionRecoveries,
    renderedLessons: renderSamples,
    renderMedianMs: Number(percentile(renderTimes, 0.5).toFixed(1)),
    renderP95Ms: Number(percentile(renderTimes, 0.95).toFixed(1)),
    renderMaxMs: Number(renderMaxMs.toFixed(1)),
    rendersOver500ms: renderSlowCount,
    maxPlayerListeners: maxListenerCount,
    createdAudioFiles: createdFiles,
    disposedAudioFiles: disposedFiles,
    maxRssMiB: Number((maxRssBytes / MiB).toFixed(1)),
    maxHeapMiB: Number((maxHeapBytes / MiB).toFixed(1)),
    maxEventLoopP99Ms: Number(maxEventLoopP99Ms.toFixed(1)),
    maxEventLoopDelayMs: Number(maxEventLoopDelayMs.toFixed(1)),
    finalRssMiB: Number(finalRssMiB.toFixed(1)),
    finalHeapMiB: Number((finalMemory.heapUsed / MiB).toFixed(1)),
    finalCache: finalCache,
    memorySamples: memorySamples.length,
    status: 'PASS',
  };
  if (reportPath) appendFileSync(reportPath, JSON.stringify({ type: 'summary', ...summary }) + '\n');
  console.log('AUDIO_SOAK_RESULT ' + JSON.stringify(summary));
}

main().catch((error) => {
  histogram.disable();
  releaseActivePlayback();
  audioFileCache.clear();
  console.error('AUDIO_SOAK_FAILED ' + errorMessage(error));
  process.exitCode = 1;
});
