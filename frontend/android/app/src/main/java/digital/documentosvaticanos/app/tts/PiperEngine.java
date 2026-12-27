package digital.documentosvaticanos.app.tts;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.util.Log;
import java.io.File;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.nio.charset.StandardCharsets;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * Piper sobre el ONNX de Hugging Face que se escuchó.
 * No usa los tar sherpa: esos pesos no coinciden.
 */
public final class PiperEngine {
    public static final String VOICE_ID = "piper:es_AR-daniela-high";
    public static final String VOICE_NAME = "Daniela";
    public static final String VOICE_LANG = "es-AR";
    private static final String TAG = "DvPiper";
    private static final String MODEL = "tts/es_AR-daniela-high.onnx";
    private static final String CONFIG = "tts/es_AR-daniela-high.onnx.json";
    private static final String ESPEAK = "tts/espeak-ng-data";

    private final Context context;
    private OrtEnvironment env;
    private OrtSession session;
    private JSONObject config;
    private JSONObject idMap;
    private int sampleRate = 22050;
    private float noiseScale = 0.667f;
    private float lengthScale = 1f;
    private float noiseW = 0.8f;
    private String espeakVoice = "es-419";
    private boolean ready;
    private volatile int generation;
    private AudioTrack track;

    public PiperEngine(Context context) {
        this.context = context.getApplicationContext();
    }

    public synchronized boolean ensureReady() {
        if (ready) return true;
        try {
            File root = new File(context.getFilesDir(), "dv-tts");
            File model = AssetCopy.copyFile(context, MODEL, new File(root, "es_AR-daniela-high.onnx"));
            File json = AssetCopy.copyFile(context, CONFIG, new File(root, "es_AR-daniela-high.onnx.json"));
            File espeakDir = new File(root, "espeak-ng-data");
            AssetCopy.copyTree(context, ESPEAK, espeakDir);
            if (!new File(espeakDir, "phontab").isFile()) {
                Log.w(TAG, "espeak-ng-data incompleto");
                return false;
            }
            String raw = readUtf8(json);
            config = new JSONObject(raw);
            idMap = config.getJSONObject("phoneme_id_map");
            sampleRate = config.getJSONObject("audio").getInt("sample_rate");
            JSONObject inference = config.getJSONObject("inference");
            noiseScale = (float) inference.getDouble("noise_scale");
            lengthScale = (float) inference.getDouble("length_scale");
            noiseW = (float) inference.getDouble("noise_w");
            espeakVoice = config.getJSONObject("espeak").getString("voice");
            if (EspeakNative.nativeInit(espeakDir.getAbsolutePath()) != 0) {
                return false;
            }
            if (EspeakNative.nativeSetVoice(espeakVoice) != 0) {
                return false;
            }
            env = OrtEnvironment.getEnvironment();
            session = env.createSession(model.getAbsolutePath(), new OrtSession.SessionOptions());
            ready = true;
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "Piper no está disponible", t);
            ready = false;
            return false;
        }
    }

    public boolean isReady() {
        return ready;
    }

    public void stop() {
        generation++;
        AudioTrack local = track;
        if (local != null) {
            try {
                local.pause();
                local.flush();
                local.stop();
            } catch (Exception ignored) {
            }
        }
    }

    public void pausePlayback() {
        AudioTrack local = track;
        if (local != null) {
            try {
                local.pause();
            } catch (Exception ignored) {
            }
        }
    }

    public void resumePlayback() {
        AudioTrack local = track;
        if (local != null) {
            try {
                local.play();
            } catch (Exception ignored) {
            }
        }
    }

    /** Sintetiza y reproduce. true si terminó; false si se cortó o falló. */
    public boolean speak(String text, float rate) {
        if (!ensureReady() || text == null || text.trim().isEmpty()) {
            return false;
        }
        final int gen = ++generation;
        try {
            if (EspeakNative.nativeSetVoice(espeakVoice) != 0) {
                return false;
            }
            String packed = EspeakNative.nativePhonemize(text);
            List<List<String>> sentences = PiperPhonemes.sentencesFromNative(packed);
            float speed = rate > 0.1f ? rate : 1f;
            float length = lengthScale / speed;
            for (List<String> sentence : sentences) {
                if (generation != gen) return false;
                if (sentence.isEmpty()) continue;
                short[] pcm = synthesize(sentence, length);
                if (generation != gen) return false;
                if (!play(pcm, gen)) return false;
            }
            return generation == gen;
        } catch (Throwable t) {
            Log.w(TAG, "síntesis Piper falló", t);
            return false;
        }
    }

    private short[] synthesize(List<String> phonemes, float length) throws Exception {
        long[] ids = PiperPhonemes.phonemesToIds(phonemes, idMap);
        long[] inputShape = new long[] {1, ids.length};
        long[] lenShape = new long[] {1};
        long[] scalesShape = new long[] {3};
        try (OnnxTensor input = OnnxTensor.createTensor(env, LongBuffer.wrap(ids), inputShape);
                OnnxTensor lengths =
                        OnnxTensor.createTensor(env, LongBuffer.wrap(new long[] {ids.length}), lenShape);
                OnnxTensor scales =
                        OnnxTensor.createTensor(
                                env,
                                FloatBuffer.wrap(new float[] {noiseScale, length, noiseW}),
                                scalesShape)) {
            Map<String, OnnxTensor> args = new HashMap<>();
            args.put("input", input);
            args.put("input_lengths", lengths);
            args.put("scales", scales);
            try (OrtSession.Result result = session.run(args)) {
                Object value = result.get(0).getValue();
                float[] flat = flatten(value);
                short[] pcm = new short[flat.length];
                for (int i = 0; i < flat.length; i++) {
                    float s = Math.max(-1f, Math.min(1f, flat[i]));
                    pcm[i] = (short) Math.round(s * 32767f);
                }
                return pcm;
            }
        }
    }

    private static String readUtf8(File file) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
        return out.toString(StandardCharsets.UTF_8.name());
    }

    private static float[] flatten(Object value) {
        if (value instanceof float[]) {
            return (float[]) value;
        }
        if (value instanceof float[][]) {
            float[][] a = (float[][]) value;
            return a.length == 0 ? new float[0] : a[0];
        }
        if (value instanceof float[][][]) {
            float[][][] a = (float[][][]) value;
            if (a.length == 0 || a[0].length == 0) return new float[0];
            return a[0][0];
        }
        throw new IllegalStateException("salida ONNX inesperada");
    }

    private boolean play(short[] pcm, int gen) {
        int min = AudioTrack.getMinBufferSize(
                sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        AudioTrack local =
                new AudioTrack.Builder()
                        .setAudioAttributes(
                                new AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_MEDIA)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                        .build())
                        .setAudioFormat(
                                new AudioFormat.Builder()
                                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                                        .setSampleRate(sampleRate)
                                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                                        .build())
                        .setBufferSizeInBytes(Math.max(min, pcm.length * 2))
                        .setTransferMode(AudioTrack.MODE_STREAM)
                        .build();
        track = local;
        local.play();
        int offset = 0;
        while (offset < pcm.length) {
            if (generation != gen) {
                releaseTrack(local);
                return false;
            }
            int written = local.write(pcm, offset, pcm.length - offset);
            if (written < 0) {
                releaseTrack(local);
                return false;
            }
            offset += written;
        }
        // Espera a que salga el último sample.
        int frames = pcm.length;
        while (generation == gen && local.getPlaybackHeadPosition() < frames) {
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        boolean finished = generation == gen;
        releaseTrack(local);
        return finished;
    }

    private void releaseTrack(AudioTrack local) {
        try {
            local.stop();
        } catch (Exception ignored) {
        }
        try {
            local.release();
        } catch (Exception ignored) {
        }
        if (track == local) {
            track = null;
        }
    }
}
