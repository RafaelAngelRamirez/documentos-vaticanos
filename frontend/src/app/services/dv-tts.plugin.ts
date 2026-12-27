import { registerPlugin } from '@capacitor/core';

import { DV_PIPER_VOICE_ID } from './dv-tts.logic';
export { DV_PIPER_VOICE_ID };

export interface DvTtsPlugin {
  ready(): Promise<{
    piper: boolean;
    fallback: boolean;
    voiceId: string;
    onnx: string;
  }>;
  speak(opts: {
    text: string;
    lang?: string;
    rate?: number;
    voiceId?: string;
  }): Promise<{ ok: boolean; engine: string }>;
  stop(): Promise<void>;
  pause(): Promise<void>;
  setSession(opts: { title: string; phase: string }): Promise<void>;
  addListener(
    event: 'mediaAction',
    cb: (ev: { action: string }) => void,
  ): Promise<{ remove: () => void }>;
}

export const DvTts = registerPlugin<DvTtsPlugin>('DvTts');
