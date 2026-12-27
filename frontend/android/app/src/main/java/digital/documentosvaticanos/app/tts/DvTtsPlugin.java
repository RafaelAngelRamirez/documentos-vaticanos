package digital.documentosvaticanos.app.tts;

import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "DvTts")
public class DvTtsPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PiperEngine piper;
    private AndroidTtsFallback fallback;
    private volatile PluginCall liveSpeak;

    @Override
    public void load() {
        piper = new PiperEngine(getContext());
        fallback = new AndroidTtsFallback(getContext());
        DvTtsMediaService.setSink(
                action -> {
                    JSObject data = new JSObject();
                    data.put("action", action);
                    notifyListeners("mediaAction", data);
                });
        worker.execute(() -> piper.ensureReady());
    }

    @PluginMethod
    public void ready(PluginCall call) {
        JSObject ret = new JSObject();
        boolean piperReady = piper.ensureReady();
        ret.put("piper", piperReady);
        ret.put("fallback", true);
        ret.put("voiceId", PiperEngine.VOICE_ID);
        ret.put("onnx", "hf-fp32");
        call.resolve(ret);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "es-AR");
        Double rateObj = call.getDouble("rate", 1d);
        float rate = rateObj == null ? 1f : rateObj.floatValue();
        String voiceId = call.getString("voiceId", "");
        liveSpeak = call;
        call.setKeepAlive(true);
        worker.execute(
                () -> {
                    boolean usedPiper = false;
                    boolean ok = false;
                    boolean wantPiper =
                            voiceId == null
                                    || voiceId.isEmpty()
                                    || PiperEngine.VOICE_ID.equals(voiceId);
                    if (wantPiper && piper.ensureReady()) {
                        usedPiper = true;
                        ok = piper.speak(text, rate);
                    }
                    if (!ok && liveSpeak == call) {
                        ok = fallback.speak(text, lang, rate);
                    }
                    JSObject ret = new JSObject();
                    ret.put("ok", ok);
                    ret.put("engine", usedPiper && ok ? "piper" : "android");
                    if (liveSpeak == call) {
                        liveSpeak = null;
                        call.resolve(ret);
                    }
                });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        piper.stop();
        fallback.stop();
        PluginCall pending = liveSpeak;
        liveSpeak = null;
        if (pending != null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("engine", "stopped");
            pending.resolve(ret);
        }
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        piper.pausePlayback();
        fallback.stop();
        call.resolve();
    }

    @PluginMethod
    public void setSession(PluginCall call) {
        String title = call.getString("title", "Documentos Vaticanos");
        String phase = call.getString("phase", "idle");
        Intent intent = new Intent(getContext(), DvTtsMediaService.class);
        if ("idle".equals(phase) || "none".equals(phase)) {
            intent.setAction(DvTtsMediaService.ACTION_STOP);
            getContext().startService(intent);
        } else {
            intent.setAction(DvTtsMediaService.ACTION_SYNC);
            intent.putExtra(DvTtsMediaService.EXTRA_TITLE, title);
            intent.putExtra(DvTtsMediaService.EXTRA_PHASE, phase);
            if (Build.VERSION.SDK_INT >= 26) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
        }
        call.resolve();
    }
}
