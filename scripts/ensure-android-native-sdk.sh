#!/usr/bin/env bash
# NDK 26.1.10909125 y CMake 3.22.1 para el JNI de Piper.
# No escribe en ANDROID_HOME ni acepta licencias ahí: ese SDK puede ser el
# volumen codice-progressio_n8n_android_sdk, compartido con Imperium.
# Arma un overlay local, lee del SDK original y, si faltan, baja los zip
# oficiales. n8n vacía /work/docvat en cada build: un zip presente solo
# evita repetir la descarga dentro de este árbol. Los zip se extraen con
# Node para conservar permisos y enlaces del NDK.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="$ROOT/frontend/android/.tts-cache"
OVERLAY="$ROOT/frontend/android/.android-sdk"
NDK_VER="26.1.10909125"
CMAKE_VER="3.22.1"
NDK_ZIP="android-ndk-r26b-linux.zip"
NDK_URL="https://dl.google.com/android/repository/${NDK_ZIP}"
NDK_SHA="ad73c0370f0b0a87d1671ed2fd5a9ac9acfd1eb5c43a7fbfbd330f85d19dd632"
NDK_BYTES=669320864
CMAKE_ZIP="cmake-${CMAKE_VER}-linux.zip"
CMAKE_URL="https://dl.google.com/android/repository/${CMAKE_ZIP}"
CMAKE_SHA="9196644852a978012caf7a4067ba1898debf6cc204c3341562771e31080d6869"
CMAKE_BYTES=22308647

if [[ -z "${ANDROID_HOME:-}" || ! -d "${ANDROID_HOME}" ]]; then
  echo "ERROR: ANDROID_HOME no apunta a un SDK de Android" >&2
  exit 1
fi

ORIG="$(cd "$ANDROID_HOME" && pwd)"
if [[ "$ORIG" == "$OVERLAY" ]]; then
  echo "ERROR: ANDROID_HOME ya es el overlay local; hay que partir del SDK original" >&2
  exit 1
fi

mkdir -p "$CACHE" "$OVERLAY"

sha256_of() {
  sha256sum "$1" | awk '{print $1}'
}

fetch_checked() {
  local url="$1" dest="$2" sha="$3" bytes="$4"
  if [[ -f "$dest" ]] && [[ "$(stat -c%s "$dest")" == "$bytes" ]] && [[ "$(sha256_of "$dest")" == "$sha" ]]; then
    echo "==> cached $(basename "$dest")"
    return 0
  fi
  echo "==> GET $url"
  curl -fL --retry 4 --retry-delay 4 -o "$dest.part" "$url"
  local got_bytes got_sha
  got_bytes=$(stat -c%s "$dest.part")
  got_sha=$(sha256_of "$dest.part")
  if [[ "$got_bytes" != "$bytes" || "$got_sha" != "$sha" ]]; then
    echo "ERROR: $(basename "$dest") no coincide (bytes=$got_bytes sha=$got_sha)" >&2
    rm -f "$dest.part"
    exit 1
  fi
  mv -f "$dest.part" "$dest"
}

link_from_orig() {
  local name="$1"
  if [[ -e "$ORIG/$name" ]]; then
    ln -sfn "$ORIG/$name" "$OVERLAY/$name"
  fi
}

# platforms, build-tools y platform-tools se leen del SDK compartido.
link_from_orig platforms
link_from_orig build-tools
link_from_orig platform-tools

# Licencias: copia local escribible. No se crea ni se añade nada en el SDK original.
if [[ -d "$OVERLAY/licenses" ]]; then
  chmod -R u+w "$OVERLAY/licenses" || true
fi
rm -rf "$OVERLAY/licenses"
if [[ -d "$ORIG/licenses" ]]; then
  mkdir -p "$OVERLAY/licenses"
  cp -a "$ORIG/licenses/." "$OVERLAY/licenses/"
  chmod -R u+w "$OVERLAY/licenses"
fi

ndk_ready() {
  [[ -f "$1/source.properties" ]] && grep -q "Pkg.Revision = ${NDK_VER}" "$1/source.properties"
}

cmake_ready() {
  [[ -x "$1/bin/cmake" ]]
}

if ndk_ready "$OVERLAY/ndk/${NDK_VER}"; then
  echo "==> NDK ${NDK_VER} ya está en el overlay"
elif ndk_ready "$ORIG/ndk/${NDK_VER}"; then
  echo "==> NDK ${NDK_VER} se lee del SDK original"
  mkdir -p "$OVERLAY/ndk"
  ln -sfn "$ORIG/ndk/${NDK_VER}" "$OVERLAY/ndk/${NDK_VER}"
else
  echo "==> NDK ${NDK_VER} no está en el SDK; se baja el zip oficial al overlay"
  fetch_checked "$NDK_URL" "$CACHE/$NDK_ZIP" "$NDK_SHA" "$NDK_BYTES"
  rm -rf "$OVERLAY/ndk/${NDK_VER}" "$CACHE/ndk-extract"
  mkdir -p "$CACHE/ndk-extract" "$OVERLAY/ndk"
  node "$ROOT/scripts/extract-zip.js" "$CACHE/$NDK_ZIP" "$CACHE/ndk-extract"
  if [[ ! -d "$CACHE/ndk-extract/android-ndk-r26b" ]]; then
    echo "ERROR: el zip del NDK no dejó android-ndk-r26b" >&2
    exit 1
  fi
  mv "$CACHE/ndk-extract/android-ndk-r26b" "$OVERLAY/ndk/${NDK_VER}"
  rm -rf "$CACHE/ndk-extract"
  if ! ndk_ready "$OVERLAY/ndk/${NDK_VER}"; then
    echo "ERROR: el NDK extraído no es ${NDK_VER}" >&2
    exit 1
  fi
fi

if cmake_ready "$OVERLAY/cmake/${CMAKE_VER}"; then
  echo "==> CMake ${CMAKE_VER} ya está en el overlay"
elif cmake_ready "$ORIG/cmake/${CMAKE_VER}"; then
  echo "==> CMake ${CMAKE_VER} se lee del SDK original"
  mkdir -p "$OVERLAY/cmake"
  ln -sfn "$ORIG/cmake/${CMAKE_VER}" "$OVERLAY/cmake/${CMAKE_VER}"
else
  echo "==> CMake ${CMAKE_VER} no está en el SDK; se baja el zip oficial al overlay"
  fetch_checked "$CMAKE_URL" "$CACHE/$CMAKE_ZIP" "$CMAKE_SHA" "$CMAKE_BYTES"
  rm -rf "$OVERLAY/cmake/${CMAKE_VER}"
  mkdir -p "$OVERLAY/cmake/${CMAKE_VER}"
  node "$ROOT/scripts/extract-zip.js" "$CACHE/$CMAKE_ZIP" "$OVERLAY/cmake/${CMAKE_VER}"
  if ! cmake_ready "$OVERLAY/cmake/${CMAKE_VER}"; then
    echo "ERROR: el zip de CMake no dejó bin/cmake" >&2
    exit 1
  fi
fi

if [[ ! -e "$OVERLAY/platforms" || ! -e "$OVERLAY/build-tools" ]]; then
  echo "ERROR: el SDK original no tiene platforms o build-tools" >&2
  exit 1
fi

printf '%s\n' "$OVERLAY" >"$OVERLAY/dv-android-home"
echo "==> overlay SDK $OVERLAY"
echo "==> NDK ${NDK_VER} y CMake ${CMAKE_VER} listos sin escribir en $ORIG"
