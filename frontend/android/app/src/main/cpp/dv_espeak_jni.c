#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <android/log.h>
#include <espeak-ng/speak_lib.h>

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "DvEspeak", __VA_ARGS__)

#define CLAUSE_INTONATION_FULL_STOP 0x00000000
#define CLAUSE_INTONATION_COMMA 0x00001000
#define CLAUSE_INTONATION_QUESTION 0x00002000
#define CLAUSE_INTONATION_EXCLAMATION 0x00003000
#define CLAUSE_TYPE_CLAUSE 0x00040000
#define CLAUSE_TYPE_SENTENCE 0x00080000
#define CLAUSE_PERIOD (40 | CLAUSE_INTONATION_FULL_STOP | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_COMMA (20 | CLAUSE_INTONATION_COMMA | CLAUSE_TYPE_CLAUSE)
#define CLAUSE_QUESTION (40 | CLAUSE_INTONATION_QUESTION | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_EXCLAMATION (45 | CLAUSE_INTONATION_EXCLAMATION | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_COLON (30 | CLAUSE_INTONATION_FULL_STOP | CLAUSE_TYPE_CLAUSE)
#define CLAUSE_SEMICOLON (30 | CLAUSE_INTONATION_COMMA | CLAUSE_TYPE_CLAUSE)

static int g_ready = 0;

JNIEXPORT jint JNICALL
Java_digital_documentosvaticanos_app_tts_EspeakNative_nativeInit(
    JNIEnv *env, jclass clazz, jstring dataDir) {
  (void)clazz;
  const char *dir = (*env)->GetStringUTFChars(env, dataDir, NULL);
  if (!dir) return -1;
  if (g_ready) {
    espeak_Terminate();
    g_ready = 0;
  }
  int sample_rate = espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, dir, 0);
  (*env)->ReleaseStringUTFChars(env, dataDir, dir);
  if (sample_rate < 0) {
    LOGI("espeak_Initialize failed");
    return -1;
  }
  g_ready = 1;
  return 0;
}

JNIEXPORT jint JNICALL
Java_digital_documentosvaticanos_app_tts_EspeakNative_nativeSetVoice(
    JNIEnv *env, jclass clazz, jstring voice) {
  (void)clazz;
  const char *name = (*env)->GetStringUTFChars(env, voice, NULL);
  if (!name) return -1;
  int rc = espeak_SetVoiceByName(name);
  (*env)->ReleaseStringUTFChars(env, voice, name);
  return rc == EE_OK ? 0 : -1;
}

/* Cada cláusula: phonemes \u001f terminator \u001f eos(0|1)  y \u001e entre cláusulas. */
JNIEXPORT jstring JNICALL
Java_digital_documentosvaticanos_app_tts_EspeakNative_nativePhonemize(
    JNIEnv *env, jclass clazz, jstring text) {
  (void)clazz;
  const char *utf = (*env)->GetStringUTFChars(env, text, NULL);
  if (!utf) return (*env)->NewStringUTF(env, "");

  size_t cap = 4096;
  size_t len = 0;
  char *buf = (char *)malloc(cap);
  if (!buf) {
    (*env)->ReleaseStringUTFChars(env, text, utf);
    return (*env)->NewStringUTF(env, "");
  }
  buf[0] = 0;

  const void *ptr = utf;
  while (ptr != NULL) {
    int terminator = 0;
    const char *phonemes = espeak_TextToPhonemesWithTerminator(
        &ptr, espeakCHARS_AUTO, espeakPHONEMES_IPA, &terminator);
    const char *term = "";
    int masked = terminator & 0x000FFFFF;
    if (masked == CLAUSE_PERIOD) term = ".";
    else if (masked == CLAUSE_QUESTION) term = "?";
    else if (masked == CLAUSE_EXCLAMATION) term = "!";
    else if (masked == CLAUSE_COMMA) term = ",";
    else if (masked == CLAUSE_COLON) term = ":";
    else if (masked == CLAUSE_SEMICOLON) term = ";";
    int eos = (terminator & CLAUSE_TYPE_SENTENCE) == CLAUSE_TYPE_SENTENCE ? 1 : 0;
    const char *ph = phonemes ? phonemes : "";
    size_t need = strlen(ph) + strlen(term) + 8;
    if (len + need + 1 > cap) {
      cap = (len + need + 1) * 2;
      char *nbuf = (char *)realloc(buf, cap);
      if (!nbuf) break;
      buf = nbuf;
    }
    if (len > 0) buf[len++] = 0x1e;
    memcpy(buf + len, ph, strlen(ph));
    len += strlen(ph);
    buf[len++] = 0x1f;
    memcpy(buf + len, term, strlen(term));
    len += strlen(term);
    buf[len++] = 0x1f;
    buf[len++] = eos ? '1' : '0';
    buf[len] = 0;
  }

  (*env)->ReleaseStringUTFChars(env, text, utf);
  jstring out = (*env)->NewStringUTF(env, buf);
  free(buf);
  return out;
}
