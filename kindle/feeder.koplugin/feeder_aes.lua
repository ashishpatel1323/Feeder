--[[--
AES-128 in plain Lua (LuaJIT bit ops), for KOReader builds whose libcrypto doesn't expose AES-CBC
(Android's single libkoreader-monolibtic.so only exports what KOReader itself uses).
Byte-oriented FIPS-197; checked against OpenSSL in kindle/test/test_crypto.lua.
]]

local bit = require("bit")
local bxor, band, lshift, rshift = bit.bxor, bit.band, bit.lshift, bit.rshift

local M = {}

-- GF(2^8) tables
local function gmul(a, b)
    local p = 0
    for _ = 1, 8 do
        if band(b, 1) ~= 0 then p = bxor(p, a) end
        local hi = band(a, 0x80)
        a = band(lshift(a, 1), 0xff)
        if hi ~= 0 then a = bxor(a, 0x1b) end
        b = rshift(b, 1)
    end
    return p
end

local SBOX, INV = {}, {}
do
    -- multiplicative inverse, then the affine transform
    for x = 0, 255 do
        local inv = 0
        if x ~= 0 then
            for y = 1, 255 do
                if gmul(x, y) == 1 then inv = y break end
            end
        end
        local s = inv
        for k = 1, 4 do
            s = bxor(s, band(bxor(lshift(inv, k), rshift(inv, 8 - k)), 0xff))
        end
        s = bxor(s, 0x63)
        SBOX[x] = s
        INV[s] = x
    end
end
local M2, M3, M9, M11, M13, M14 = {}, {}, {}, {}, {}, {}
for x = 0, 255 do
    M2[x], M3[x], M9[x], M11[x], M13[x], M14[x] = gmul(x, 2), gmul(x, 3), gmul(x, 9), gmul(x, 11), gmul(x, 13), gmul(x, 14)
end
local RCON = { 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36 }

--- 16-byte key string → 176 round-key bytes (0-based table)
function M.expand(key)
    assert(#key == 16, "AES-128 key must be 16 bytes")
    local rk = {}
    for i = 0, 15 do rk[i] = key:byte(i + 1) end
    for i = 16, 175, 4 do
        local t0, t1, t2, t3 = rk[i - 4], rk[i - 3], rk[i - 2], rk[i - 1]
        if i % 16 == 0 then
            t0, t1, t2, t3 = bxor(SBOX[t1], RCON[i / 16]), SBOX[t2], SBOX[t3], SBOX[t0]
        end
        rk[i], rk[i + 1], rk[i + 2], rk[i + 3] = bxor(rk[i - 16], t0), bxor(rk[i - 15], t1), bxor(rk[i - 14], t2), bxor(rk[i - 13], t3)
    end
    return rk
end

local s, t = {}, {}

local function encryptBlock(rk, b)
    for i = 0, 15 do s[i] = bxor(b[i], rk[i]) end
    for round = 1, 10 do
        -- SubBytes + ShiftRows
        for c = 0, 3 do
            for r = 0, 3 do t[r + 4 * c] = SBOX[s[r + 4 * ((c + r) % 4)]] end
        end
        local o = round * 16
        if round < 10 then
            for c = 0, 12, 4 do
                local a0, a1, a2, a3 = t[c], t[c + 1], t[c + 2], t[c + 3]
                s[c] = bxor(M2[a0], M3[a1], a2, a3, rk[o + c])
                s[c + 1] = bxor(a0, M2[a1], M3[a2], a3, rk[o + c + 1])
                s[c + 2] = bxor(a0, a1, M2[a2], M3[a3], rk[o + c + 2])
                s[c + 3] = bxor(M3[a0], a1, a2, M2[a3], rk[o + c + 3])
            end
        else
            for i = 0, 15 do s[i] = bxor(t[i], rk[o + i]) end
        end
    end
    return s
end

local function decryptBlock(rk, b)
    for i = 0, 15 do s[i] = bxor(b[i], rk[160 + i]) end
    for round = 9, 0, -1 do
        -- InvShiftRows + InvSubBytes
        for c = 0, 3 do
            for r = 0, 3 do t[r + 4 * c] = INV[s[r + 4 * ((c - r) % 4)]] end
        end
        local o = round * 16
        for i = 0, 15 do t[i] = bxor(t[i], rk[o + i]) end
        if round > 0 then
            for c = 0, 12, 4 do
                local a0, a1, a2, a3 = t[c], t[c + 1], t[c + 2], t[c + 3]
                s[c] = bxor(M14[a0], M11[a1], M13[a2], M9[a3])
                s[c + 1] = bxor(M9[a0], M14[a1], M11[a2], M13[a3])
                s[c + 2] = bxor(M13[a0], M9[a1], M14[a2], M11[a3])
                s[c + 3] = bxor(M11[a0], M13[a1], M9[a2], M14[a3])
            end
        else
            for i = 0, 15 do s[i] = t[i] end
        end
    end
    return s
end

--- AES-128-CBC with PKCS#7 padding, like OpenSSL's EVP_aes_128_cbc.
function M.cbc(encrypt, key, iv, input)
    local rk = M.expand(key)
    local prev, blk, out = {}, {}, {}
    for i = 0, 15 do prev[i] = iv:byte(i + 1) end
    if encrypt then
        local pad = 16 - #input % 16
        input = input .. string.rep(string.char(pad), pad)
        for p = 1, #input, 16 do
            for i = 0, 15 do blk[i] = bxor(input:byte(p + i), prev[i]) end
            local e = encryptBlock(rk, blk)
            local bytes = {}
            for i = 0, 15 do prev[i] = e[i]; bytes[i + 1] = e[i] end
            out[#out + 1] = string.char(unpack(bytes))
        end
        return table.concat(out)
    end
    if #input == 0 or #input % 16 ~= 0 then error("decrypt failed") end
    for p = 1, #input, 16 do
        for i = 0, 15 do blk[i] = input:byte(p + i) end
        local d = decryptBlock(rk, blk)
        local bytes = {}
        for i = 0, 15 do bytes[i + 1] = bxor(d[i], prev[i]); prev[i] = blk[i] end
        out[#out + 1] = string.char(unpack(bytes))
    end
    local plain = table.concat(out)
    local pad = plain:byte(-1)
    if pad < 1 or pad > 16 or plain:sub(-pad) ~= string.rep(string.char(pad), pad) then error("decrypt failed") end
    return plain:sub(1, -pad - 1)
end

return M
