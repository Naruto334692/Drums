cmake_minimum_required(VERSION 3.13)
project(appmodules)

# Keep React Native's generated Codegen/autolinking targets and add our audio
# implementation to the application C++ library.
include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

find_package(oboe REQUIRED CONFIG)

target_sources(${CMAKE_PROJECT_NAME} PRIVATE
  ../../../../../native/audio-core/src/audio_core.cpp
  ../../../../../native/audio-core/src/realtime_engine.cpp
  ../../../../../native/audio-core/src/realtime_synth.cpp
  ../../../../../native/android-audio/OboeAudioOutput.cpp
  ../../../../../native/turbo/NativeMusicMasterAudio.cpp
)

target_include_directories(${CMAKE_PROJECT_NAME} PUBLIC
  ../../../../../native/audio-core/include
  ../../../../../native/android-audio
  ../../../../../native/turbo
)

target_compile_features(${CMAKE_PROJECT_NAME} PRIVATE cxx_std_17)
target_link_libraries(${CMAKE_PROJECT_NAME} PRIVATE oboe::oboe)
