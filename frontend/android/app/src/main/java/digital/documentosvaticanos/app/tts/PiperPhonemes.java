package digital.documentosvaticanos.app.tts;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Fonemas e ids al modo de piper-tts 1.9.2. */
final class PiperPhonemes {
    private static final Pattern LANG_FLAG = Pattern.compile("\\([^)]+\\)");

    private PiperPhonemes() {}

    static List<List<String>> sentencesFromNative(String packed) {
        List<List<String>> all = new ArrayList<>();
        List<String> sentence = new ArrayList<>();
        if (packed == null || packed.isEmpty()) {
            return all;
        }
        String[] clauses = packed.split("\u001e", -1);
        for (String clause : clauses) {
            String[] parts = clause.split("\u001f", -1);
            String phonemes = parts.length > 0 ? parts[0] : "";
            String terminator = parts.length > 1 ? parts[1] : "";
            boolean eos = parts.length > 2 && "1".equals(parts[2]);
            phonemes = LANG_FLAG.matcher(phonemes).replaceAll("");
            phonemes = phonemes + terminator;
            if (!eos) {
                phonemes = phonemes + " ";
            }
            String nfd = Normalizer.normalize(phonemes, Normalizer.Form.NFD);
            for (int i = 0; i < nfd.length(); ) {
                int cp = nfd.codePointAt(i);
                sentence.add(new String(Character.toChars(cp)));
                i += Character.charCount(cp);
            }
            if (eos) {
                all.add(sentence);
                sentence = new ArrayList<>();
            }
        }
        if (!sentence.isEmpty()) {
            all.add(sentence);
        }
        return all;
    }

    static long[] phonemesToIds(List<String> phonemes, JSONObject idMap) throws Exception {
        List<Long> ids = new ArrayList<>();
        appendMapped(ids, idMap, "^");
        appendMapped(ids, idMap, "_");
        for (String phoneme : phonemes) {
            if (!idMap.has(phoneme)) {
                continue;
            }
            appendMapped(ids, idMap, phoneme);
            appendMapped(ids, idMap, "_");
        }
        appendMapped(ids, idMap, "$");
        long[] out = new long[ids.size()];
        for (int i = 0; i < ids.size(); i++) {
            out[i] = ids.get(i);
        }
        return out;
    }

    private static void appendMapped(List<Long> ids, JSONObject idMap, String key)
            throws Exception {
        JSONArray arr = idMap.getJSONArray(key);
        for (int i = 0; i < arr.length(); i++) {
            ids.add(arr.getLong(i));
        }
    }
}
