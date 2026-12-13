-- Runs inside real KOReader (Linux build, headless): opens a test EPUB with crengine and checks
-- the plugin's CFI <-> xpointer conversion against what crengine itself accepts and shows.
-- Usage (from KOReader's lib dir): ./luajit /plugin/test/koreader_check.lua book.epub cfis.json
package.path = "/plugin/feeder.koplugin/?.lua;" .. package.path
require("setupkoenv")
io.stdout:setvbuf("no")
local DataStorage = require("datastorage")
G_defaults = require("luadefaults"):open()
G_reader_settings = require("luasettings"):open(DataStorage:getDataDir() .. "/settings.reader.lua")
local Device = require("device")
local CanvasContext = require("document/canvascontext")
CanvasContext:init(Device)
local DocumentRegistry = require("document/documentregistry")
local cfi = require("feeder_cfi")
local json = require("feeder_json")
local crypto = require("feeder_crypto")

local file, cfis = arg[1], arg[2]
local doc = DocumentRegistry:openDocument(file)
doc:loadDocument()
doc:render()
print("pages", doc:getPageCount(), "dom", doc._document.getDomVersionWithNormalizedXPointers and "?" or "")
print("libcrypto ok:", pcall(crypto.load), crypto.b64encode(crypto.sha256("x")):sub(1, 8))
local native = doc._document.getEPubCFIFromXPointer ~= nil
print("native CFI:", native)

local book = assert(cfi.openBook(function(p) return doc:getDocumentFileContent(p) end))
local function squash(s) return (s or ""):gsub("%s+", "") end
local function textAt(xp)
    local endxp = xp
    for _ = 1, 5 do endxp = doc:getNextVisibleWordEnd(endxp) or endxp end
    local t = doc:getTextFromXPointers(xp, endxp)
    return type(t) == "table" and t.text or t
end

local list = json.decode(io.open(cfis):read("*a"))
local okText, badText, okBack, badBack, precise = 0, 0, 0, 0, 0
for _, c in ipairs(list) do
    if c.kind == "point" then
        local cands = book:toXPointers(c.cfi)
        local xp
        for i, x in ipairs(cands or {}) do
            if doc:isXPointerInDocument(x) then xp = x; if i == 1 then precise = precise + 1 end break end
        end
        local got = xp and squash(textAt(xp)) or ""
        local want = squash(c.expect):sub(1, 8):gsub("[\128-\255]+$", "")
        if xp and got:sub(1, #want) == want then okText = okText + 1
        else
            badText = badText + 1
            if badText <= 12 then print("TEXT", c.cfi, xp, ("%q"):format(got:sub(1, 20)), ("%q"):format(want)) end
        end
        if xp then
            local back = book:fromXPointer(xp)
            local nat = native and doc._document:getEPubCFIFromXPointer(xp)
            if back and back:gsub("%b[]", "") == c.cfi:gsub("%b[]", "") then okBack = okBack + 1
            else
                badBack = badBack + 1
                if badBack <= 12 then print("BACK", c.cfi, xp, back, nat) end
            end
        end
    end
end
print(string.format("CFI->xp text: %d ok, %d bad (%d precise); xp->CFI: %d same, %d differ", okText, badText, precise, okBack, badBack))

-- Page starts as crengine writes them (its own xpointer style) -> CFI -> xpointer -> same page
local pOk, pBad = 0, 0
for p = 1, doc:getPageCount() do
    local xp = doc:getPageXPointer(p)
    local c = book:fromXPointer(xp)
    local back
    for _, x in ipairs(c and book:toXPointers(c) or {}) do
        if doc:isXPointerInDocument(x) then back = x break end
    end
    local nat = native and doc._document:getEPubCFIFromXPointer(xp)
    if back and doc:getPageFromXPointer(back) == p and (not nat or nat:gsub("%b[]", "") == c) then pOk = pOk + 1
    else
        pBad = pBad + 1
        if pBad <= 10 then print("PAGE", p, xp, c, back, back and doc:getPageFromXPointer(back), nat) end
    end
end
print(string.format("page starts: %d ok, %d bad", pOk, pBad))
