package com.nononsenseapps.feeder.sync2

import com.nononsenseapps.feeder.crypto.AesCbcWithIntegrity
import com.nononsenseapps.feeder.crypto.SecretKeys
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.URLDecoder
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.spec.SecretKeySpec

/**
 * "Add a Kindle": a short code another device types to join this sync (the Feeder plugin for
 * KOReader, kindle/ in the repo). This device encrypts its add-device link with keys made from
 * the code and leaves it on the sync server for 10 minutes; the server sees neither the code nor
 * the link, and hands the link out once. Must match web/src/lib/pairCode.ts and
 * kindle/feeder.koplugin/feeder_sync.lua byte for byte.
 */
object PairCode {
    const val ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    const val LENGTH = 10
    const val TTL_MS = 10 * 60_000L

    fun random(): String {
        val bytes = ByteArray(LENGTH)
        SecureRandom().nextBytes(bytes)
        return bytes.map { ALPHABET[(it.toInt() and 0xff) % ALPHABET.length] }.joinToString("")
    }

    /** "K7Q4MX29PB" → "K7Q4-MX29-PB" */
    fun format(code: String): String = code.chunked(4).joinToString("-")

    fun normalize(code: String): String = code.uppercase().filter { it in ALPHABET }

    private fun sha256(text: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))

    fun id(code: String): String = Sync2Keys.b64url(sha256("feeder-pair id\n${normalize(code)}"))

    fun keys(code: String): SecretKeys {
        val c = normalize(code)
        return SecretKeys(
            SecretKeySpec(sha256("feeder-pair aes\n$c").copyOf(16), "AES"),
            SecretKeySpec(sha256("feeder-pair mac\n$c"), "HmacSHA256"),
        )
    }

    /**
     * Leaves [addDeviceLink] (".../sync/join?sync_code=…&key=…") on the sync server under a new
     * code and returns the code. Blocking: call it off the main thread.
     */
    fun make(
        okHttpClient: OkHttpClient,
        addDeviceLink: String,
    ): String {
        val syncCode = addDeviceLink.substringAfter("sync_code=").take(64)
        val secretKey = URLDecoder.decode(addDeviceLink.substringAfter("key=").substringBefore("&"), "UTF-8")
        require(syncCode.length == 64 && AesCbcWithIntegrity.isKeyDecodable(secretKey)) { "Sync isn't set up on this device" }
        val secret = AesCbcWithIntegrity.decodeKey(secretKey)
        val account = Sync2Keys(syncCode, secret.integrityKey.encoded)
        val code = random()
        val body =
            JSONObject()
                .put("op", "put")
                .put("account", account.account)
                .put("auth", account.auth)
                .put("id", id(code))
                .put("data", AesCbcWithIntegrity.encryptString(addDeviceLink, keys(code)))
                .toString()
        val request =
            Request
                .Builder()
                .url("$SYNC2_SERVER/api/v2/pair")
                .post(body.toRequestBody("application/json".toMediaType()))
                .build()
        okHttpClient.newCall(request).execute().use { res ->
            if (!res.isSuccessful) {
                val text = res.body?.string() ?: ""
                val msg = runCatching { JSONObject(text).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() } ?: "HTTP ${res.code}"
                throw IllegalStateException(msg)
            }
        }
        return code
    }
}
