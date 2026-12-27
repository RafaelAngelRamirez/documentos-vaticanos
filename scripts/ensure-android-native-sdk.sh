#!/usr/bin/env bash
# NDK 26.1.10909125 y CMake 3.22.1 para el JNI de Piper.
# El runner compartido no trae cmake en el PATH. Este script no instala
# paquetes del host: usa el SDK de Android, escribible, o deja que Gradle
# instale si las licencias ya están.
set -euo pipefail

NDK_VER="26.1.10909125"
CMAKE_VER="3.22.1"
LICENSE_HASH="24333f8a63b6825ea9c5514f83c2829b004d1fee"

if [[ -z "${ANDROID_HOME:-}" || ! -d "${ANDROID_HOME}" ]]; then
  echo "ERROR: ANDROID_HOME no apunta a un SDK de Android" >&2
  exit 1
fi

ndk_ok() {
  [[ -d "${ANDROID_HOME}/ndk/${NDK_VER}" ]]
}

cmake_ok() {
  [[ -x "${ANDROID_HOME}/cmake/${CMAKE_VER}/bin/cmake" ]]
}

if ndk_ok && cmake_ok; then
  echo "==> NDK ${NDK_VER} y CMake ${CMAKE_VER} ya están en ${ANDROID_HOME}"
  exit 0
fi

writable=0
if [[ -w "${ANDROID_HOME}" ]]; then
  writable=1
fi

if [[ "$writable" -eq 1 ]]; then
  mkdir -p "${ANDROID_HOME}/licenses"
  lic="${ANDROID_HOME}/licenses/android-sdk-license"
  if [[ ! -f "$lic" ]] || ! grep -qx "$LICENSE_HASH" "$lic"; then
    echo "==> licencia android-sdk-license en ${ANDROID_HOME}"
    printf '%s\n' "$LICENSE_HASH" >>"$lic"
  fi
fi

find_sdkmanager() {
  local cand
  for cand in \
    "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" \
    "${ANDROID_HOME}/cmdline-tools/bin/sdkmanager" \
    "${ANDROID_HOME}/tools/bin/sdkmanager" \
    "$(dirname "${ANDROID_HOME}")/cmdline-tools/latest/bin/sdkmanager"; do
    if [[ -x "$cand" ]]; then
      echo "$cand"
      return 0
    fi
  done
  if command -v sdkmanager >/dev/null 2>&1; then
    command -v sdkmanager
    return 0
  fi
  return 1
}

SDKMANAGER="$(find_sdkmanager || true)"
if [[ -n "$SDKMANAGER" && "$writable" -eq 1 ]]; then
  echo "==> sdkmanager NDK ${NDK_VER} y CMake ${CMAKE_VER}"
  yes | "$SDKMANAGER" --sdk_root="${ANDROID_HOME}" --licenses >/dev/null || true
  "$SDKMANAGER" --sdk_root="${ANDROID_HOME}" \
    "ndk;${NDK_VER}" "cmake;${CMAKE_VER}"
fi

if ndk_ok && cmake_ok; then
  echo "==> NDK ${NDK_VER} y CMake ${CMAKE_VER} listos"
  exit 0
fi

if [[ "$writable" -eq 0 ]]; then
  echo "ERROR: faltan NDK ${NDK_VER} o CMake ${CMAKE_VER} y ${ANDROID_HOME} no es escribible" >&2
  echo "ERROR: el volumen del SDK tiene que traer esos paquetes o permitir instalarlos" >&2
  exit 1
fi

echo "==> NDK/CMake de Android aún no están; Gradle puede instalarlos si la licencia vale"
exit 0
