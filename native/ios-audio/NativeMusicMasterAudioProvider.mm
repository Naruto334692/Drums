#import "NativeMusicMasterAudioProvider.h"
#import <ReactCommon/CallInvoker.h>
#import <ReactCommon/TurboModule.h>
#import "../turbo/NativeMusicMasterAudio.h"
@implementation NativeMusicMasterAudioProvider
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeMusicMasterAudio>(params.jsInvoker);
}
@end
