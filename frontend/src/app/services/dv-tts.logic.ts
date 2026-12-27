/**
 * Elección del motor nativo de la APK.
 * Piper habla si el ONNX de la escucha está cargado y la voz pedida
 * no es una voz del sistema. Si no, entra el TTS de Android.
 */
export const DV_PIPER_VOICE_ID = 'piper:es_AR-daniela-high';

export function isPiperVoiceId(id: string | null | undefined): boolean {
  return String(id ?? '').trim() === DV_PIPER_VOICE_ID;
}

export function planNativeEngine(opts: {
  piperReady: boolean;
  voiceId?: string | null;
}): 'piper' | 'android' {
  if (!opts.piperReady) return 'android';
  const id = String(opts.voiceId ?? '').trim();
  if (!id || isPiperVoiceId(id) || id.startsWith('grok:')) return 'piper';
  return 'android';
}

export function piperCatalogVoice(): {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  index: number;
} {
  return {
    voiceURI: DV_PIPER_VOICE_ID,
    name: 'Daniela',
    lang: 'es-AR',
    localService: true,
    index: -2,
  };
}
