package digital.documentosvaticanos.app.tts;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class DvTtsMediaReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        DvTtsMediaService.emit(intent.getAction());
    }
}
