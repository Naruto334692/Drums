import {
  isValidNativeAudioConfig,
  isValidNativePluckCommand,
} from '../src/lib/nativeAudioValidation';

let failures = 0;

function check(name: string, value: boolean): void {
  console.log(`${value ? 'OK   ' : 'FAIL '}${name}`);
  if (!value) failures += 1;
}

const validCommand = {
  startFrame: 128,
  frequencyHz: 440,
  gain: 0.4,
  pan: -0.5,
  seed: 7,
};

check(
  'accepts standard audio configuration',
  isValidNativeAudioConfig({sampleRateHz: 48000, bufferFrames: 128}),
);
check(
  'accepts sample-rate and buffer boundaries',
  isValidNativeAudioConfig({sampleRateHz: 8000, bufferFrames: 16}) &&
    isValidNativeAudioConfig({sampleRateHz: 192000, bufferFrames: 4096}),
);
check(
  'rejects invalid sample rate and buffer size',
  !isValidNativeAudioConfig({sampleRateHz: 1000, bufferFrames: 128}) &&
    !isValidNativeAudioConfig({sampleRateHz: 48000, bufferFrames: 3}),
);
check(
  'accepts valid sample-frame pluck',
  isValidNativePluckCommand(validCommand, 48000),
);
check(
  'accepts maximum JavaScript safe frame index',
  isValidNativePluckCommand(
    {...validCommand, startFrame: Number.MAX_SAFE_INTEGER},
    48000,
  ),
);
check(
  'rejects unsafe frame number',
  !isValidNativePluckCommand(
    {...validCommand, startFrame: Number.MAX_SAFE_INTEGER + 1},
    48000,
  ),
);
check(
  'rejects out-of-band frequency',
  !isValidNativePluckCommand({...validCommand, frequencyHz: 24000}, 48000),
);
check(
  'rejects invalid gain, pan and seed',
  !isValidNativePluckCommand({...validCommand, gain: 2.1}, 48000) &&
    !isValidNativePluckCommand({...validCommand, pan: 1.1}, 48000) &&
    !isValidNativePluckCommand({...validCommand, seed: -1}, 48000),
);

console.log(
  failures === 0
    ? 'All native audio bridge checks passed.'
    : `Native audio bridge checks failed: ${failures}`,
);
if (failures > 0) process.exitCode = 1;
