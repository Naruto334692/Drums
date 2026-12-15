cmake_minimum_required(VERSION 3.16)
project(music_master_audio_core LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(music_master_audio_core STATIC
  src/audio_core.cpp
  src/realtime_engine.cpp
  src/realtime_synth.cpp
)
target_include_directories(music_master_audio_core PUBLIC include)

if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
  target_compile_options(music_master_audio_core PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()

enable_testing()

add_executable(music_master_audio_core_tests tests/audio_core_test.cpp)
target_link_libraries(music_master_audio_core_tests PRIVATE music_master_audio_core)
if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
  target_compile_options(music_master_audio_core_tests PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME music_master_audio_core_tests COMMAND music_master_audio_core_tests)

add_executable(music_master_realtime_engine_tests tests/realtime_engine_test.cpp)
target_link_libraries(music_master_realtime_engine_tests PRIVATE music_master_audio_core)
if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
  target_compile_options(music_master_realtime_engine_tests PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME music_master_realtime_engine_tests COMMAND music_master_realtime_engine_tests)

add_executable(music_master_realtime_synth_tests tests/realtime_synth_test.cpp)
target_link_libraries(music_master_realtime_synth_tests PRIVATE music_master_audio_core)
if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
  target_compile_options(music_master_realtime_synth_tests PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()
add_test(NAME music_master_realtime_synth_tests COMMAND music_master_realtime_synth_tests)
