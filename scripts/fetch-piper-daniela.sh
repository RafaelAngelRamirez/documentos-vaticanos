#!/usr/bin/env bash
# Descarga el ONNX de Hugging Face que se escuchó (Voz D) y prepara espeak-ng.
# No versiona .onnx ni tar.bz2. El APK los toma de assets/tts en el build.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID="$ROOT/frontend/android"
CACHE="$ANDROID/.tts-cache"
ASSETS="$ANDROID/app/src/main/assets/tts"
REV="6992629d6fdfcf57cbf19cae34e747a532a390f6"
BASE="https://huggingface.co/rhasspy/piper-voices/resolve/${REV}/es/es_AR/daniela/high"
ONNX_NAME="es_AR-daniela-high.onnx"
JSON_NAME="es_AR-daniela-high.onnx.json"
ONNX_SHA="7ceb1fc0dab349418c5b54a639ae9ee595212d7c9ea422220d8419163d5cc985"
JSON_SHA="aedbf69647e1d754c62ecf8e0366ca5f16af3e768e3c6b5329af6eb6bde3852b"
ONNX_BYTES=114199011
JSON_BYTES=7248
ESPEAK_TAG="724808c5a83f9ef95fdd0db886ba7ba537ff224a"

mkdir -p "$CACHE" "$ASSETS"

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
    echo "ERROR: $(basename "$dest") no coincide con la escucha (bytes=$got_bytes sha=$got_sha)" >&2
    rm -f "$dest.part"
    exit 1
  fi
  mv -f "$dest.part" "$dest"
}

fetch_checked "$BASE/$ONNX_NAME" "$CACHE/$ONNX_NAME" "$ONNX_SHA" "$ONNX_BYTES"
fetch_checked "$BASE/$JSON_NAME" "$CACHE/$JSON_NAME" "$JSON_SHA" "$JSON_BYTES"
cp -f "$CACHE/$ONNX_NAME" "$ASSETS/$ONNX_NAME"
cp -f "$CACHE/$JSON_NAME" "$ASSETS/$JSON_NAME"

ESPEAK_SRC="$CACHE/espeak-ng"
if [[ ! -d "$ESPEAK_SRC/.git" ]]; then
  echo "==> clone espeak-ng $ESPEAK_TAG"
  rm -rf "$ESPEAK_SRC"
  git clone --filter=blob:none https://github.com/espeak-ng/espeak-ng.git "$ESPEAK_SRC"
fi
git -C "$ESPEAK_SRC" fetch --depth 1 origin "$ESPEAK_TAG"
git -C "$ESPEAK_SRC" checkout --detach "$ESPEAK_TAG"

HOST_BUILD="$CACHE/espeak-host"
if [[ ! -f "$CACHE/espeak-ng-data/phontab" ]]; then
  echo "==> build host espeak-ng (datos)"
  cmake -S "$ESPEAK_SRC" -B "$HOST_BUILD" \
    -DCMAKE_C_COMPILER="${CC:-gcc}" \
    -DCMAKE_CXX_COMPILER="${CXX:-g++}" \
    -DCMAKE_BUILD_TYPE=Release \
    -DBUILD_SHARED_LIBS=OFF \
    -DUSE_ASYNC=OFF \
    -DUSE_MBROLA=OFF \
    -DUSE_LIBSONIC=OFF \
    -DUSE_LIBPCAUDIO=OFF \
    -DUSE_KLATT=OFF \
    -DUSE_SPEECHPLAYER=OFF \
    -DENABLE_TESTS=OFF
  cmake --build "$HOST_BUILD" --target data -j"$(nproc)"
  DATA_SRC=""
  for cand in \
    "$HOST_BUILD/espeak-ng-data" \
    "$HOST_BUILD/share/espeak-ng-data"; do
    if [[ -f "$cand/phontab" ]]; then
      DATA_SRC="$cand"
      break
    fi
  done
  if [[ -z "$DATA_SRC" ]]; then
    echo "ERROR: espeak-ng-data no se generó" >&2
    find "$HOST_BUILD" -name phontab | head >&2 || true
    exit 1
  fi
  rm -rf "$CACHE/espeak-ng-data"
  cp -a "$DATA_SRC" "$CACHE/espeak-ng-data"
fi

rm -rf "$ASSETS/espeak-ng-data"
cp -a "$CACHE/espeak-ng-data" "$ASSETS/espeak-ng-data"

# Aviso de licencia junto al modelo. El ONNX no entra en git.
cat >"$ASSETS/NOTICE.txt" <<'EOF'
Voz: Piper es_AR-daniela-high
ONNX: rhasspy/piper-voices revisión 6992629d6fdfcf57cbf19cae34e747a532a390f6
Licencia del modelo: CC BY-SA 4.0
Dataset: OpenSLR 61 (Attribution-ShareAlike 4.0), Buenos Aires
https://www.openslr.org/61/
Fonemas: espeak-ng, voz es-419
EOF

echo "==> TTS assets ready under $ASSETS"
stat -c '%n %s' "$ASSETS/$ONNX_NAME" "$ASSETS/$JSON_NAME"
test -f "$ASSETS/espeak-ng-data/phontab"
