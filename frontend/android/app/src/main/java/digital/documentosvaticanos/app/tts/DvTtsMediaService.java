package digital.documentosvaticanos.app.tts;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import digital.documentosvaticanos.app.MainActivity;
import digital.documentosvaticanos.app.R;

/**
 * Sesión de medios de la narración: notificación y pantalla bloqueada
 * con play, pause, anterior y siguiente.
 */
public class DvTtsMediaService extends Service {
    public static final String ACTION_START = "digital.documentosvaticanos.app.tts.START";
    public static final String ACTION_STOP = "digital.documentosvaticanos.app.tts.STOP";
    public static final String ACTION_SYNC = "digital.documentosvaticanos.app.tts.SYNC";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_PHASE = "phase";
    public static final String CHANNEL_ID = "dv_narracion";
    public static final int NOTIFICATION_ID = 5151;

    public interface ActionSink {
        void onMediaAction(String action);
    }

    private static volatile ActionSink sink;
    private MediaSession session;

    public static void setSink(ActionSink next) {
        sink = next;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        session = new MediaSession(this, "dv-tts");
        session.setCallback(
                new MediaSession.Callback() {
                    @Override
                    public void onPlay() {
                        emit("play");
                    }

                    @Override
                    public void onPause() {
                        emit("pause");
                    }

                    @Override
                    public void onSkipToNext() {
                        emit("next");
                    }

                    @Override
                    public void onSkipToPrevious() {
                        emit("previous");
                    }
                });
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        String title =
                intent != null && intent.getStringExtra(EXTRA_TITLE) != null
                        ? intent.getStringExtra(EXTRA_TITLE)
                        : "Documentos Vaticanos";
        String phase =
                intent != null && intent.getStringExtra(EXTRA_PHASE) != null
                        ? intent.getStringExtra(EXTRA_PHASE)
                        : "playing";
        publish(title, phase);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (session != null) {
            session.setActive(false);
            session.release();
            session = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void publish(String title, String phase) {
        boolean playing = "playing".equals(phase);
        session.setMetadata(
                new MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, "Documentos Vaticanos")
                        .build());
        long actions =
                PlaybackState.ACTION_PLAY
                        | PlaybackState.ACTION_PAUSE
                        | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT
                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        int state = playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        if ("idle".equals(phase) || "none".equals(phase)) {
            state = PlaybackState.STATE_STOPPED;
        }
        session.setPlaybackState(
                new PlaybackState.Builder().setActions(actions).setState(state, 0, playing ? 1f : 0f).build());

        PendingIntent content =
                PendingIntent.getActivity(
                        this,
                        0,
                        new Intent(this, MainActivity.class),
                        pendingFlags());
        Notification.MediaStyle style =
                new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2);
        Notification.Builder builder =
                Build.VERSION.SDK_INT >= 26
                        ? new Notification.Builder(this, CHANNEL_ID)
                        : new Notification.Builder(this);
        builder.setSmallIcon(R.drawable.ic_stat_narracion)
                .setContentTitle(title)
                .setContentText("Documentos Vaticanos")
                .setContentIntent(content)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setStyle(style)
                .setOngoing(playing)
                .addAction(android.R.drawable.ic_media_previous, "Anterior", mediaIntent("previous"))
                .addAction(
                        playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        playing ? "Pausa" : "Seguir",
                        mediaIntent(playing ? "pause" : "play"))
                .addAction(android.R.drawable.ic_media_next, "Siguiente", mediaIntent("next"));
        Notification notification = builder.build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                    NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private PendingIntent mediaIntent(String action) {
        Intent intent = new Intent(this, DvTtsMediaReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(this, action.hashCode(), intent, pendingFlags());
    }

    private static int pendingFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel channel =
                new NotificationChannel(CHANNEL_ID, "Narración", NotificationManager.IMPORTANCE_LOW);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(channel);
    }

    static void emit(String action) {
        ActionSink local = sink;
        if (local != null) local.onMediaAction(action);
    }
}
