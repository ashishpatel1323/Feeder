--[[--
A small client for Feeder's own sync (v2), the same protocol as web/src/lib/sync2.ts and the
Android app's sync2/Sync2Client.kt.

Every fact is one encrypted last-writer-wins record { id, ts, data } on POST /api/v2/sync:
  id   = base64url(HMAC(idKey, kind "\n" key)), idKey = HMAC(hmacKey, "feeder-sync2 id")
  data = encrypted JSON { k = kind, key = key, v = value }
The account and its password are derived from the sync code and key every device shares, so the
server never sees the key. The plugin only keeps the kinds it uses (see `wanted`) and ignores the
rest without parsing them.

The caller owns persistence: `state` is a plain table the plugin saves with LuaSettings.
  state.code, state.key   the sync code (64 hex) and secret key ("aes:hmac")
  state.cursor            server cursor
  state.known             ["kind\nkey"] = { v = value, ts = ms }: last value exchanged
  state.outbox            ["kind\nkey"] = { k, key, v, ts }: changes still to send
]]

local crypto = require("feeder_crypto")
local json = require("feeder_json")
local http = require("feeder_http")

local Sync = {}
Sync.__index = Sync

Sync.DEFAULT_SERVER = "https://feeder-web-snowy.vercel.app"

local BATCH = 400

local function nowMs()
    return math.floor(os.time() * 1000)
end

--- Replaces JSON nulls with nil, so values survive LuaSettings.
local function clean(v)
    if v == json.null then return nil end
    if type(v) == "table" then
        local out = {}
        for k, x in pairs(v) do out[k] = clean(x) end
        return out
    end
    return v
end
Sync.clean = clean

function Sync.new(opts)
    local self = setmetatable({}, Sync)
    self.server = opts.server or Sync.DEFAULT_SERVER
    self.state = opts.state or {}
    self.save = opts.save or function() end
    self.now = opts.now or nowMs
    self.wanted = opts.wanted or {}
    self.state.known = self.state.known or {}
    self.state.outbox = self.state.outbox or {}
    self.state.cursor = self.state.cursor or 0
    return self
end

function Sync:isJoined()
    return self.state.code ~= nil and self.state.key ~= nil
end

--- Pulls the sync code and key out of a pasted "add device" link (or just the parts).
function Sync.parseJoinLink(text)
    if not text then return nil end
    local code = text:match("sync_code=(%x+)")
    local key = text:match("[?&]key=([^&%s]+)")
    if not code or #code ~= 64 or not key then
        -- "code key" on two lines also works
        code, key = text:match("(%x+)%s+([%w+/=_%-]+:[%w+/=_%-]+)")
        if not code or #code ~= 64 then return nil end
    end
    key = key:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end)
    return code:lower(), key
end

function Sync:join(code, key)
    local keys = crypto.decodeKey(key) -- validates
    self.state.code = code:lower()
    self.state.key = keys.encoded
    self.state.cursor = 0
    self.state.known = {}
    self.state.outbox = {}
    self.keys = nil
    self.save()
end

function Sync:leave()
    self.state.code, self.state.key = nil, nil
    self.state.cursor = 0
    self.state.known = {}
    self.state.outbox = {}
    self.keys = nil
    self.save()
end

function Sync:deriveKeys()
    if self.keys then return self.keys end
    local secret = crypto.decodeKey(self.state.key)
    local code = self.state.code:lower()
    self.keys = {
        secret = secret,
        account = crypto.b64url(crypto.hmac(secret.hmac, "feeder-sync2 account\n" .. code)),
        auth = crypto.b64url(crypto.hmac(secret.hmac, "feeder-sync2 auth\n" .. code)),
        idKey = crypto.hmac(secret.hmac, "feeder-sync2 id"),
    }
    return self.keys
end

function Sync:recordId(kind, key)
    return crypto.b64url(crypto.hmac(self:deriveKeys().idKey, kind .. "\n" .. key))
end

function Sync:known(kind, key)
    return self.state.known[kind .. "\n" .. key]
end

--- Every known record of one kind: key → { v, ts }
function Sync:knownOf(kind)
    local out, prefix = {}, kind .. "\n"
    for k, r in pairs(self.state.known) do
        if k:sub(1, #prefix) == prefix then out[k:sub(#prefix + 1)] = r end
    end
    return out
end

--- Queues a change. ts defaults to now, and always beats the value it replaces.
function Sync:queue(kind, key, value, ts)
    local kn = self:known(kind, key)
    ts = math.max(ts or self.now(), (kn and kn.ts or 0) + 1)
    self.state.outbox[kind .. "\n" .. key] = { k = kind, key = key, v = value, ts = ts }
    self.save()
    return ts
end

function Sync:pendingCount()
    local n = 0
    for _ in pairs(self.state.outbox) do n = n + 1 end
    return n
end

local function post(self, url, body)
    local status, text, err = http.request({
        url = url,
        method = "POST",
        headers = { ["Content-Type"] = "application/json" },
        body = json.encode(body),
    })
    if not status then return nil, "Could not reach the sync server (" .. tostring(err) .. ")" end
    local ok, res = pcall(json.decode, text)
    if status ~= 200 then
        local msg = ok and type(res) == "table" and res.error or text
        return nil, string.format("Sync server said %d: %s", status, tostring(msg):sub(1, 200)), status
    end
    if not ok or type(res) ~= "table" then return nil, "Sync server sent something unreadable" end
    return res
end

--- Sends the outbox and applies what other devices changed.
--- Returns a list of changed records { k, key, v, ts } (wanted kinds only), or nil and an error.
--- progress(n) is told how many records came in so far.
function Sync:run(progress)
    if not self:isJoined() then return nil, "Not joined" end
    local keys = self:deriveKeys()
    local url = self.server .. "/api/v2/sync"

    -- What to send now; changes queued while this runs stay for next time
    local sending = {}
    for _, p in pairs(self.state.outbox) do sending[#sending + 1] = p end
    table.sort(sending, function(a, b) return a.ts < b.ts end)

    local changed, seen = {}, 0
    local function applyAll(res)
        for _, c in ipairs(res.changes or {}) do
            seen = seen + 1
            local ok, plain = pcall(crypto.decryptString, c.data, keys.secret)
            if ok then
                -- Payloads start with {"k":"<kind>" (both the web and Android write k first)
                local kind = plain:match('^%s*{%s*"k"%s*:%s*"([%w_]+)"')
                if not kind or self.wanted[kind] then
                    local ok2, p = pcall(json.decode, plain)
                    if ok2 and type(p) == "table" and type(p.k) == "string" and type(p.key) == "string" and self.wanted[p.k] then
                        local id = p.k .. "\n" .. p.key
                        local kn = self.state.known[id]
                        if not kn or c.ts >= kn.ts then
                            local v = clean(p.v)
                            self.state.known[id] = { v = v, ts = c.ts }
                            changed[#changed + 1] = { k = p.k, key = p.key, v = v, ts = c.ts }
                        end
                    end
                end
            end
        end
        if progress then progress(seen) end
    end

    local i = 1
    repeat
        local batch, sent = json.array({}), {}
        for j = i, math.min(i + BATCH - 1, #sending) do
            local p = sending[j]
            batch[#batch + 1] = {
                id = self:recordId(p.k, p.key),
                ts = p.ts,
                data = crypto.encryptString(json.encode({ k = p.k, key = p.key, v = p.v == nil and json.null or p.v }), keys.secret),
            }
            sent[#sent + 1] = p
        end
        local res, err = post(self, url, { account = keys.account, auth = keys.auth, since = self.state.cursor, push = batch })
        if not res then
            self.save()
            return nil, err
        end
        -- What was sent is now the known value (the answer below may still override it)
        for _, p in ipairs(sent) do
            local id = p.k .. "\n" .. p.key
            local kn = self.state.known[id]
            if not kn or p.ts >= kn.ts then self.state.known[id] = { v = p.v, ts = p.ts } end
            if self.state.outbox[id] == p then self.state.outbox[id] = nil end
        end
        while true do
            applyAll(res)
            self.state.cursor = res.cursor or self.state.cursor
            self.save()
            if not res.more then break end
            res, err = post(self, url, { account = keys.account, auth = keys.auth, since = self.state.cursor, push = json.array({}) })
            if not res then return nil, err end
        end
        i = i + BATCH
    until i > #sending
    self.state.lastSyncAt = self.now()
    self.save()
    return changed
end

-- Joining with a short code -----------------------------------------------------------------
-- Feeder (Settings → Sync → Add a Kindle) leaves the add-device link on the server, encrypted
-- with keys made from a short code, for 10 minutes. The Kindle takes it once.

local PAIR_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

function Sync.normalizePairCode(code)
    return (code or ""):upper():gsub("[^" .. PAIR_ALPHABET .. "]", "")
end

function Sync.pairKeys(code)
    code = Sync.normalizePairCode(code)
    return {
        id = crypto.b64url(crypto.sha256("feeder-pair id\n" .. code)),
        aes = crypto.sha256("feeder-pair aes\n" .. code):sub(1, 16),
        hmac = crypto.sha256("feeder-pair mac\n" .. code),
    }
end

--- Returns sync code, key from a short code, or nil and an error.
function Sync.takePairCode(server, code)
    if #Sync.normalizePairCode(code) < 10 then return nil, "The code has 10 letters and digits" end
    local pk = Sync.pairKeys(code)
    local self = { server = server or Sync.DEFAULT_SERVER }
    local res, err, status = post(self, self.server .. "/api/v2/pair", { op = "take", id = pk.id })
    if not res then
        if status == 404 then return nil, "That code isn't known or has run out. Make a new one in Feeder." end
        return nil, err
    end
    local ok, link = pcall(crypto.decryptString, res.data or "", pk)
    if not ok then return nil, "The code didn't match. Check it and try again." end
    local c, k = Sync.parseJoinLink(link)
    if not c then return nil, "Feeder sent a link this plugin can't read" end
    return c, k
end

return Sync
