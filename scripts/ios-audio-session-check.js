'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = process.cwd();

const header = fs.readFileSync(path.join(root, 'native/ios-audio/AudioUnitAudioOutput.h'), 'utf8');
const output = fs.readFileSync(path.join(root, 'native/ios-audio/AudioUnitAudioOutput.mm'), 'utf8');
const screen = fs.readFileSync(path.join(root, 'src/app/electronic.tsx'), 'utf8');
const plugin = fs.readFileSync(path.join(root, 'plugins/withNativeAudio.js'), 'utf8');

let failures = 0;
function check(name, condition) {
  console.log(`${condition ? 'OK   ' : 'FAIL '}${name}`);
  if (!condition) failures += 1;
}

const renderStart = output.indexOf('OSStatus AudioUnitAudioOutput::render(');
const renderEnd = output.indexOf('bool AudioUnitAudioOutput::isRunning(', renderStart);
const render = renderStart >= 0 && renderEnd > renderStart
  ? output.slice(renderStart, renderEnd)
  : '';
const runningStart = output.indexOf('bool AudioUnitAudioOutput::isRunning(');
const runningEnd = output.indexOf('std::int32_t AudioUnitAudioOutput::sampleRateHz', runningStart);
const running = runningStart >= 0 && runningEnd > runningStart
  ? output.slice(runningStart, runningEnd)
  : '';
const stopStart = output.indexOf('void AudioUnitAudioOutput::stop()');
const stopEnd = output.indexOf('OSStatus AudioUnitAudioOutput::renderCallback', stopStart);
const stop = stopStart >= 0 && stopEnd > stopStart
  ? output.slice(stopStart, stopEnd)
  : '';

check('iOS output owns shared atomic state, avoiding callbacks that capture the output object',
  header.includes('std::shared_ptr<std::atomic<bool>> sessionInvalidated_') &&
  header.includes('std::shared_ptr<std::atomic<bool>> sessionObserverArmed_') &&
  output.includes('const auto invalidated = sessionInvalidated_') &&
  output.includes('const auto armed = sessionObserverArmed_'));
check('AVAudioSession interruptions invalidate the active native stream',
  output.includes('AVAudioSessionInterruptionNotification') &&
  output.includes('AVAudioSessionInterruptionTypeBegan') &&
  output.includes('invalidated->store(true, std::memory_order_release)'));
check('audio route changes invalidate the active native stream',
  output.includes('AVAudioSessionRouteChangeNotification'));
check('observers are armed only for a started output and removed with the owner',
  output.includes('sessionObserverArmed_->store(true') && output.includes('std::memory_order_release') &&
  stop.includes('sessionObserverArmed_->store(false') && stop.includes('std::memory_order_release') &&
  output.includes('sessionObservers_.reset()') &&
  output.includes('[center removeObserver:interruption]') &&
  output.includes('[center removeObserver:routeChange]'));
check('render callback writes silence after invalidation without locking or allocating',
  render.includes('sessionInvalidated_->load(std::memory_order_acquire)') &&
  render.includes('std::fill_n(dst') &&
  !['new ', 'malloc(', 'calloc(', 'realloc(', 'free(', 'mutex', 'sleep(', 'printf(', 'fprintf(', 'std::cout', 'ofstream', 'ifstream', 'fopen(', 'fread(', 'fwrite('].some((token) => render.includes(token)));
check('status polling consumes invalidation and tears down the stale AudioUnit off the realtime thread',
  running.includes('sessionInvalidated_->exchange(false') && running.includes('std::memory_order_acq_rel') &&
  running.includes('streamErrorCount_.fetch_add(1') &&
  running.includes('stop();'));
check('failed session setup paths release the AVAudioSession',
  output.includes('setCategory:AVAudioSessionCategoryPlayAndRecord') &&
  output.includes('if(![session setActive:YES error:&error]){stop();return false;}') &&
  output.includes('if(!std::isfinite(actualRate)||actualRate<kMinRate||actualRate>kMaxRate){stop();return false;}') &&
  output.includes('if(!component||AudioComponentInstanceNew(component,&unit_)!=noErr){stop();return false;}'));
check('electronic keyboard clears stuck note UI and asks the user to reconnect after an external session stop',
  screen.includes('wasRunning.current && !current.running') &&
  screen.includes('activeIds.current.clear();') &&
  screen.includes("setActiveNotes(new Set())") &&
  screen.includes('Повторить подключение аудио'));
check('Expo plugin registers native Xcode sources in exactly one mod pass',
  plugin.split('withXcodeProject(config').length - 1 === 1);

if (failures > 0) {
  process.exitCode = 1;
} else {
  console.log('iOS AudioSession interruption and route-change checks passed.');
}
