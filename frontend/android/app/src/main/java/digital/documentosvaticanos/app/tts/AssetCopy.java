package digital.documentosvaticanos.app.tts;

import android.content.Context;
import android.content.res.AssetManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

final class AssetCopy {
    private AssetCopy() {}

    static File copyTree(Context context, String assetPath, File destDir) throws Exception {
        AssetManager assets = context.getAssets();
        copyRecursive(assets, assetPath, destDir);
        return destDir;
    }

    static File copyFile(Context context, String assetPath, File dest) throws Exception {
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IllegalStateException("mkdir " + parent);
        }
        if (dest.isFile() && dest.length() > 0) {
            if (assetPath.endsWith(".onnx") && dest.length() == 114199011L) {
                return dest;
            }
            if (!assetPath.endsWith(".onnx")) {
                return dest;
            }
        }
        try (InputStream in = context.getAssets().open(assetPath);
                OutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
        return dest;
    }

    private static void copyRecursive(AssetManager assets, String assetPath, File dest)
            throws Exception {
        String[] children = assets.list(assetPath);
        if (children == null || children.length == 0) {
            copyFile(
                    // reuse context-less copy via assets
                    assets, assetPath, dest);
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) {
            throw new IllegalStateException("mkdir " + dest);
        }
        for (String child : children) {
            String nextAsset = assetPath + "/" + child;
            File nextDest = new File(dest, child);
            copyRecursive(assets, nextAsset, nextDest);
        }
    }

    private static void copyFile(AssetManager assets, String assetPath, File dest)
            throws Exception {
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IllegalStateException("mkdir " + parent);
        }
        if (dest.isFile() && dest.length() > 0) {
            return;
        }
        try (InputStream in = assets.open(assetPath);
                OutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
        }
    }
}
