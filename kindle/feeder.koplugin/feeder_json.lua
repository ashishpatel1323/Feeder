--[[--
Small JSON encoder/decoder, so the plugin doesn't depend on which JSON library a KOReader build
ships. JSON null decodes to M.null; M.array(t) marks a table to encode as an array even when empty.
With ascii = true the encoder writes every non-ASCII character as \uXXXX (Dropbox wants that in
its Dropbox-API-Arg header).
]]

local M = {}

M.null = setmetatable({}, { __tostring = function() return "null" end })
local ARRAY = setmetatable({}, { __mode = "k" })

function M.array(t)
    t = t or {}
    ARRAY[t] = true
    return t
end

-- Encoding --------------------------------------------------------------------------------

local escapes = { ['"'] = '\\"', ["\\"] = "\\\\", ["\b"] = "\\b", ["\f"] = "\\f", ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t" }

local function utf8codes(s)
    local i, n = 1, #s
    return function()
        if i > n then return nil end
        local c = s:byte(i)
        local cp, len
        if c < 0x80 then cp, len = c, 1
        elseif c < 0xE0 then cp, len = c % 0x20, 2
        elseif c < 0xF0 then cp, len = c % 0x10, 3
        else cp, len = c % 0x08, 4 end
        for j = 1, len - 1 do
            local cc = s:byte(i + j) or 0x80
            cp = cp * 64 + (cc % 64)
        end
        i = i + len
        return cp
    end
end

local function encodeString(s, ascii)
    s = s:gsub('[%c"\\]', function(c)
        return escapes[c] or string.format("\\u%04x", c:byte())
    end)
    if ascii and s:find("[\128-\255]") then
        local out = {}
        for cp in utf8codes(s) do
            if cp < 0x80 then
                out[#out + 1] = string.char(cp)
            elseif cp < 0x10000 then
                out[#out + 1] = string.format("\\u%04x", cp)
            else
                cp = cp - 0x10000
                out[#out + 1] = string.format("\\u%04x\\u%04x", 0xD800 + math.floor(cp / 0x400), 0xDC00 + cp % 0x400)
            end
        end
        s = table.concat(out)
    end
    return '"' .. s .. '"'
end

local function isArray(t)
    if ARRAY[t] then return true end
    local n = 0
    for k in pairs(t) do
        if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then return false end
        n = n + 1
    end
    if n == 0 then return false end
    for i = 1, n do if t[i] == nil then return false end end
    return true
end

local function encode(v, ascii, out)
    local t = type(v)
    if v == nil or v == M.null then
        out[#out + 1] = "null"
    elseif t == "boolean" then
        out[#out + 1] = v and "true" or "false"
    elseif t == "number" then
        if v ~= v or v == math.huge or v == -math.huge then
            out[#out + 1] = "null"
        elseif v % 1 == 0 and v > -1e15 and v < 1e15 then
            out[#out + 1] = string.format("%d", v)
        else
            out[#out + 1] = string.format("%.14g", v)
        end
    elseif t == "string" then
        out[#out + 1] = encodeString(v, ascii)
    elseif t == "table" then
        if isArray(v) then
            out[#out + 1] = "["
            for i = 1, #v do
                if i > 1 then out[#out + 1] = "," end
                encode(v[i], ascii, out)
            end
            out[#out + 1] = "]"
        else
            -- "k" first, so a payload can be told apart before parsing it (see feeder_sync.lua)
            local keys = {}
            for k in pairs(v) do keys[#keys + 1] = tostring(k) end
            table.sort(keys, function(a, b)
                if a == "k" then return b ~= "k" end
                if b == "k" then return false end
                return a < b
            end)
            out[#out + 1] = "{"
            for i, k in ipairs(keys) do
                if i > 1 then out[#out + 1] = "," end
                out[#out + 1] = encodeString(k, ascii)
                out[#out + 1] = ":"
                encode(v[k], ascii, out)
            end
            out[#out + 1] = "}"
        end
    else
        error("cannot encode " .. t)
    end
end

function M.encode(v, ascii)
    local out = {}
    encode(v, ascii, out)
    return table.concat(out)
end

-- Decoding --------------------------------------------------------------------------------

local function utf8char(cp)
    if cp < 0x80 then return string.char(cp) end
    if cp < 0x800 then return string.char(0xC0 + math.floor(cp / 64), 0x80 + cp % 64) end
    if cp < 0x10000 then
        return string.char(0xE0 + math.floor(cp / 4096), 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
    end
    return string.char(0xF0 + math.floor(cp / 262144), 0x80 + math.floor(cp / 4096) % 64, 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
end

local decodeValue

local function skip(s, i)
    return s:find("[^ \t\r\n]", i) or #s + 1
end

local function decodeString(s, i)
    -- s:sub(i, i) == '"'
    local out = {}
    local j = i + 1
    while true do
        local a, b = s:find('["\\]', j)
        if not a then error("unterminated string") end
        out[#out + 1] = s:sub(j, a - 1)
        if s:sub(a, a) == '"' then return table.concat(out), a + 1 end
        local e = s:sub(a + 1, a + 1)
        if e == "u" then
            local cp = tonumber(s:sub(a + 2, a + 5), 16)
            local nextj = a + 6
            if cp >= 0xD800 and cp <= 0xDBFF and s:sub(nextj, nextj + 1) == "\\u" then
                local lo = tonumber(s:sub(nextj + 2, nextj + 5), 16)
                if lo and lo >= 0xDC00 and lo <= 0xDFFF then
                    cp = 0x10000 + (cp - 0xD800) * 0x400 + (lo - 0xDC00)
                    nextj = nextj + 6
                end
            end
            out[#out + 1] = utf8char(cp)
            j = nextj
        else
            local map = { b = "\b", f = "\f", n = "\n", r = "\r", t = "\t" }
            out[#out + 1] = map[e] or e
            j = a + 2
        end
    end
end

function decodeValue(s, i)
    i = skip(s, i)
    local c = s:sub(i, i)
    if c == "{" then
        local obj = {}
        i = skip(s, i + 1)
        if s:sub(i, i) == "}" then return obj, i + 1 end
        while true do
            i = skip(s, i)
            if s:sub(i, i) ~= '"' then error("expected key at " .. i) end
            local k
            k, i = decodeString(s, i)
            i = skip(s, i)
            if s:sub(i, i) ~= ":" then error("expected : at " .. i) end
            local v
            v, i = decodeValue(s, i + 1)
            obj[k] = v
            i = skip(s, i)
            local d = s:sub(i, i)
            if d == "}" then return obj, i + 1 end
            if d ~= "," then error("expected , at " .. i) end
            i = i + 1
        end
    elseif c == "[" then
        local arr = M.array({})
        i = skip(s, i + 1)
        if s:sub(i, i) == "]" then return arr, i + 1 end
        while true do
            local v
            v, i = decodeValue(s, i)
            arr[#arr + 1] = v
            i = skip(s, i)
            local d = s:sub(i, i)
            if d == "]" then return arr, i + 1 end
            if d ~= "," then error("expected , at " .. i) end
            i = i + 1
        end
    elseif c == '"' then
        return decodeString(s, i)
    elseif s:sub(i, i + 3) == "true" then
        return true, i + 4
    elseif s:sub(i, i + 4) == "false" then
        return false, i + 5
    elseif s:sub(i, i + 3) == "null" then
        return M.null, i + 4
    else
        local num = s:match("^-?%d+%.?%d*[eE]?[-+]?%d*", i)
        if not num or num == "" then error("unexpected character at " .. i) end
        return tonumber(num), i + #num
    end
end

function M.decode(s)
    local v = decodeValue(s, 1)
    return v
end

--- nil for JSON null
function M.val(v)
    if v == M.null then return nil end
    return v
end

return M
