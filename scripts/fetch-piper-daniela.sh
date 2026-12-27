#!/usr/bin/env bash
# Descarga el ONNX de Hugging Face que se escuchó (Voz D) y prepara espeak-ng.
# No versiona .onnx ni tar.bz2. El APK los toma de assets/tts en el build.
# Los datos de fonemas se generan con el espeak-ng ya compilado del tar de
# Piper. El runner de n8n no garantiza compilador ni make en el host.
set -euo pipefail
unset ESPEAK_DATA_PATH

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
PIPER_TAG="2023.11.14-2"
PIPER_TGZ="piper_linux_x86_64.tar.gz"
PIPER_URL="https://github.com/rhasspy/piper/releases/download/${PIPER_TAG}/${PIPER_TGZ}"
PIPER_SHA="a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992"
PIPER_BYTES=26460462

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
    echo "ERROR: $(basename "$dest") no coincide (bytes=$got_bytes sha=$got_sha)" >&2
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

# Misma lista que cmake/data.cmake del commit fijado.
DICT_LANGS=(
  ab af am an ar as az
  ba be bg bn bpy bs
  ca chr cmn crh cs cv cy
  da de
  el en eo es et eu
  fa fi fr
  ga gd gn grc gu
  hak haw he hi hr ht hu hy
  ia id io is it
  ja jbo
  ka kk kl kn kok ko ku ky
  la lb lfn lt lv
  mi mk ml mn mr ms mto mt my
  nci ne nl nog no
  om or
  pap pa piqd pl pt py
  qdb quc qu qya
  ro ru rup
  sd shn si sjn sk sl smj sq sr sv sw
  ta te ti th tk tn tr tt
  ug uk ur uz
  vi
  yue
)

resolve_piper_espeak() {
  local arch dest root
  arch="$(uname -m)"
  if [[ "$arch" != "x86_64" ]]; then
    echo "ERROR: el espeak-ng portable fijado es linux-x86_64 (esta máquina: $arch)" >&2
    return 1
  fi
  fetch_checked "$PIPER_URL" "$CACHE/$PIPER_TGZ" "$PIPER_SHA" "$PIPER_BYTES" >&2
  root="$CACHE/piper-linux-x86_64"
  dest="$root/piper/espeak-ng"
  if [[ ! -x "$dest" || ! -e "$root/piper/libespeak-ng.so.1" ]]; then
    rm -rf "$root"
    mkdir -p "$root"
    tar -xzf "$CACHE/$PIPER_TGZ" -C "$root"
    chmod +x "$root/piper/espeak-ng" "$root/piper/piper" || true
  fi
  if [[ ! -x "$dest" ]]; then
    echo "ERROR: el tar de Piper no dejó $dest" >&2
    return 1
  fi
  echo "$dest"
}

compile_espeak_data() {
  local bin="$1"
  local work="$CACHE/espeak-data-build"
  local lang
  rm -rf "$work"
  mkdir -p "$work/espeak-ng-data/voices" "$work/dictsource"
  cp -a "$ESPEAK_SRC/espeak-ng-data/lang" "$work/espeak-ng-data/"
  cp -a "$ESPEAK_SRC/espeak-ng-data/voices/!v" "$work/espeak-ng-data/voices/"
  cp -a "$ESPEAK_SRC/phsource" "$work/phsource"
  cp -a "$ESPEAK_SRC/dictsource/." "$work/dictsource/"
  if [[ -d "$ESPEAK_SRC/dictsource/extra" ]]; then
    cp -f "$ESPEAK_SRC/dictsource/extra/"*_listx "$work/dictsource/"
  fi
  export LD_LIBRARY_PATH="$(dirname "$bin")${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  export ESPEAK_DATA_PATH="$work"
  ( cd "$work/phsource" && "$bin" --compile-intonations )
  ( cd "$work/phsource" && "$bin" --compile-phonemes )
  for lang in "${DICT_LANGS[@]}"; do
    ( cd "$work/dictsource" && "$bin" --compile="$lang" )
  done
  if [[ ! -f "$work/espeak-ng-data/phontab" || ! -f "$work/espeak-ng-data/es_dict" ]]; then
    echo "ERROR: espeak-ng-data no se generó" >&2
    exit 1
  fi
  rm -rf "$CACHE/espeak-ng-data"
  cp -a "$work/espeak-ng-data" "$CACHE/espeak-ng-data"
}

if [[ ! -f "$CACHE/espeak-ng-data/phontab" || ! -f "$CACHE/espeak-ng-data/es_dict" ]]; then
  echo "==> generar espeak-ng-data con el binario portable de Piper"
  ESPEAK_BIN="$(resolve_piper_espeak)"
  export LD_LIBRARY_PATH="$(dirname "$ESPEAK_BIN")${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  echo "==> $ESPEAK_BIN ($("$ESPEAK_BIN" --version | awk 'NR==1'))"
  compile_espeak_data "$ESPEAK_BIN"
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
test -f "$ASSETS/espeak-ng-data/es_dict"
