import {
  canRetryInstrumentMonoPlayback,
  runWithInstrumentMonoFallback,
} from '../src/music/instrumentAudioFallback';

function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) throw new Error(name);
}

async function main(): Promise<void> {
  const eligible = {
    platform: 'android',
    cancelled: false,
    requestIsCurrent: true,
    sourceChannels: 2,
  };
  check('active Android stereo lesson is eligible for mono compatibility retry',
    canRetryInstrumentMonoPlayback(eligible));
  check('iOS never uses the Android mono fallback',
    !canRetryInstrumentMonoPlayback({ ...eligible, platform: 'ios' }));
  check('web never uses the Android mono fallback',
    !canRetryInstrumentMonoPlayback({ ...eligible, platform: 'web' }));
  check('cancelled playback cannot start a fallback attempt',
    !canRetryInstrumentMonoPlayback({ ...eligible, cancelled: true }));
  check('stale playback request cannot start a fallback attempt',
    !canRetryInstrumentMonoPlayback({ ...eligible, requestIsCurrent: false }));
  check('mono sources are not converted or retried again',
    !canRetryInstrumentMonoPlayback({ ...eligible, sourceChannels: 1 }));
  check('invalid channel counts are not eligible',
    !canRetryInstrumentMonoPlayback({ ...eligible, sourceChannels: 0 }));

  const stereoOnly = await runWithInstrumentMonoFallback({
    canRetry: () => true,
    tryStereo: async () => 'stereo-ready',
    releaseFailedAttempt: () => { throw new Error('Successful stereo must not be released'); },
    tryMono: async () => { throw new Error('Mono must not be attempted after stereo success'); },
  });
  check('successful stereo playback does not invoke mono fallback', stereoOnly === 'stereo-ready');

  const stereoFailure = new Error('stereo player failed');
  let monoAttempted = false;
  let cleanupWithoutEligibility = 0;
  let preservedOriginalError = false;
  try {
    await runWithInstrumentMonoFallback({
      canRetry: () => false,
      tryStereo: async () => { throw stereoFailure; },
      releaseFailedAttempt: () => { cleanupWithoutEligibility++; },
      tryMono: async () => { monoAttempted = true; return 'unexpected'; },
    });
  } catch (error) {
    preservedOriginalError = error === stereoFailure;
  }
  check('ineligible stereo failure is returned without disguising the original error',
    preservedOriginalError);
  check('ineligible stereo failure never creates a mono player',
    !monoAttempted && cleanupWithoutEligibility === 0);

  const events: string[] = [];
  const fallbackResult = await runWithInstrumentMonoFallback({
    canRetry: () => true,
    tryStereo: async () => { events.push('stereo'); throw new Error('stereo not supported'); },
    releaseFailedAttempt: () => { events.push('release-stereo'); },
    tryMono: async () => { events.push('mono'); return 'mono-ready'; },
  });
  check('Android compatibility fallback releases stereo before starting mono',
    events.join(',') === 'stereo,release-stereo,mono');
  check('successful mono fallback returns a ready player', fallbackResult === 'mono-ready');

  const startupEvents: string[] = [];
  const startupFallback = await runWithInstrumentMonoFallback({
    canRetry: () => true,
    tryStereo: async () => {
      startupEvents.push('stereo-create-load-play');
      throw new Error('stereo playback never started');
    },
    releaseFailedAttempt: () => { startupEvents.push('release-stereo-player-and-file'); },
    tryMono: async () => {
      startupEvents.push('mono-create-load-play');
      return 'mono-playing';
    },
  });
  check('mono fallback can recover failures from the complete stereo startup sequence',
    startupFallback === 'mono-playing' &&
    startupEvents.join(',') === 'stereo-create-load-play,release-stereo-player-and-file,mono-create-load-play');

  const failureEvents: string[] = [];
  let combinedFailure = false;
  try {
    await runWithInstrumentMonoFallback({
      canRetry: () => true,
      tryStereo: async () => { failureEvents.push('stereo'); throw new Error('stereo failed'); },
      releaseFailedAttempt: () => { failureEvents.push('cleanup'); },
      tryMono: async () => { failureEvents.push('mono'); throw new Error('mono failed'); },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    combinedFailure = message.includes('stereo failed') && message.includes('mono failed');
  }
  check('failed mono fallback reports both stereo and mono causes', combinedFailure);
  check('failed mono fallback cleans up both native attempts',
    failureEvents.join(',') === 'stereo,cleanup,mono,cleanup');

  console.log('All instrument mono fallback regression checks passed.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
