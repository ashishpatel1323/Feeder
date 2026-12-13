local crypto = require("feeder_crypto")
local json = require("feeder_json")
local Sync = require("feeder_sync")
local NODE = os.getenv("NODE") or "/usr/local/bin/node"
local function sh(cmd) local p = io.popen(cmd); local r = p:read("*a"); p:close(); return (r:gsub("%s+$", "")) end
local function q(s) return "'" .. s:gsub("'", "'\\''") .. "'" end
local fails = 0
local function check(name, ok) print((ok and "ok   " or "FAIL ") .. name); if not ok then fails = fails + 1 end end

local code = crypto.hex(crypto.random(32))
local key = crypto.b64encode(crypto.random(16)) .. ":" .. crypto.b64encode(crypto.random(32))
local s = Sync.new({ state = {} })
s:join(code, key)
local k = s:deriveKeys()
local js = json.decode(sh(NODE .. " test/crosscheck.mjs derive " .. code .. " " .. q(key)))
check("account matches web", js.account == k.account)
check("auth matches web", js.auth == k.auth)
check("record id matches web", js.rid == s:recordId("bookpos", "abc123"))

local text = '{"k":"highlight","key":"x","v":{"text":"Ünïcode “quotes” 😀 and a long line ' .. string.rep("z", 300) .. '"}}'
local fromWeb = sh(NODE .. " test/crosscheck.mjs encrypt " .. code .. " " .. q(key) .. " " .. q(text))
check("decrypts what the web encrypted", crypto.decryptString(fromWeb, k.secret) == text)
local fromLua = crypto.encryptString(text, k.secret)
check("web decrypts what Lua encrypted", sh(NODE .. " test/crosscheck.mjs decrypt " .. code .. " " .. q(key) .. " " .. q(fromLua)) == text)
check("tampered data is refused", not pcall(crypto.decryptString, fromLua:sub(1, -5) .. "AAAA", k.secret))

-- JSON round trip
local v = json.decode('{"a":[1,2,{"b":null}],"s":"\\u00fc\\ud83d\\ude00","n":-1.5e2,"t":true}')
check("json decode", v.s == "ü😀" and v.n == -150 and v.a[3].b == json.null and v.t == true)
check("json encode ascii", json.encode({ p = "/Ebooks/Ünï 😀.epub" }, true) == '{"p":"/Ebooks/\\u00dcn\\u00ef \\ud83d\\ude00.epub"}')
check("json k first", json.encode({ v = 1, key = "a", k = "bookpos" }) == '{"k":"bookpos","key":"a","v":1}')
check("json empty array", json.encode({ push = json.array({}) }) == '{"push":[]}')

-- Join links
local c2, k2 = Sync.parseJoinLink("https://feederapp.nononsenseapps.com/sync/join?sync_code=" .. code .. "&key=" .. key:gsub("%+", "%%2B"):gsub("/", "%%2F"):gsub(":", "%%3A"))
check("join link parses", c2 == code and k2 == key)

-- Content hash: Dropbox's documented example value for an empty file is sha256(sha256-of-nothing-concat) = sha256("")
local tmp = os.tmpname(); local f = io.open(tmp, "wb"); f:write(string.rep("a", 5 * 1024 * 1024)); f:close()
local expect = sh(NODE .. [[ -e "const c=require('crypto');const b=Buffer.alloc(5*1024*1024,'a');const B=4*1024*1024;const p=[];for(let i=0;i<b.length;i+=B)p.push(c.createHash('sha256').update(b.subarray(i,i+B)).digest());console.log(c.createHash('sha256').update(Buffer.concat(p)).digest('hex'))"]])
check("dropbox content hash", crypto.dropboxContentHash(tmp) == expect)
os.remove(tmp)
-- The plain-Lua AES (Android fallback) matches OpenSSL exactly
print("backend:", crypto.backend())
if crypto.backend() == "libcrypto" then
    local aes = require("feeder_aes")
    local same = true
    for n = 0, 70 do
        local key, iv, data = crypto.random(16), crypto.random(16), crypto.random(n)
        local e = crypto._cbc(true, key, iv, data)
        if aes.cbc(true, key, iv, data) ~= e or aes.cbc(false, key, iv, e) ~= data or crypto._cbc(false, key, iv, aes.cbc(true, key, iv, data)) ~= data then
            same = false
        end
    end
    check("Lua AES-128-CBC matches OpenSSL (lengths 0-70)", same)
    check("Lua AES rejects bad padding", not pcall(aes.cbc, false, string.rep("k", 16), string.rep("i", 16), string.rep("x", 16)))
end
check("uuid", crypto.uuid():match("^%x+%-%x+%-4%x+%-[89ab]%x+%-%x+$") ~= nil)
os.exit(fails == 0 and 0 or 1)
