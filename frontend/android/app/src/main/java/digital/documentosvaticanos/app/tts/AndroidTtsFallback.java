package digital.documentosvaticanos.app.tts;

import android.content.Context;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Respaldo: el TTS del sistema, cuando Piper no está o falla. */
public final class AndroidTtsFallback {
    private final Context context;
    private TextToSpeech tts;
    private volatile boolean ready;
    private volatile CountDownLatch speakLatch;
    private volatile boolean speakOk;

    public AndroidTtsFallback(Context context) {
        this.context = context.getApplicationContext();
    }

    public synchronized boolean ensureReady() {
        if (ready && tts != null) return true;
        final CountDownLatch init = new CountDownLatch(1);
        final AtomicBoolean ok = new AtomicBoolean(false);
        tts =
                new TextToSpeech(
                        context,
                        status -> {
                            ok.set(status == TextToSpeech.SUCCESS);
                            init.countDown();
                        });
        try {
            if (!init.await(8, TimeUnit.SECONDS) || !ok.get()) {
                return false;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        tts.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {}

                    @Override
                    public void onDone(String utteranceId) {
                        speakOk = true;
                        countDownSpeak();
                    }

                    @Override
                    public void onError(String utteranceId) {
                        speakOk = false;
                        countDownSpeak();
                    }
                });
        ready = true;
        return true;
    }

    public boolean speak(String text, String lang, float rate) {
        if (!ensureReady() || text == null) return false;
        Locale locale = localeOf(lang);
        try {
            tts.setLanguage(locale);
        } catch (Exception ignored) {
        }
        tts.setSpeechRate(rate > 0.1f ? rate : 1f);
        speakOk = false;
        speakLatch = new CountDownLatch(1);
        int rc = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "dv-tts");
        if (rc != TextToSpeech.SUCCESS) {
            return false;
        }
        try {
            speakLatch.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        return speakOk;
    }

    public void stop() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
            }
        }
        speakOk = false;
        countDownSpeak();
    }

    private void countDownSpeak() {
        CountDownLatch latch = speakLatch;
        if (latch != null) latch.countDown();
    }

    private static Locale localeOf(String lang) {
        if (lang == null || lang.trim().isEmpty()) return new Locale("es", "MX");
        String[] parts = lang.replace('_', '-').split("-");
        if (parts.length >= 2) return new Locale(parts[0], parts[1]);
        return new Locale(parts[0]);
    }
}
