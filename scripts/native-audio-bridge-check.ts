import {
  isValidNativeAudioConfig, isValidNativePluckCommand, isValidNativePluckRelease,
  isValidNativeToneCommand, isValidNativeToneRelease,
} from '../src/lib/nativeAudioValidation';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log(`${value ? 'OK   ' : 'FAIL '}${name}`);
  if (!value) failures += 1;
}
const pluck = {startFrame:128,frequencyHz:440,gain:0.4,pan:-0.5,seed:7,voiceId:1};
const pluckRelease = {startFrame:512,voiceId:1,releaseFrames:128};
const tone = {startFrame:256,voiceId:42,frequencyHz:440,gain:0.32,pan:0,waveform:0 as const};

check('accepts standard audio configuration',
  isValidNativeAudioConfig({sampleRateHz:48000,bufferFrames:128}));
check('accepts sample-rate and buffer boundaries',
  isValidNativeAudioConfig({sampleRateHz:8000,bufferFrames:16}) &&
  isValidNativeAudioConfig({sampleRateHz:192000,bufferFrames:4096}));
check('rejects invalid sample rate and buffer size',
  !isValidNativeAudioConfig({sampleRateHz:1000,bufferFrames:128}) &&
  !isValidNativeAudioConfig({sampleRateHz:48000,bufferFrames:3}));
check('accepts valid sample-frame pluck', isValidNativePluckCommand(pluck,48000));
check('accepts maximum safe frame index',
  isValidNativePluckCommand({...pluck,startFrame:Number.MAX_SAFE_INTEGER},48000));
check('rejects unsafe pluck frame number',
  !isValidNativePluckCommand({...pluck,startFrame:Number.MAX_SAFE_INTEGER+1},48000));
check('rejects invalid pluck frequency',
  !isValidNativePluckCommand({...pluck,frequencyHz:24000},48000));
check('rejects invalid pluck gain/pan/seed/voice ID',
  !isValidNativePluckCommand({...pluck,gain:2.1},48000) &&
  !isValidNativePluckCommand({...pluck,pan:1.1},48000) &&
  !isValidNativePluckCommand({...pluck,seed:-1},48000) &&
  !isValidNativePluckCommand({...pluck,voiceId:0},48000));
check('accepts valid sample-frame pluck release', isValidNativePluckRelease(pluckRelease));
check('rejects invalid pluck release frame, ID or duration',
  !isValidNativePluckRelease({...pluckRelease,startFrame:-1}) &&
  !isValidNativePluckRelease({...pluckRelease,voiceId:0}) &&
  !isValidNativePluckRelease({...pluckRelease,releaseFrames:0}) &&
  !isValidNativePluckRelease({...pluckRelease,releaseFrames:192001}));
check('accepts electronic note-on', isValidNativeToneCommand(tone,48000));
check('accepts all four electronic waveforms',
  [0,1,2,3].every((waveform) => isValidNativeToneCommand({...tone,waveform:waveform as 0|1|2|3},48000)));
check('rejects out-of-band tone frequencies',
  !isValidNativeToneCommand({...tone,frequencyHz:5},48000) &&
  !isValidNativeToneCommand({...tone,frequencyHz:24000},48000));
check('rejects invalid voice ID, waveform, gain and pan',
  !isValidNativeToneCommand({...tone,voiceId:-1},48000) &&
  !isValidNativeToneCommand({...tone,voiceId:1.5},48000) &&
  !isValidNativeToneCommand({...tone,waveform:4 as 0},48000) &&
  !isValidNativeToneCommand({...tone,gain:2.1},48000) &&
  !isValidNativeToneCommand({...tone,pan:1.1},48000));
check('accepts valid note-off', isValidNativeToneRelease({startFrame:512,voiceId:42}));
check('rejects invalid note-off',
  !isValidNativeToneRelease({startFrame:-1,voiceId:42}) &&
  !isValidNativeToneRelease({startFrame:512,voiceId:1.5}));
console.log(failures === 0 ? 'All native audio bridge checks passed.' :
  `Native audio bridge checks failed: ${failures}`);
if (failures > 0) process.exitCode = 1;
