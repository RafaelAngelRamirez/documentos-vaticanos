package digital.documentosvaticanos.app;

import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Clave BYOK en EncryptedSharedPreferences (Android Keystore). */
@CapacitorPlugin(name = "DvSecureStore")
public class DvSecureStorePlugin extends Plugin {

    private SharedPreferences prefs() throws Exception {
        MasterKey masterKey =
            new MasterKey.Builder(getContext())
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();
        return EncryptedSharedPreferences.create(
            getContext(),
            "dv_secure_store",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key", "");
        try {
            String value = prefs().getString(key, null);
            JSObject out = new JSObject();
            out.put("value", value);
            call.resolve(out);
        } catch (Exception err) {
            call.reject("secure store unavailable");
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key", "");
        String value = call.getString("value", "");
        try {
            prefs().edit().putString(key, value).apply();
            call.resolve();
        } catch (Exception err) {
            call.reject("secure store unavailable");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key", "");
        try {
            prefs().edit().remove(key).apply();
            call.resolve();
        } catch (Exception err) {
            call.reject("secure store unavailable");
        }
    }
}
