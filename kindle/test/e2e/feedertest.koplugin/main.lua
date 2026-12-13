--[[ Drives the real Feeder plugin inside real KOReader for kindle/test/e2e.mjs:
join with a pair code, list and download a book from (stand-in) Dropbox, open it, check the
position and highlight from "the web" arrived, make a highlight and move on, sync, quit.
Reads /e2e/code.txt, writes /e2e/result.json. ]]
local Event = require("ui/event")
local NetworkMgr = require("ui/network/manager")
local UIManager = require("ui/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local json = require("json")
local logger = require("logger")

local Test = WidgetContainer:extend{ name = "feedertest", is_doc_only = false }
_G.FEEDER_E2E = _G.FEEDER_E2E or { log = {} }
local E = _G.FEEDER_E2E

local function log(...)
    local parts = {}
    for i = 1, select("#", ...) do parts[#parts + 1] = tostring(select(i, ...)) end
    local line = table.concat(parts, " ")
    E.log[#E.log + 1] = line
    logger.info("E2E", line)
end

local function finish(ok, why)
    E.ok = ok
    E.why = why
    local f = io.open("/e2e/result.json", "w")
    f:write(json.encode({ ok = ok, why = why or "", log = E.log, report = E.report or {} }))
    f:close()
    UIManager:scheduleIn(0.5, function() UIManager:quit() end)
end

local function step(fn)
    return function(...)
        local ok, err = xpcall(fn, debug.traceback, ...)
        if not ok then
            log("ERROR", err)
            finish(false, err)
        end
    end
end

local function readFile(p)
    local f = io.open(p, "r")
    if not f then return nil end
    local s = f:read("*a")
    f:close()
    return s
end

local function findWidget(title)
    for _i, w in ipairs(UIManager._window_stack) do
        if w.widget and w.widget.title == title then return w.widget end
    end
end

function Test:init()
    -- The emulator has a network; never ask to turn on Wi-Fi
    NetworkMgr.isOnline = function() return true end
    NetworkMgr.isConnected = function() return true end
    NetworkMgr.runWhenOnline = function(_self, f) f() end
    NetworkMgr.runWhenConnected = function(_self, f) f() end
    if self.ui.document then return end
    if E.started then return end
    E.started = true
    UIManager:scheduleIn(1, step(function() self:startInFileManager() end))
    UIManager:scheduleIn(120, function() if E.ok == nil then finish(false, "timed out") end end)
end

function Test:startInFileManager()
    local cfg = json.decode(readFile("/e2e/code.txt"))
    E.cfg = cfg
    local feeder = assert(self.ui.feeder, "Feeder plugin not loaded")
    if cfg.phase == 2 then
        -- Already joined (same KOReader home): pull the web's changes, reopen the book
        feeder.settings.data.server = cfg.server
        feeder._sync = nil
        local ok
        feeder:syncNow(false, function(r) ok = r end)
        assert(ok, "sync failed")
        local path
        for _id, b in pairs(feeder.settings.data.books) do path = b.path end
        log("reopening", path)
        E.report = {}
        require("apps/reader/readerui"):showReader(path)
        return
    end
    feeder.settings.data.server = cfg.server
    feeder._sync = nil
    log("crypto backend", require("feeder_crypto").backend())
    log("joining with", cfg.code)
    feeder:joinWithCode(cfg.code)
    local sync = feeder:sync()
    assert(sync:isJoined(), "not joined")
    log("joined; cursor", sync.state.cursor, "dropbox", feeder:dropboxLink() and "yes" or "no")
    feeder:showBooks()
    local menu = assert(findWidget("Books from Feeder"), "no book list")
    log("books:", #menu.item_table, menu.item_table[1].text, menu.item_table[1].mandatory)
    E.report = { device_id = feeder.settings.data.device_id, book_list = menu.item_table[1].text, book_pct = menu.item_table[1].mandatory }
    menu:onMenuSelect(menu.item_table[1])
end

function Test:onReaderReady()
    if not E.started or E.reader_done then return end
    E.reader_done = true
    UIManager:scheduleIn(2, step(function() self:checkReader() end))
end

function Test:checkReader()
    local ui, doc, feeder, cfg = self.ui, self.ui.document, self.ui.feeder, E.cfg
    local R = E.report
    if cfg.phase == 2 then
        local target = feeder:firstValid(feeder.epub:toXPointers(cfg.pos_cfi, feeder.strict_fragments))
        R.jump_page, R.target_page = doc:getCurrentPage(), doc:getPageFromXPointer(target)
        log("jumped to page", R.jump_page, "target page", R.target_page)
        R.notes = {}
        for _i, a in ipairs(ui.annotation.annotations) do
            log("annotation", a.color, a.note, a.text)
            R.notes[#R.notes + 1] = a.note or ""
        end
        return finish(true)
    end
    R.book_id = feeder.book_id
    log("open book id", feeder.book_id)
    -- 1. Position from the web: the seeded spot is on the page we jumped to
    local target = feeder:firstValid(feeder.epub:toXPointers(cfg.pos_cfi, feeder.strict_fragments))
    local page_of_target = doc:getPageFromXPointer(target)
    local page_now = doc:getCurrentPage()
    R.jump_page, R.target_page = page_now, page_of_target
    log("jumped to page", page_now, "target page", page_of_target)
    -- 2. Highlight from the web is shown, with its note and color
    local anns = ui.annotation.annotations
    R.annotations_before = #anns
    for _i, a in ipairs(anns) do
        log("annotation", a.color, a.note, a.text)
        if a.note == cfg.hl_note then R.web_hl = { text = a.text, color = a.color } end
    end
    -- 3. Change that highlight's color here (cyan → Feeder "blue") and make a new one with a note
    for _i, a in ipairs(anns) do
        if a.note == cfg.hl_note then a.color = "cyan" end
    end
    ui:handleEvent(Event:new("GotoPage", 5))
    local p0 = doc:getPageXPointer(5)
    local s = p0
    for _ = 1, 3 do s = doc:getNextVisibleWordStart(s) or s end
    local e = s
    for _ = 1, 4 do e = doc:getNextVisibleWordEnd(e) or e end
    local text = doc:getTextFromXPointers(s, e)
    text = type(text) == "table" and text.text or text
    local item = {
        datetime = os.date("%Y-%m-%d %H:%M:%S"), drawer = "lighten", color = "orange",
        text = text, note = "from kindle", pos0 = s, pos1 = e, page = s,
        chapter = ui.toc:getTocTitleByPage(s),
    }
    ui.annotation:addItem(item)
    R.kindle_hl = { text = text }
    log("made highlight", text)
    -- 4. Move on and sync: position + highlights go to Feeder
    ui:handleEvent(Event:new("GotoPage", 20))
    local xp = doc:getXPointer()
    local after = xp
    for _ = 1, 3 do after = doc:getNextVisibleWordEnd(after) or after end
    local t = doc:getTextFromXPointers(xp, after)
    R.page20_text = type(t) == "table" and t.text or t
    R.page20_cfi = feeder:currentCfi()
    log("page 20 cfi", R.page20_cfi, "text", R.page20_text)
    local done
    feeder:syncNow(false, function(ok) done = ok end)
    assert(done, "sync after changes failed")
    log("pending after sync", feeder:sync():pendingCount())
    finish(true)
end

return Test
