package digital.documentosvaticanos.app.tts;

final class EspeakNative {
    static {
        System.loadLibrary("dv_espeak");
    }

    private EspeakNative() {}

    static native int nativeInit(String dataDir);

    static native int nativeSetVoice(String voice);

    static native String nativePhonemize(String text);
}
