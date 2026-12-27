cmake_minimum_required(VERSION 3.22.1)
project(dv_espeak)

set(DV_TTS_CACHE "${CMAKE_CURRENT_SOURCE_DIR}/../../../../.tts-cache")
set(ESPEAK_SRC "${DV_TTS_CACHE}/espeak-ng")
if(NOT EXISTS "${ESPEAK_SRC}/CMakeLists.txt")
  message(FATAL_ERROR "Falta ${ESPEAK_SRC}. Corre bash scripts/fetch-piper-daniela.sh")
endif()

set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
set(ENABLE_TESTS OFF CACHE BOOL "" FORCE)
set(COMPILE_INTONATIONS OFF CACHE BOOL "" FORCE)
set(USE_ASYNC OFF CACHE BOOL "" FORCE)
set(USE_MBROLA OFF CACHE BOOL "" FORCE)
set(USE_LIBSONIC OFF CACHE BOOL "" FORCE)
set(USE_LIBPCAUDIO OFF CACHE BOOL "" FORCE)
set(USE_KLATT OFF CACHE BOOL "" FORCE)
set(USE_SPEECHPLAYER OFF CACHE BOOL "" FORCE)

add_subdirectory("${ESPEAK_SRC}" espeak-ng-build)

add_library(dv_espeak SHARED dv_espeak_jni.c)
target_include_directories(dv_espeak PRIVATE
  "${ESPEAK_SRC}/src/include"
  "${ESPEAK_SRC}/src/include/espeak-ng"
)
target_link_libraries(dv_espeak espeak-ng log)
