import {
  elapsedMilliseconds,
  formatAudioStartupMetrics,
  type AudioStartupMetrics,
} from '../src/music/audioStartupMetrics';

function check(name: string, condition: boolean): void {
  console.log((condition ? 'OK   ' : 'FAIL ') + name);
  if (!condition) throw new Error(name);
}

check('elapsed time keeps fractional milliseconds',
  elapsedMilliseconds(10, 21.27) === 11.3);
check('negative elapsed time is clamped to zero',
  elapsedMilliseconds(25, 20) === 0);
check('invalid clock samples are safely clamped',
  elapsedMilliseconds(Number.NaN, Number.POSITIVE_INFINITY) === 0);

const sample: AudioStartupMetrics = {
  mode: 'stereo',
  renderMs: 14.6,
  wavPersistMs: 2.3,
  audioSessionMs: 31.2,
  playerReadyMs: 180.4,
  playConfirmationMs: 201.1,
  progressConfirmationMs: 200.2,
  toPlayingMs: 430.7,
  toProgressMs: 630.9,
  playingConfirmed: true,
  progressConfirmed: true,
};
const formatted = formatAudioStartupMetrics(sample);
check('summary exposes tap-to-playing and progress milestones',
  formatted.includes('От Play до playing: 431 мс') &&
  formatted.includes('до движения позиции: 631 мс'));
check('summary exposes render, file, session and player-readiness timings',
  formatted.includes('PCM / кэш рендера 15 мс') &&
  formatted.includes('WAV кэш / запись 2 мс') &&
  formatted.includes('аудиосессия 31 мс') &&
  formatted.includes('готовность плеера 180 мс'));
check('summary marks software timings as distinct from acoustic latency',
  formatted.includes('не измерение акустической задержки'));
check('summary includes transport type',
  formatted.includes('аудиоканал: stereo'));

const failed = formatAudioStartupMetrics({
  ...sample,
  failedStage: 'загрузка WAV',
  playingConfirmed: false,
  progressConfirmed: false,
});
check('failed startup stage remains visible in local diagnostics',
  failed.includes('сбой: загрузка WAV'));
check('unreached playback milestones are never shown as zero-millisecond success',
  failed.includes('От Play до playing: не подтверждено') &&
  failed.includes('до движения позиции: не подтверждено') &&
  failed.includes('ожидание playing не подтверждено') &&
  failed.includes('ожидание движения позиции не подтверждено'));
const invalid = formatAudioStartupMetrics({
  ...sample,
  renderMs: Number.NaN,
  toPlayingMs: -5,
});
check('non-finite and negative timing values never leak to the UI',
  invalid.includes('PCM / кэш рендера 0 мс') && invalid.includes('От Play до playing: 0 мс'));

console.log('All local audio startup metrics checks passed.');
