package com.nononsenseapps.feeder.model

import android.content.Context
import android.os.Bundle
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong

/** A started speech engine with the language picked for one text. Call [shutdown] when done. */
internal class SpeechEngine(
    val engine: TextToSpeech,
    val locale: Locale,
    val available: List<Locale>,
) {
    /** Identifies the voice, so audio made earlier can tell whether it still matches. */
    val voiceKey: String
        get() = "${runCatching { engine.defaultEngine }.getOrNull()}|${runCatching { engine.voice?.name }.getOrNull()}|${locale.toLanguageTag()}"

    fun shutdown() {
        runCatching { engine.stop() }
        runCatching { engine.shutdown() }
    }
}

/**
 * Starts the device's speech engine and picks the language for [text]: the one the user picked,
 * else the detected or app language, falling back to whatever the engine can speak.
 */
internal suspend fun openSpeechEngine(
    context: Context,
    text: String,
    language: LocaleOverride,
    detectLanguage: Boolean,
): SpeechEngine {
    val initialized = CompletableDeferred<Int>()
    val engine = TextToSpeech(context) { initialized.complete(it) }
    try {
        // Neural engines can take a while to load their model the first time.
        check(withTimeout(60_000) { initialized.await() } == TextToSpeech.SUCCESS) { "Speech engine initialization failed" }
        // Some engines list nothing in availableLanguages but do list voices.
        val voiceLocales = runCatching { engine.voices.orEmpty().map { it.locale } }.getOrDefault(emptyList())
        val defaultVoiceLocale = runCatching { engine.defaultVoice?.locale }.getOrNull()
        val available =
            engine.availableLanguages
                .orEmpty()
                .ifEmpty { voiceLocales.toSet() }
                .sortedBy { it.getDisplayName(it) }
        val preferredLocale =
            when (language) {
                is ForcedLocale -> language.locale
                else ->
                    if (language is ForcedAuto || detectLanguage) {
                        context.detectSpeechLocale(text) ?: context.getLocales().firstOrNull() ?: Locale.getDefault()
                    } else {
                        context.getLocales().firstOrNull() ?: Locale.getDefault()
                    }
            }
        val candidates =
            if (language is ForcedLocale) {
                sequenceOf(preferredLocale, Locale.forLanguageTag(preferredLocale.language))
            } else {
                sequenceOf(preferredLocale, Locale.forLanguageTag(preferredLocale.language))
                    .plus(context.getLocales())
                    .plus(listOfNotNull(defaultVoiceLocale))
                    .plus(available)
            }
        val locale =
            candidates.firstOrNull { runCatching { engine.setLanguage(it) }.getOrDefault(TextToSpeech.ERROR) >= TextToSpeech.LANG_AVAILABLE }
                ?: run {
                    // A language the user picked explicitly should fail visibly rather than be read in another one.
                    check(language !is ForcedLocale) { "Speech language is not available" }
                    // Some engines reject every language check yet speak fine with their own voice.
                    Log.w(SPEECH_LOG_TAG, "Speech engine rejected all languages; using its default voice")
                    runCatching { engine.defaultVoice?.let { engine.voice = it } }
                    defaultVoiceLocale ?: preferredLocale
                }
        return SpeechEngine(engine, locale, available)
    } catch (e: Throwable) {
        runCatching { engine.shutdown() }
        throw e
    }
}

/** The sentences (and long-sentence pieces) [text] is spoken in, from [startOffset]. */
internal fun speechParts(
    text: String,
    locale: Locale,
    startOffset: Int = 0,
): List<SpeechSegment> =
    speechSegments(text, locale, minOf(TextToSpeech.getMaxSpeechInputLength(), 700), firstChunkMaxLength = 180)
        .startingAt(startOffset)

/** What [synthesizeSpeech] made so far, after each sentence. */
internal class SynthesizedPart(
    val index: Int,
    val isLast: Boolean,
    val part: SpeechSegment,
    val timeline: List<SpeechSegment>,
    val words: List<SpeechSegment>,
    val wave: SpeechWaveFile,
)

/**
 * Speaks [parts] of [text] into the WAV file [audio], one sentence at a time, with when each
 * sentence and word starts. [onPart] runs after every sentence (for streaming or progress).
 * Returns the sentence and word timelines.
 *
 * A sentence the engine gets stuck on (no answer within its time limit, or an error) is made
 * again, with a fresh engine from [reopenEngine] when given, and skipped if that fails too, so one
 * bad sentence or a hung engine doesn't stop reading. Several sentences in a row failing is an
 * error. [onEvent] hears about retries and skips, for diagnostics.
 */
internal suspend fun synthesizeSpeech(
    engine: TextToSpeech,
    text: String,
    parts: List<SpeechSegment>,
    directory: File,
    audio: File,
    reopenEngine: (suspend () -> TextToSpeech)? = null,
    onEvent: (String) -> Unit = {},
    onPart: suspend (SynthesizedPart) -> Unit = {},
): Pair<List<SpeechSegment>, List<SpeechSegment>> =
    withContext(Dispatchers.IO) {
        var current = engine
        SpeechWaveFile(audio).use { wave ->
            val timeline = mutableListOf<SpeechSegment>()
            val wordTimeline = mutableListOf<SpeechSegment>()
            var skippedInARow = 0
            for ((index, part) in parts.withIndex()) {
                val start = wave.durationMillis()
                val startBytes = wave.sizeBytes()
                var made: MadePart? = null
                var failure: Exception? = null
                for (attempt in 1..PART_ATTEMPTS) {
                    try {
                        // The first sentence may wait for the engine to load its voice
                        val limit = partTimeoutMillis(part, first = (index == 0 && attempt == 1) || (attempt > 1 && reopenEngine != null))
                        made = synthesizePart(current, text, part, directory, audio, wave, limit)
                        if (wave.durationMillis() > start) break
                        made = null
                        failure = IllegalStateException("Speech engine produced no audio")
                    } catch (e: TimeoutCancellationException) {
                        failure = e
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        failure = e
                    }
                    ensureActive()
                    // Drop whatever the failed try made of this sentence
                    wave.truncate(startBytes)
                    if (attempt < PART_ATTEMPTS) {
                        onEvent("Voice stuck on sentence ${index + 1}/${parts.size} (${failure?.message ?: failure?.javaClass?.simpleName}), trying again")
                        Log.w(SPEECH_LOG_TAG, "Speech part ${index + 1} failed, trying again", failure)
                        current =
                            reopenEngine?.let { reopen ->
                                try {
                                    reopen()
                                } catch (e: CancellationException) {
                                    throw e
                                } catch (e: Exception) {
                                    onEvent("Could not restart the voice: ${e.message ?: e.javaClass.simpleName}")
                                    current
                                }
                            } ?: current.also { runCatching { it.stop() } }
                    }
                }
                val result = made
                if (result == null) {
                    skippedInARow++
                    onEvent("Skipped sentence ${index + 1}/${parts.size}: ${failure?.message ?: failure?.javaClass?.simpleName}")
                    Log.w(SPEECH_LOG_TAG, "Speech part ${index + 1} skipped", failure)
                    if (skippedInARow >= MAX_SKIPPED_IN_A_ROW || timeline.isEmpty() && index == parts.lastIndex) {
                        throw failure ?: IllegalStateException("Speech synthesis failed")
                    }
                    // The end must still be announced, so streaming playback can finish
                    if (index == parts.lastIndex && timeline.isNotEmpty()) {
                        onPart(SynthesizedPart(index, true, part, timeline.toList(), wordTimeline.toList(), wave))
                    }
                    continue
                }
                skippedInARow = 0
                val end = wave.durationMillis()
                val timed = part.copy(startMillis = start, endMillis = end)
                timeline += timed
                // Audio from a written file has no streamed format, so its word reports cannot be timed
                val reported = if (result.receivedAudio) result.words else emptyList()
                wordTimeline += speechWords(text, timed, reported, result.sampleRate)
                onPart(SynthesizedPart(index, index == parts.lastIndex, part, timeline.toList(), wordTimeline.toList(), wave))
            }
            wave.finish()
            timeline.toList() to wordTimeline.toList()
        }
    }

private class MadePart(
    val receivedAudio: Boolean,
    val sampleRate: Int,
    val words: List<EngineWord>,
)

/** Time allowed for one sentence: generous, as slow on-device voices run near real time. */
internal fun partTimeoutMillis(
    part: SpeechSegment,
    first: Boolean,
): Long = (if (first) 60_000L else 20_000L) + (part.end - part.start) * 100L

/** Speaks one [part] into [wave]; throws when the engine fails or doesn't finish within [timeoutMillis]. */
private suspend fun synthesizePart(
    engine: TextToSpeech,
    text: String,
    part: SpeechSegment,
    directory: File,
    audio: File,
    wave: SpeechWaveFile,
    timeoutMillis: Long,
): MadePart {
    val done = CompletableDeferred<Unit>()
    val id = UUID.randomUUID().toString()
    var pcm: EnginePcm? = null
    var receivedAudio = false
    var sampleRate = 0
    val engineWords = mutableListOf<EngineWord>()
    // When the engine last showed signs of life; slow on-device voices (HayaiTTS) stream a long
    // sentence for a while, so the limit counts from the last sign, not from the start
    val lastProgress = AtomicLong(SystemClock.elapsedRealtime())
    engine.setOnUtteranceProgressListener(
        object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                if (utteranceId == id) lastProgress.set(SystemClock.elapsedRealtime())
            }

            override fun onDone(utteranceId: String?) {
                if (utteranceId == id) done.complete(Unit)
            }

            @Deprecated("Platform compatibility")
            override fun onError(utteranceId: String?) {
                if (utteranceId == id) done.completeExceptionally(IllegalStateException("Speech synthesis failed"))
            }

            override fun onError(
                utteranceId: String?,
                errorCode: Int,
            ) {
                if (utteranceId == id) done.completeExceptionally(IllegalStateException("Speech synthesis failed (error $errorCode)"))
            }

            override fun onBeginSynthesis(
                utteranceId: String?,
                sampleRateInHz: Int,
                audioFormat: Int,
                channelCount: Int,
            ) {
                if (utteranceId != id || !done.isActive) return
                lastProgress.set(SystemClock.elapsedRealtime())
                try {
                    val engineFormat = EnginePcm.forAudioFormat(audioFormat)
                    wave.setFormat(sampleRateInHz, channelCount, engineFormat.bits, engineFormat.floatingPoint)
                    pcm = engineFormat
                    sampleRate = sampleRateInHz
                } catch (e: Exception) {
                    done.completeExceptionally(e)
                }
            }

            override fun onRangeStart(
                utteranceId: String?,
                start: Int,
                end: Int,
                frame: Int,
            ) {
                if (utteranceId != id || !done.isActive) return
                synchronized(engineWords) { engineWords += EngineWord(part.start + start, part.start + end, frame.toLong()) }
            }

            override fun onAudioAvailable(
                utteranceId: String?,
                bytes: ByteArray?,
            ) {
                if (utteranceId != id || bytes == null) return
                lastProgress.set(SystemClock.elapsedRealtime())
                try {
                    val engineFormat = pcm ?: error("Speech engine sent audio before its format")
                    val converted = engineFormat.convert(bytes)
                    // Checked under the file's lock, so a late callback from a try that timed out
                    // can't write after its audio was dropped
                    synchronized(wave) {
                        if (!done.isActive || converted.isEmpty()) return
                        wave.append(converted)
                        receivedAudio = true
                    }
                } catch (e: Exception) {
                    done.completeExceptionally(e)
                }
            }
        },
    )
    val temporary = File(directory, "segment-${audio.nameWithoutExtension}.wav")
    try {
        check(engine.synthesizeToFile(text.substring(part.start, part.end), Bundle(), temporary, id) == TextToSpeech.SUCCESS) {
            "Speech engine refused the sentence"
        }
        val started = SystemClock.elapsedRealtime()
        while (withTimeoutOrNull(minOf(1_000L, timeoutMillis)) { done.await() } == null) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastProgress.get() >= timeoutMillis) throw SpeechStuckException("No answer from the voice for ${timeoutMillis / 1000} s")
            if (now - started >= MAX_PART_MILLIS) throw SpeechStuckException("The voice took over ${MAX_PART_MILLIS / 60_000} minutes on one sentence")
        }
        synchronized(wave) {
            if (!receivedAudio) appendWaveFile(wave, temporary)
        }
    } finally {
        // Under the file's lock: once this returns, no callback of this try appends any more
        synchronized(wave) { done.cancel() }
        temporary.delete()
    }
    return MadePart(receivedAudio, sampleRate, synchronized(engineWords) { engineWords.toList() })
}

/** The engine stopped answering on a sentence. */
internal class SpeechStuckException(
    message: String,
) : Exception(message)

private const val PART_ATTEMPTS = 2
private const val MAX_PART_MILLIS = 10 * 60_000L
private const val MAX_SKIPPED_IN_A_ROW = 3

/** Appends the samples of the WAV [file] to [wave]. */
internal fun appendWaveFile(
    wave: SpeechWaveFile,
    file: File,
) {
    val data = readWavePcm(file) ?: return
    val engineFormat = EnginePcm.forWave(data.floatingPoint, data.bitsPerSample)
    wave.setFormat(data.sampleRate, data.channels, engineFormat.bits, engineFormat.floatingPoint)
    java.io.RandomAccessFile(file, "r").use { input ->
        input.seek(data.dataOffset)
        val chunk = ByteArray(64 * 1024)
        var remaining = data.dataLength
        while (remaining > 0) {
            val read = input.read(chunk, 0, minOf(chunk.size.toLong(), remaining).toInt())
            if (read <= 0) break
            wave.append(engineFormat.convert(chunk.copyOf(read)))
            remaining -= read
        }
    }
}

internal suspend fun Context.detectSpeechLocale(text: String): Locale? =
    try {
        withContext(Dispatchers.Default) { detectLocaleFromText(text.take(4000)).firstOrNull()?.locale }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(SPEECH_LOG_TAG, "Language detection unavailable; using device languages", e)
        null
    }

private const val SPEECH_LOG_TAG = "FEEDER_READ_ALOUD"
