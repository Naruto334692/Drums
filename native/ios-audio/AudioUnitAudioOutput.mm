#include "AudioUnitAudioOutput.h"
#include <AVFoundation/AVFoundation.h>
#include <algorithm>
#include <cmath>
#include <memory>

namespace music_master::ios_audio {
namespace {
constexpr std::int32_t kMinRate=8000,kMaxRate=192000,kMinFrames=16;
}
struct AudioUnitAudioOutput::SessionObservers {
  id interruption{nil};
  id routeChange{nil};
  ~SessionObservers() {
    NSNotificationCenter* center = [NSNotificationCenter defaultCenter];
    if (interruption) [center removeObserver:interruption];
    if (routeChange) [center removeObserver:routeChange];
  }
};

AudioUnitAudioOutput::AudioUnitAudioOutput() = default;
AudioUnitAudioOutput::~AudioUnitAudioOutput() {
  stop();
  sessionObservers_.reset();
}

bool AudioUnitAudioOutput::installSessionObservers() noexcept {
  if (sessionObservers_) return true;
  try {
    auto observers = std::make_unique<SessionObservers>();
    NSNotificationCenter* center = [NSNotificationCenter defaultCenter];
    const auto invalidated = sessionInvalidated_;
    const auto armed = sessionObserverArmed_;
    observers->interruption = [center
        addObserverForName:AVAudioSessionInterruptionNotification
                    object:[AVAudioSession sharedInstance]
                     queue:[NSOperationQueue mainQueue]
                usingBlock:^(NSNotification* notification) {
      const auto type = static_cast<AVAudioSessionInterruptionType>(
          [notification.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue]);
      if (type == AVAudioSessionInterruptionTypeBegan &&
          armed->load(std::memory_order_acquire)) {
        invalidated->store(true, std::memory_order_release);
      }
    }];
    observers->routeChange = [center
        addObserverForName:AVAudioSessionRouteChangeNotification
                    object:[AVAudioSession sharedInstance]
                     queue:[NSOperationQueue mainQueue]
                usingBlock:^(NSNotification*) {
      if (armed->load(std::memory_order_acquire)) {
        invalidated->store(true, std::memory_order_release);
      }
    }];
    if (!observers->interruption || !observers->routeChange) return false;
    sessionObservers_ = std::move(observers);
    return true;
  } catch (...) {
    return false;
  }
}
bool AudioUnitAudioOutput::prepare(std::int32_t rate,std::int32_t frames) noexcept {
  stop();
  callbackCount_.store(0);processedFrames_.store(0);silenceFrames_.store(0);
  callbackFailureCount_.store(0);streamErrorCount_.store(0);
  if(rate<kMinRate||rate>kMaxRate||frames<kMinFrames||frames>kMaxCallbackFrames)return false;
  @autoreleasepool {
    AVAudioSession* session=[AVAudioSession sharedInstance];
    NSError* error=nil;
    AVAudioSessionCategoryOptions options=AVAudioSessionCategoryOptionDefaultToSpeaker|AVAudioSessionCategoryOptionAllowBluetooth;
    if(![session setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeMeasurement options:options error:&error]){stop();return false;}
    (void)[session setPreferredSampleRate:rate error:nil];
    (void)[session setPreferredIOBufferDuration:static_cast<double>(frames)/rate error:nil];
    if(![session setActive:YES error:&error]){stop();return false;}
    if(!installSessionObservers()){stop();return false;}
    const double actualRate=session.sampleRate;
    if(!std::isfinite(actualRate)||actualRate<kMinRate||actualRate>kMaxRate){stop();return false;}
    sampleRateHz_.store(static_cast<std::int32_t>(std::llround(actualRate)));
    estimatedLatencyMs_=(session.outputLatency+session.IOBufferDuration)*1000.0;
  }
  AudioComponentDescription description{};
  description.componentType=kAudioUnitType_Output;
  description.componentSubType=kAudioUnitSubType_RemoteIO;
  description.componentManufacturer=kAudioUnitManufacturer_Apple;
  AudioComponent component=AudioComponentFindNext(nullptr,&description);
  if(!component||AudioComponentInstanceNew(component,&unit_)!=noErr){stop();return false;}
  AudioStreamBasicDescription format{};
  format.mSampleRate=sampleRateHz_.load();
  format.mFormatID=kAudioFormatLinearPCM;
  format.mFormatFlags=kAudioFormatFlagIsFloat|kAudioFormatFlagIsPacked;
  format.mBytesPerPacket=sizeof(float)*2;
  format.mFramesPerPacket=1;
  format.mBytesPerFrame=sizeof(float)*2;
  format.mChannelsPerFrame=2;
  format.mBitsPerChannel=sizeof(float)*8;
  if(AudioUnitSetProperty(unit_,kAudioUnitProperty_StreamFormat,kAudioUnitScope_Input,0,&format,sizeof(format))!=noErr){stop();return false;}
  AURenderCallbackStruct callback{&AudioUnitAudioOutput::renderCallback,this};
  if(AudioUnitSetProperty(unit_,kAudioUnitProperty_SetRenderCallback,kAudioUnitScope_Input,0,&callback,sizeof(callback))!=noErr){stop();return false;}
  engine_=std::make_unique<audio::RealtimePluckedStringEngine>(static_cast<float>(format.mSampleRate));
  synth_=std::make_unique<audio::RealtimeElectronicSynth>(static_cast<float>(format.mSampleRate));
  if(!engine_->isValid()||!synth_->isValid()||AudioUnitInitialize(unit_)!=noErr){stop();return false;}
  if(sessionInvalidated_->load(std::memory_order_acquire)){stop();return false;}
  sessionObserverArmed_->store(true,std::memory_order_release);
  if(AudioOutputUnitStart(unit_)!=noErr){stop();return false;}
  requestedBufferFrames_.store(frames);
  bufferFrames_.store(frames);
  running_.store(true,std::memory_order_release);
  if(sessionInvalidated_->load(std::memory_order_acquire)){stop();return false;}
  return true;
}
bool AudioUnitAudioOutput::schedulePluck(std::uint64_t f,float hz,float g,float p,std::uint32_t seed,std::uint32_t id) noexcept{return running_.load(std::memory_order_acquire)&&engine_&&engine_->schedulePluck(f,hz,g,p,seed,id);}
bool AudioUnitAudioOutput::schedulePluckRelease(std::uint64_t f,std::uint32_t id,std::uint32_t n) noexcept{return running_.load(std::memory_order_acquire)&&engine_&&engine_->schedulePluckRelease(f,id,n);}
bool AudioUnitAudioOutput::canSchedulePlucks(std::size_t n) const noexcept{return running_.load(std::memory_order_acquire)&&engine_&&engine_->hasQueueCapacity(n);}
bool AudioUnitAudioOutput::scheduleTone(std::uint64_t f,std::uint32_t id,float hz,float g,float p,audio::SynthWaveform w) noexcept{return running_.load(std::memory_order_acquire)&&synth_&&synth_->scheduleNoteOn(f,id,hz,g,p,w);}
bool AudioUnitAudioOutput::releaseTone(std::uint64_t f,std::uint32_t id) noexcept{return running_.load(std::memory_order_acquire)&&synth_&&synth_->scheduleNoteOff(f,id);}
void AudioUnitAudioOutput::stop() noexcept{
  sessionObserverArmed_->store(false,std::memory_order_release);
  sessionInvalidated_->store(false,std::memory_order_release);
  running_.store(false,std::memory_order_release);
  if(unit_){(void)AudioOutputUnitStop(unit_);(void)AudioUnitUninitialize(unit_);(void)AudioComponentInstanceDispose(unit_);unit_=nullptr;}
  engine_.reset();synth_.reset();sampleRateHz_.store(0);bufferFrames_.store(0);requestedBufferFrames_.store(0);activeVoiceCount_.store(0);
  @autoreleasepool{(void)[[AVAudioSession sharedInstance] setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];}
}
OSStatus AudioUnitAudioOutput::renderCallback(void* context,AudioUnitRenderActionFlags*,const AudioTimeStamp*,UInt32,UInt32 frames,AudioBufferList* output) noexcept{
  return static_cast<AudioUnitAudioOutput*>(context)->render(output,frames);
}
OSStatus AudioUnitAudioOutput::render(AudioBufferList* output,UInt32 frames) noexcept{
  callbackCount_.fetch_add(1,std::memory_order_relaxed);
  if(!output||output->mNumberBuffers<1||!output->mBuffers[0].mData||frames==0||frames>kMaxCallbackFrames||\n     output->mBuffers[0].mDataByteSize<frames*sizeof(float)*2){callbackFailureCount_.fetch_add(1);return noErr;}
  auto* dst=static_cast<float*>(output->mBuffers[0].mData);
  const auto silence=[&](){std::fill_n(dst,static_cast<std::size_t>(frames)*2,0.0F);silenceFrames_.fetch_add(frames);callbackFailureCount_.fetch_add(1);activeVoiceCount_.store(0);};
  if(sessionInvalidated_->load(std::memory_order_acquire)){
    std::fill_n(dst,static_cast<std::size_t>(frames)*2,0.0F);
    silenceFrames_.fetch_add(frames,std::memory_order_relaxed);
    activeVoiceCount_.store(0,std::memory_order_release);
    return noErr;
  }
  if(!engine_||!synth_){silence();return noErr;}
  audio::RealtimeEngineStats a{};audio::RealtimeSynthStats b{};
  if(!engine_->renderBlock(frames,left_.data(),right_.data(),&a)||!synth_->renderBlock(frames,synthLeft_.data(),synthRight_.data(),&b)||
     !audio::mixStereoWithSoftLimit(left_.data(),right_.data(),synthLeft_.data(),synthRight_.data(),frames,dst)){silence();return noErr;}
  activeVoiceCount_.store(a.activeVoices+b.activeVoices,std::memory_order_release);
  processedFrames_.fetch_add(frames,std::memory_order_relaxed);
  return noErr;
}
bool AudioUnitAudioOutput::isRunning() noexcept{
  if(sessionInvalidated_->exchange(false,std::memory_order_acq_rel)){
    streamErrorCount_.fetch_add(1,std::memory_order_relaxed);
    stop();
    return false;
  }
  return running_.load(std::memory_order_acquire);
}
std::int32_t AudioUnitAudioOutput::sampleRateHz()const noexcept{return sampleRateHz_.load();}
std::int32_t AudioUnitAudioOutput::bufferFrames()const noexcept{return bufferFrames_.load();}
std::int32_t AudioUnitAudioOutput::requestedBufferFrames()const noexcept{return requestedBufferFrames_.load();}
std::int32_t AudioUnitAudioOutput::framesPerBurst()const noexcept{return 0;}
std::int32_t AudioUnitAudioOutput::bufferCapacityFrames()const noexcept{return 0;}
bool AudioUnitAudioOutput::bufferTunerAvailable()const noexcept{return false;}
std::uint32_t AudioUnitAudioOutput::activeVoiceCount()const noexcept{return activeVoiceCount_.load();}
std::uint64_t AudioUnitAudioOutput::currentFrame()const noexcept{return synth_?synth_->currentFrame():(engine_?engine_->currentFrame():0);}
std::uint32_t AudioUnitAudioOutput::callbackCount()const noexcept{return callbackCount_.load();}
std::uint32_t AudioUnitAudioOutput::processedFrames()const noexcept{return processedFrames_.load();}
std::uint32_t AudioUnitAudioOutput::silenceFrames()const noexcept{return silenceFrames_.load();}
std::uint32_t AudioUnitAudioOutput::callbackFailureCount()const noexcept{return callbackFailureCount_.load();}
std::uint32_t AudioUnitAudioOutput::streamErrorCount()const noexcept{return streamErrorCount_.load();}
double AudioUnitAudioOutput::estimatedLatencyMs()noexcept{return isRunning()?estimatedLatencyMs_:-1.0;}
std::int32_t AudioUnitAudioOutput::xRunCount()noexcept{return -1;}
} // namespace music_master::ios_audio
