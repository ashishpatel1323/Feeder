--[[--
Feeder's sync encryption, byte-compatible with web/src/lib/crypto.ts and the Android app's
crypto/AesCbcWithIntegrity.kt:

  key string:    base64(aesKey 16 bytes) ":" base64(hmacKey 32 bytes)
  cipher string: base64(iv 16 bytes) ":" base64(mac) ":" base64(ciphertext)
  AES-128-CBC with PKCS#7 padding, HMAC-SHA256 over (iv || ciphertext)

Uses the libcrypto (OpenSSL/LibreSSL) that KOReader ships, through LuaJIT's FFI, when it exposes
everything needed (Kindle, Kobo, Linux builds). Android's KOReader links one libkoreader-monolibtic.so
exporting only what KOReader uses, so there it falls back to plain Lua: feeder_aes.lua, KOReader's
ffi/sha2.lua and /dev/urandom.
]]

local ffi = require("ffi")
local bit = require("bit")

local M = {}

local decls = {
    "typedef struct evp_cipher_ctx_st EVP_CIPHER_CTX;",
    "typedef struct evp_cipher_st EVP_CIPHER;",
    "typedef struct evp_md_st EVP_MD;",
    "typedef struct engine_st ENGINE;",
    "EVP_CIPHER_CTX *EVP_CIPHER_CTX_new(void);",
    "void EVP_CIPHER_CTX_free(EVP_CIPHER_CTX *c);",
    "const EVP_CIPHER *EVP_aes_128_cbc(void);",
    "int EVP_EncryptInit_ex(EVP_CIPHER_CTX *ctx, const EVP_CIPHER *type, ENGINE *impl, const unsigned char *key, const unsigned char *iv);",
    "int EVP_EncryptUpdate(EVP_CIPHER_CTX *ctx, unsigned char *out, int *outl, const unsigned char *in, int inl);",
    "int EVP_EncryptFinal_ex(EVP_CIPHER_CTX *ctx, unsigned char *out, int *outl);",
    "int EVP_DecryptInit_ex(EVP_CIPHER_CTX *ctx, const EVP_CIPHER *type, ENGINE *impl, const unsigned char *key, const unsigned char *iv);",
    "int EVP_DecryptUpdate(EVP_CIPHER_CTX *ctx, unsigned char *out, int *outl, const unsigned char *in, int inl);",
    "int EVP_DecryptFinal_ex(EVP_CIPHER_CTX *ctx, unsigned char *out, int *outl);",
    "const EVP_MD *EVP_sha256(void);",
    "unsigned char *HMAC(const EVP_MD *evp_md, const void *key, int key_len, const unsigned char *d, size_t n, unsigned char *md, unsigned int *md_len);",
    "unsigned char *SHA256(const unsigned char *d, size_t n, unsigned char *md);",
    "int RAND_bytes(unsigned char *buf, int num);",
}
for _, d in ipairs(decls) do
    pcall(ffi.cdef, d) -- KOReader or another plugin may have declared some already
end

local NEEDED = { "EVP_CIPHER_CTX_new", "EVP_CIPHER_CTX_free", "EVP_aes_128_cbc", "EVP_EncryptInit_ex", "EVP_EncryptUpdate",
    "EVP_EncryptFinal_ex", "EVP_DecryptInit_ex", "EVP_DecryptUpdate", "EVP_DecryptFinal_ex", "EVP_sha256", "HMAC", "SHA256", "RAND_bytes" }

local function complete(l)
    for _, name in ipairs(NEEDED) do
        if not pcall(function() return l[name] end) then return false end
    end
    return true
end

local lib -- the libcrypto handle, or false when using the Lua fallback
local function load()
    if lib ~= nil then return lib or nil end
    lib = false
    if os.getenv("FEEDER_CRYPTO_FALLBACK") == "1" then return nil end
    local tries = {}
    if os.getenv("FEEDER_LIBCRYPTO") then table.insert(tries, function() return ffi.load(os.getenv("FEEDER_LIBCRYPTO")) end) end
    if ffi.loadlib then
        for _, v in ipairs({ "57", "3", "1.1" }) do
            table.insert(tries, function() return ffi.loadlib("crypto", v) end)
        end
    end
    -- KOReader builds LibreSSL (libcrypto.so.57 or so) or OpenSSL; find whichever is in libs/
    local ok_lfs, lfs = pcall(require, "libs/libkoreader-lfs")
    if ok_lfs and lfs.attributes("libs", "mode") == "directory" then
        for f in lfs.dir("libs") do
            if f:match("^libcrypto%.so") or f:match("^libcrypto.*%.dylib$") then
                table.insert(tries, function() return ffi.load("libs/" .. f) end)
            end
        end
    end
    for _, name in ipairs({ "libs/libcrypto.so.3", "libs/libcrypto.so.1.1", "libs/libcrypto.so", "libcrypto.so.3", "libcrypto.so.1.1", "crypto" }) do
        table.insert(tries, function() return ffi.load(name) end)
    end
    for _, t in ipairs(tries) do
        local ok, l = pcall(t)
        if ok and l and complete(l) then
            lib = l
            return lib
        end
    end
    return nil
end
M.load = load

--- "libcrypto" or "lua" (the fallback)
function M.backend()
    return load() and "libcrypto" or "lua"
end

local sha2
local function luaSha2()
    sha2 = sha2 or require("ffi/sha2") -- ships with KOReader
    return sha2
end

-- Base64 (standard alphabet with padding, like Android Base64.NO_WRAP) ----------------------

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64_INV = {}
for i = 1, 64 do B64_INV[B64:byte(i)] = i - 1 end

function M.b64encode(s)
    local out, n = {}, #s
    for i = 1, n, 3 do
        local a, b, c = s:byte(i, i + 2)
        local v = bit.bor(bit.lshift(a, 16), bit.lshift(b or 0, 8), c or 0)
        local c1 = bit.band(bit.rshift(v, 18), 63) + 1
        local c2 = bit.band(bit.rshift(v, 12), 63) + 1
        local c3 = bit.band(bit.rshift(v, 6), 63) + 1
        local c4 = bit.band(v, 63) + 1
        out[#out + 1] = B64:sub(c1, c1) .. B64:sub(c2, c2)
            .. (b and B64:sub(c3, c3) or "=") .. (c and B64:sub(c4, c4) or "=")
    end
    return table.concat(out)
end

--- Lenient like the web: spaces back to '+', URL alphabet accepted, padding optional.
function M.b64decode(s)
    s = s:gsub("%s", "+"):gsub("-", "+"):gsub("_", "/"):gsub("=", "")
    local out, buf, bits = {}, 0, 0
    for i = 1, #s do
        local v = B64_INV[s:byte(i)]
        if not v then error("bad base64") end
        buf = bit.bor(bit.lshift(buf, 6), v)
        bits = bits + 6
        if bits >= 8 then
            bits = bits - 8
            out[#out + 1] = string.char(bit.band(bit.rshift(buf, bits), 255))
        end
    end
    return table.concat(out)
end

function M.b64url(s)
    return (M.b64encode(s):gsub("%+", "-"):gsub("/", "_"):gsub("=+$", ""))
end

function M.hex(s)
    return (s:gsub(".", function(c) return string.format("%02x", c:byte()) end))
end

-- Primitives -----------------------------------------------------------------------------

function M.hmac(key, data)
    local l = load()
    if not l then
        local h = luaSha2()
        return h.hex2bin(h.hmac(h.sha256, key, data))
    end
    local out = ffi.new("unsigned char[32]")
    local len = ffi.new("unsigned int[1]")
    l.HMAC(l.EVP_sha256(), key, #key, data, #data, out, len)
    return ffi.string(out, len[0])
end

function M.sha256(data)
    local l = load()
    if not l then
        local h = luaSha2()
        return h.hex2bin(h.sha256(data))
    end
    local out = ffi.new("unsigned char[32]")
    l.SHA256(data, #data, out)
    return ffi.string(out, 32)
end

function M.random(n)
    local l = load()
    if not l then
        local f = assert(io.open("/dev/urandom", "rb"), "no /dev/urandom")
        local bytes = f:read(n)
        f:close()
        assert(bytes and #bytes == n, "short read from /dev/urandom")
        return bytes
    end
    local buf = ffi.new("unsigned char[?]", n)
    if l.RAND_bytes(buf, n) ~= 1 then error("RAND_bytes failed") end
    return ffi.string(buf, n)
end

local function cbc(encrypt, key, iv, input)
    local l = load()
    if not l then return require("feeder_aes").cbc(encrypt, key, iv, input) end
    local ctx = l.EVP_CIPHER_CTX_new()
    if ctx == nil then error("EVP_CIPHER_CTX_new failed") end
    local out = ffi.new("unsigned char[?]", #input + 32)
    local len1 = ffi.new("int[1]")
    local len2 = ffi.new("int[1]")
    local ok
    if encrypt then
        ok = l.EVP_EncryptInit_ex(ctx, l.EVP_aes_128_cbc(), nil, key, iv) == 1
            and l.EVP_EncryptUpdate(ctx, out, len1, input, #input) == 1
            and l.EVP_EncryptFinal_ex(ctx, out + len1[0], len2) == 1
    else
        ok = l.EVP_DecryptInit_ex(ctx, l.EVP_aes_128_cbc(), nil, key, iv) == 1
            and l.EVP_DecryptUpdate(ctx, out, len1, input, #input) == 1
            and l.EVP_DecryptFinal_ex(ctx, out + len1[0], len2) == 1
    end
    l.EVP_CIPHER_CTX_free(ctx)
    if not ok then error(encrypt and "encrypt failed" or "decrypt failed") end
    return ffi.string(out, len1[0] + len2[0])
end

M._cbc = cbc -- for tests

-- Feeder's format ------------------------------------------------------------------------

--- "aesKey:hmacKey" → { aes = 16 bytes, hmac = 32 bytes, encoded = normalized key string }
function M.decodeKey(keyString)
    local a, h = keyString:match("^%s*([^:]+):([^:]+)%s*$")
    if not a then error("Secret key must look like \"aesKey:hmacKey\"") end
    local aes, hmac = M.b64decode(a), M.b64decode(h)
    if #aes ~= 16 then error("AES key is not 16 bytes") end
    if #hmac ~= 32 then error("HMAC key is not 32 bytes") end
    return { aes = aes, hmac = hmac, encoded = M.b64encode(aes) .. ":" .. M.b64encode(hmac) }
end

function M.encryptString(plain, keys)
    local iv = M.random(16)
    local cipher = cbc(true, keys.aes, iv, plain)
    local mac = M.hmac(keys.hmac, iv .. cipher)
    return M.b64encode(iv) .. ":" .. M.b64encode(mac) .. ":" .. M.b64encode(cipher)
end

local function sameBytes(a, b)
    if #a ~= #b then return false end
    local diff = 0
    for i = 1, #a do diff = bit.bor(diff, bit.bxor(a:byte(i), b:byte(i))) end
    return diff == 0
end

function M.decryptString(civ, keys)
    local p1, p2, p3 = civ:match("^([^:]+):([^:]+):([^:]+)$")
    if not p1 then error("Cannot parse iv:mac:ciphertext") end
    local iv, mac, cipher = M.b64decode(p1), M.b64decode(p2), M.b64decode(p3)
    if not sameBytes(M.hmac(keys.hmac, iv .. cipher), mac) then error("Integrity check failed (wrong key?)") end
    return cbc(false, keys.aes, iv, cipher)
end

--- Dropbox's content hash of a file (the id of an ebook in Feeder): SHA-256 of the
--- concatenated SHA-256 of every 4 MB block, as hex.
function M.dropboxContentHash(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local parts = {}
    while true do
        local block = f:read(4 * 1024 * 1024)
        if not block or #block == 0 then break end
        parts[#parts + 1] = M.sha256(block)
    end
    f:close()
    return M.hex(M.sha256(table.concat(parts)))
end

function M.uuid()
    local b = { M.random(16):byte(1, 16) }
    b[7] = bit.bor(bit.band(b[7], 0x0f), 0x40)
    b[9] = bit.bor(bit.band(b[9], 0x3f), 0x80)
    local h = string.format(string.rep("%02x", 16), unpack(b))
    return h:sub(1, 8) .. "-" .. h:sub(9, 12) .. "-" .. h:sub(13, 16) .. "-" .. h:sub(17, 20) .. "-" .. h:sub(21, 32)
end

return M
