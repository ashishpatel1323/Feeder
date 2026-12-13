--[[--
Feeder for KOReader.

Joins Feeder's own sync (the same one the phone and the web use), lists the ebooks in Feeder's
Dropbox folder and downloads them, and keeps reading positions, highlights and notes in step.

@module koplugin.feeder
]]

local ButtonDialog = require("ui/widget/buttondialog")
local ConfirmBox = require("ui/widget/confirmbox")
local DataStorage = require("datastorage")
local Device = require("device")
local Dispatcher = require("dispatcher")
local Event = require("ui/event")
local InfoMessage = require("ui/widget/infomessage")
local InputDialog = require("ui/widget/inputdialog")
local LuaSettings = require("luasettings")
local Menu = require("ui/widget/menu")
local NetworkMgr = require("ui/network/manager")
local Notification = require("ui/widget/notification")
local UIManager = require("ui/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local logger = require("logger")
local util = require("util")
local _ = require("gettext")
local T = require("ffi/util").template

local crypto = require("feeder_crypto")
local Sync = require("feeder_sync")
local Dropbox = require("feeder_dropbox")
local CFI = require("feeder_cfi")
local Highlights = require("feeder_highlights")

local WANTED = { dropbox = true, bookpos = true, highlight = true, bookmeta = true, shelfstatus = true }
local BOOK_EXTENSIONS = { epub = true, pdf = true, cbz = true, mobi = true, azw3 = true, azw = true, kf8 = true, fb2 = true, fbz = true }
local BOOK_ITEM_PREFIX = "ebook:\n"
local PUSH_DELAY = 15 -- seconds after the last page turn
local RESAY_SHELF = 7 * 86400 -- each device says what's on its shelf weekly (libraryCatalog.ts)

local Feeder = WidgetContainer:extend{
    name = "feeder",
    is_doc_only = false,
}

-- Settings ---------------------------------------------------------------------------------

local function settingsPath()
    return DataStorage:getSettingsDir() .. "/feeder.lua"
end

function Feeder:loadSettings()
    if self.settings then return end
    self.settings = LuaSettings:open(settingsPath())
    local s = self.settings.data
    s.sync = s.sync or {}
    s.books = s.books or {}     -- id → { path, title, author, ext, size, shelf_ts }
    s.hashes = s.hashes or {}   -- path → { id, size, mtime }
    s.positions = s.positions or {} -- id → { cfi, f, ts }: last position saved or taken here
    s.hl = s.hl or {}           -- id → highlight map (feeder_highlights.lua)
    s.dropbox_cache = s.dropbox_cache or {}
    s.jump = s.jump or "auto"   -- "auto" | "ask" | "off"
    if not s.device_id then
        s.device_id = crypto.hex(crypto.random(8))
        self.settings:flush()
    end
end

function Feeder:save()
    if self.settings then self.settings:flush() end
end

function Feeder:deviceName()
    local model = Device.model or (Device.isKindle and Device:isKindle() and "Kindle") or "KOReader"
    if Device.isKindle and Device:isKindle() and not tostring(model):find("Kindle") then
        model = "Kindle " .. model
    end
    return tostring(model):gsub("(%l)(%u)", "%1 %2")
end

function Feeder:sync()
    if not self._sync then
        self:loadSettings()
        self._sync = Sync.new({
            state = self.settings.data.sync,
            save = function() self:save() end,
            wanted = WANTED,
            server = self.settings.data.server,
        })
    end
    return self._sync
end

-- Life cycle -------------------------------------------------------------------------------

function Feeder:init()
    self:loadSettings()
    self.ui.menu:registerToMainMenu(self)
    self:onDispatcherRegisterActions()
    UIManager:nextTick(function() self:checkJoinFile() end)
end

function Feeder:onDispatcherRegisterActions()
    Dispatcher:registerAction("feeder_sync", { category = "none", event = "FeederSync", title = _("Feeder: sync now"), reader = true, filemanager = true })
    Dispatcher:registerAction("feeder_books", { category = "none", event = "FeederBooks", title = _("Feeder: books"), reader = true, filemanager = true })
end

function Feeder:onFeederSync() self:syncNow(true) end
function Feeder:onFeederBooks() self:showBooks() end

--- A koreader/feeder-sync.txt holding the add-device link joins without typing.
function Feeder:checkJoinFile()
    if self:sync():isJoined() then return end
    for _i, path in ipairs({ DataStorage:getDataDir() .. "/feeder-sync.txt", DataStorage:getFullDataDir() .. "/feeder-sync.txt" }) do
        local f = io.open(path, "r")
        if f then
            local text = f:read("*a")
            f:close()
            local code, key = Sync.parseJoinLink(text)
            if code then
                local ok, err = pcall(function() self:sync():join(code, key) end)
                os.remove(path)
                if ok then
                    UIManager:show(InfoMessage:new{ text = _("Feeder: joined your sync from feeder-sync.txt. Turn on Wi-Fi and choose Feeder → Sync now.") })
                else
                    UIManager:show(InfoMessage:new{ text = T(_("Feeder: feeder-sync.txt didn't work: %1"), tostring(err)) })
                end
                return
            end
        end
    end
end

-- Menu -------------------------------------------------------------------------------------

local function ago(ms)
    if not ms then return _("never") end
    local s = os.time() - math.floor(ms / 1000)
    if s < 90 then return _("just now") end
    if s < 3600 then return T(_("%1 min ago"), math.floor(s / 60)) end
    if s < 86400 then return T(_("%1 h ago"), math.floor(s / 3600)) end
    return T(_("%1 days ago"), math.floor(s / 86400))
end

function Feeder:addToMainMenu(menu_items)
    menu_items.feeder = {
        text = _("Feeder"),
        sorting_hint = "tools",
        sub_item_table_func = function()
            local joined = self:sync():isJoined()
            local items = {}
            if not joined then
                table.insert(items, {
                    text = _("Join Feeder sync…"),
                    keep_menu_open = true,
                    callback = function() self:askJoinCode() end,
                })
                table.insert(items, {
                    text = _("How to join"),
                    keep_menu_open = true,
                    callback = function()
                        UIManager:show(InfoMessage:new{ text = _([[In Feeder on your phone or the web, open Settings → Sync → Add a Kindle. It shows a code for 10 minutes. Choose Join Feeder sync… here and type it.

Without Wi-Fi: save the add-device link from Feeder's Sync settings in a file called feeder-sync.txt in the koreader folder, then restart KOReader.]]) })
                    end,
                })
                return items
            end
            table.insert(items, {
                text_func = function()
                    local n = self:sync():pendingCount()
                    return T(_("Synced %1"), ago(self:sync().state.lastSyncAt)) .. (n > 0 and T(_(" · %1 to send"), n) or "")
                end,
                enabled = false,
            })
            table.insert(items, {
                text = _("Books from Feeder"),
                callback = function() self:showBooks() end,
            })
            table.insert(items, {
                text = _("Sync now"),
                keep_menu_open = true,
                callback = function(touchmenu) self:syncNow(true, function() if touchmenu then touchmenu:updateItems() end end) end,
            })
            table.insert(items, {
                text = _("When another device read further"),
                sub_item_table = {
                    self:jumpItem("auto", _("Go there, and say so")),
                    self:jumpItem("ask", _("Ask first")),
                    self:jumpItem("off", _("Stay here")),
                },
            })
            table.insert(items, {
                text_func = function() return T(_("Download folder: %1"), self:downloadDir()) end,
                keep_menu_open = true,
                callback = function(touchmenu) self:chooseDownloadDir(touchmenu) end,
                separator = true,
            })
            table.insert(items, {
                text = _("Leave Feeder sync"),
                keep_menu_open = true,
                callback = function(touchmenu)
                    UIManager:show(ConfirmBox:new{
                        text = _("Stop syncing this device with Feeder? Books and highlights stay here."),
                        ok_text = _("Leave"),
                        ok_callback = function()
                            self:sync():leave()
                            self.settings.data.hl = {}
                            self.settings.data.positions = {}
                            self:save()
                            if touchmenu then touchmenu:updateItems() end
                        end,
                    })
                end,
            })
            return items
        end,
    }
end

function Feeder:jumpItem(value, text)
    return {
        text = text,
        checked_func = function() return self.settings.data.jump == value end,
        callback = function()
            self.settings.data.jump = value
            self:save()
        end,
    }
end

function Feeder:downloadDir()
    local dir = self.settings.data.download_dir
    if dir then return dir end
    local home = G_reader_settings:readSetting("home_dir") or Device.home_dir or DataStorage:getDataDir()
    return home:gsub("/$", "") .. "/Feeder"
end

function Feeder:chooseDownloadDir(touchmenu)
    local PathChooser = require("ui/widget/pathchooser")
    UIManager:show(PathChooser:new{
        select_file = false,
        path = self:downloadDir():gsub("/Feeder$", ""),
        onConfirm = function(path)
            self.settings.data.download_dir = path:gsub("/$", "") .. "/Feeder"
            self:save()
            if touchmenu then touchmenu:updateItems() end
        end,
    })
end

-- Joining ----------------------------------------------------------------------------------

function Feeder:askJoinCode()
    local dialog
    dialog = InputDialog:new{
        title = _("Code from Feeder"),
        description = _("In Feeder: Settings → Sync → Add a Kindle"),
        input_hint = "K7Q4-MX29-PB",
        buttons = {{
            { text = _("Cancel"), id = "close", callback = function() UIManager:close(dialog) end },
            {
                text = _("Join"),
                is_enter_default = true,
                callback = function()
                    local code = dialog:getInputText()
                    UIManager:close(dialog)
                    NetworkMgr:runWhenOnline(function() self:joinWithCode(code) end)
                end,
            },
        }},
    }
    UIManager:show(dialog)
    dialog:onShowKeyboard()
end

function Feeder:joinWithCode(code)
    local msg = InfoMessage:new{ text = _("Joining Feeder sync…") }
    UIManager:show(msg)
    UIManager:forceRePaint()
    local syncCode, key = Sync.takePairCode(self.settings.data.server, code)
    UIManager:close(msg)
    if not syncCode then
        logger.warn("Feeder: joining with a code failed:", key)
        UIManager:show(InfoMessage:new{ text = key })
        return
    end
    self:sync():join(syncCode, key)
    self:syncNow(true, function(ok)
        if ok then
            UIManager:show(ConfirmBox:new{
                text = _("This device now syncs with Feeder. See your books?"),
                ok_text = _("Books"),
                ok_callback = function() self:showBooks() end,
            })
        end
    end)
end

-- Syncing ----------------------------------------------------------------------------------

function Feeder:isOnline()
    return NetworkMgr:isOnline()
end

--- Sends what changed here and applies what other devices changed.
--- interactive: say what happened and turn on Wi-Fi if needed. done(ok) after.
function Feeder:syncNow(interactive, done)
    local sync = self:sync()
    if not sync:isJoined() then
        if interactive then self:askJoinCode() end
        return
    end
    local function run()
        if self.syncing then return end
        self.syncing = true
        self:collectLocalChanges()
        local msg
        if interactive then
            msg = InfoMessage:new{ text = _("Syncing with Feeder…") }
            UIManager:show(msg)
            UIManager:forceRePaint()
        end
        local first = (sync.state.cursor or 0) == 0
        local changed, err = sync:run(function(n)
            if msg and first and n >= 1000 then
                UIManager:close(msg)
                msg = InfoMessage:new{ text = T(_("Syncing with Feeder… %1 records"), n) }
                UIManager:show(msg)
                UIManager:forceRePaint()
            end
        end)
        if msg then UIManager:close(msg) end
        self.syncing = false
        if not changed then
            logger.warn("Feeder sync failed:", err)
            if interactive then UIManager:show(InfoMessage:new{ text = T(_("Feeder sync didn't work: %1"), err) }) end
            if done then done(false) end
            return
        end
        self:applyRemoteChanges(changed, interactive)
        -- Highlights may have been queued while applying: send them right away
        if sync:pendingCount() > 0 then sync:run() end
        if interactive then
            UIManager:show(Notification:new{ text = _("Feeder: synced") })
        end
        if done then done(true) end
    end
    if interactive then
        NetworkMgr:runWhenOnline(run)
    elseif self:isOnline() then
        run()
    end
end

--- What changed here since the last sync: the open book's position and highlights, and the
--- shelf (which books this device has).
function Feeder:collectLocalChanges()
    if self.ui.document and self.book_id then
        self:queuePosition()
        self:syncHighlights()
    end
    self:queueShelf()
end

function Feeder:applyRemoteChanges(changed, interactive)
    if not (self.ui.document and self.book_id) then return end
    for _i, c in ipairs(changed) do
        if c.k == "bookpos" and c.key == self.book_id then
            self:maybeJump(interactive)
        end
    end
    self:syncHighlights()
end

-- Books ------------------------------------------------------------------------------------

local function extOf(name)
    local n = name:lower()
    if n:match("%.fb2%.zip$") then return "fbz" end
    return n:match("%.([%w]+)$") or ""
end

local function titleFromName(name)
    local t = name:gsub("%.fb2%.zip$", ""):gsub("%.[%w]+$", ""):gsub("_", " ")
    t = util.trim and util.trim(t) or t
    return t ~= "" and t or _("Untitled")
end

function Feeder:dropboxLink()
    local r = self:sync():known("dropbox", "main")
    local v = r and r.v
    if type(v) == "table" and v.appKey and v.refreshToken and not v.deleted then return v end
end

function Feeder:bookTitle(id, fallback)
    local m = self:sync():known("bookmeta", "ebook:" .. id)
    local v = m and m.v
    return (type(v) == "table" and v.t and v.t ~= "" and v.t) or fallback, (type(v) == "table" and v.a ~= "" and v.a) or nil
end

function Feeder:isDownloaded(id)
    local b = self.settings.data.books[id]
    return b and b.path and lfs.attributes(b.path, "mode") == "file"
end

function Feeder:showBooks()
    local sync = self:sync()
    if not sync:isJoined() then
        self:askJoinCode()
        return
    end
    NetworkMgr:runWhenOnline(function()
        local link = self:dropboxLink()
        if not link then
            -- The Dropbox sign-in comes with sync; maybe this device hasn't synced yet
            self:syncNow(false)
            link = self:dropboxLink()
        end
        if not link then
            UIManager:show(InfoMessage:new{ text = _("Feeder isn't signed in to Dropbox. Sign in under Ebooks on your phone or the web, then sync here.") })
            return
        end
        local msg = InfoMessage:new{ text = _("Getting your Feeder books…") }
        UIManager:show(msg)
        UIManager:forceRePaint()
        local files, err = Dropbox.listFolder(link, self.settings.data.dropbox_cache, Dropbox.EBOOKS_FOLDER)
        UIManager:close(msg)
        self:save()
        if not files then
            UIManager:show(InfoMessage:new{ text = err })
            return
        end
        self:showBookList(files)
    end)
end

function Feeder:showBookList(files)
    local sync = self:sync()
    local books = {}
    for _i, f in ipairs(files) do
        if BOOK_EXTENSIONS[extOf(f.name)] and f.hash then
            local title, author = self:bookTitle(f.hash, titleFromName(f.name))
            local status = sync:known("shelfstatus", "ebook:" .. f.hash)
            local pos = sync:known("bookpos", f.hash)
            books[#books + 1] = {
                file = f, id = f.hash, title = title, author = author,
                status = status and status.v and status.v.s,
                f = pos and pos.v and pos.v.f, ts = pos and pos.ts or 0,
            }
        end
    end
    self.library = {}
    for _i, b in ipairs(books) do self.library[b.id] = b end
    -- Reading now first (by when last read), then the rest by title
    table.sort(books, function(a, b)
        local ar = (a.status == "current" or (a.f and a.f > 0 and a.f < 0.99 and a.status ~= "done")) and 1 or 0
        local br = (b.status == "current" or (b.f and b.f > 0 and b.f < 0.99 and b.status ~= "done")) and 1 or 0
        if ar ~= br then return ar > br end
        if ar == 1 and a.ts ~= b.ts then return a.ts > b.ts end
        return a.title:lower() < b.title:lower()
    end)
    local items = {}
    for _i, b in ipairs(books) do
        local mark = self:isDownloaded(b.id) and "✓ " or ""
        local pct = b.f and b.f > 0 and string.format("%d%%", math.floor(b.f * 100 + 0.5)) or ""
        items[#items + 1] = {
            text = mark .. b.title .. (b.author and (" · " .. b.author) or ""),
            mandatory = pct,
            book = b,
        }
    end
    if #items == 0 then
        UIManager:show(InfoMessage:new{ text = _("No ebooks in Feeder's Dropbox folder (Apps/Feeder/Ebooks) yet.") })
        return
    end
    local menu
    menu = Menu:new{
        title = _("Books from Feeder"),
        item_table = items,
        is_borderless = true,
        is_popout = false,
        covers_fullscreen = true,
        onMenuSelect = function(_menu, item)
            UIManager:close(menu)
            self:openBook(item.book)
        end,
        onMenuHold = function(_menu, item)
            self:bookOptions(item.book, function() UIManager:close(menu) self:showBookList(files) end)
        end,
        close_callback = function() UIManager:close(menu) end,
    }
    UIManager:show(menu)
end

function Feeder:bookOptions(book, refresh)
    local dialog
    local buttons = {}
    if self:isDownloaded(book.id) then
        table.insert(buttons, {{ text = _("Remove from this device"), callback = function()
            UIManager:close(dialog)
            local b = self.settings.data.books[book.id]
            if b and b.path then
                local DocSettings = require("docsettings")
                os.remove(b.path)
                pcall(function() DocSettings:open(b.path):purge() end)
                self.settings.data.hashes[b.path] = nil
            end
            self.settings.data.books[book.id] = nil
            self:sync():queue("shelf", "ebook:" .. book.id .. "@" .. self.settings.data.device_id, { deleted = true })
            self:save()
            refresh()
        end }})
    else
        table.insert(buttons, {{ text = _("Download"), callback = function()
            UIManager:close(dialog)
            self:downloadBook(book)
            refresh()
        end }})
    end
    table.insert(buttons, {{ text = _("Cancel"), callback = function() UIManager:close(dialog) end }})
    dialog = ButtonDialog:new{ title = book.title, buttons = buttons }
    UIManager:show(dialog)
end

local function safeName(s)
    s = s:gsub("[%c/\\:%*%?\"<>|]", "_"):gsub("^%s+", ""):gsub("%s+$", "")
    if #s > 120 then s = s:sub(1, 120) end
    return s ~= "" and s or "book"
end

function Feeder:downloadBook(book)
    local link = self:dropboxLink()
    if not link then return nil, _("Feeder isn't signed in to Dropbox") end
    local dir = self:downloadDir()
    util.makePath(dir)
    local ext = extOf(book.file.name)
    local path = dir .. "/" .. safeName(book.title) .. "." .. (ext == "fbz" and "fb2.zip" or ext)
    local existing = self.settings.data.hashes[path]
    if lfs.attributes(path, "mode") == "file" and not (existing and existing.id == book.id) then
        path = dir .. "/" .. safeName(book.title) .. " " .. book.id:sub(1, 6) .. "." .. ext
    end
    local msg = InfoMessage:new{ text = T(_("Downloading %1…"), book.title) }
    UIManager:show(msg)
    UIManager:forceRePaint()
    local ok, err = Dropbox.download(link, self.settings.data.dropbox_cache, book.file.path, path)
    UIManager:close(msg)
    if not ok then
        UIManager:show(InfoMessage:new{ text = T(_("Download didn't work: %1"), err) })
        return nil, err
    end
    local attr = lfs.attributes(path)
    self.settings.data.books[book.id] = { path = path, title = book.title, author = book.author, ext = ext, size = attr and attr.size }
    self.settings.data.hashes[path] = { id = book.id, size = attr and attr.size, mtime = attr and attr.modification }
    self:save()
    self:queueShelf()
    return path
end

function Feeder:openBook(book)
    local path = self:isDownloaded(book.id) and self.settings.data.books[book.id].path
    if not path then
        local err
        path, err = self:downloadBook(book)
        if not path then return end
    end
    local ReaderUI = require("apps/reader/readerui")
    ReaderUI:showReader(path)
end

--- Tells other devices which books this one has (sync kind "shelf", libraryCatalog.ts).
function Feeder:queueShelf()
    local sync = self:sync()
    if not sync:isJoined() then return end
    local now = os.time()
    for id, b in pairs(self.settings.data.books) do
        if b.path and lfs.attributes(b.path, "mode") == "file" and (b.shelf_ts or 0) < now - RESAY_SHELF then
            local v = { t = b.title or "", n = b.size or 0, d = 1, l = 1, dn = self:deviceName() }
            if b.author and b.author ~= "" then v.a = b.author end
            sync:queue("shelf", "ebook:" .. id .. "@" .. self.settings.data.device_id, v)
            b.shelf_ts = now
        end
    end
    self:save()
end

-- The open book ----------------------------------------------------------------------------

--- The Feeder id (Dropbox content hash) of the open book, or nil when it isn't in Feeder.
function Feeder:identifyBook(path)
    local s = self.settings.data
    local attr = lfs.attributes(path)
    if not attr then return nil end
    local h = s.hashes[path]
    local id
    if h and h.size == attr.size and h.mtime == attr.modification then
        id = h.id
    else
        id = crypto.dropboxContentHash(path)
        s.hashes[path] = { id = id, size = attr.size, mtime = attr.modification }
        self:save()
    end
    if not id then return nil end
    if s.books[id] or self:sync():known("bookpos", id) or (self.library and self.library[id]) then
        if not s.books[id] then
            local name = path:match("([^/]+)$")
            local title, author = self:bookTitle(id, titleFromName(name))
            s.books[id] = { path = path, title = title, author = author, ext = extOf(name), size = attr.size }
            self:save()
        elseif s.books[id].path ~= path then
            s.books[id].path = path
            self:save()
        end
        return id
    end
end

function Feeder:onReaderReady()
    if not self.ui.document or not self:sync():isJoined() then return end
    local path = self.ui.document.file
    local ok, id = pcall(self.identifyBook, self, path)
    if not ok then
        logger.warn("Feeder: could not identify book", id)
        return
    end
    self.book_id = id
    self.epub = nil
    self.hl_fresh = true
    if not id then return end
    local ext = extOf(path)
    if ext == "epub" and self.ui.rolling then
        local doc = self.ui.document
        self.epub = CFI.openBook(function(p) return doc:getDocumentFileContent(p) end)
        local dom = self.ui.doc_settings and self.ui.doc_settings:readSetting("cre_dom_version")
        self.strict_fragments = dom ~= nil and dom < 20240114
    end
    -- Take the newest position and highlights now, then pull fresh ones if we're online
    UIManager:nextTick(function()
        self:maybeJump(false)
        self:syncHighlights()
        if self:isOnline() then self:syncNow(false) end
    end)
end

function Feeder:onCloseDocument()
    if self.book_id then
        self:queuePosition()
        self:syncHighlights()
        if self:isOnline() then
            local sync = self:sync()
            if sync:pendingCount() > 0 then
                local ok, err = pcall(sync.run, sync)
                if not ok then logger.warn("Feeder: sync on close failed", err) end
            end
        end
    end
    if self.push_task then UIManager:unschedule(self.push_task) end
    self.book_id, self.epub = nil, nil
end

function Feeder:schedulePush()
    if not self.book_id then return end
    if self.push_task then UIManager:unschedule(self.push_task) end
    self.push_task = function()
        self.push_task = nil
        self:queuePosition()
        if self:isOnline() then self:syncNow(false) end
    end
    UIManager:scheduleIn(PUSH_DELAY, self.push_task)
end

function Feeder:onPageUpdate()
    if self.book_id and not self.jumping then self:schedulePush() end
end
Feeder.onPosUpdate = Feeder.onPageUpdate

function Feeder:onSuspend()
    if self.book_id then
        self:queuePosition()
        self:syncHighlights()
        if self:isOnline() then pcall(function() self:sync():run() end) end
    end
end

function Feeder:onResume()
    if self.book_id and self:isOnline() then
        UIManager:scheduleIn(3, function() self:syncNow(false) end)
    end
end

function Feeder:onNetworkConnected()
    if self:sync():isJoined() and self:sync():pendingCount() > 0 then
        UIManager:scheduleIn(2, function() self:syncNow(false) end)
    end
end

function Feeder:onAnnotationsModified()
    if not self.book_id or self.applying then return end
    if self.hl_task then UIManager:unschedule(self.hl_task) end
    self.hl_task = function()
        self.hl_task = nil
        self:syncHighlights()
        if self:isOnline() then self:syncNow(false) end
    end
    UIManager:scheduleIn(5, self.hl_task)
end

-- Positions --------------------------------------------------------------------------------

function Feeder:currentCfi()
    local doc = self.ui.document
    if self.ui.rolling then
        if not self.epub then return nil end
        local xp = doc:getXPointer()
        if doc._document and doc._document.getEPubCFIFromXPointer then
            local ok, c = pcall(doc.getEPubCFIFromXPointer, doc, xp)
            if ok and c and c ~= "" then return c end
        end
        return self.epub:fromXPointer(xp, self.strict_fragments)
    elseif self.ui.paging then
        return CFI.pageCfi(self.ui.paging.current_page or self.view.state.page or 1)
    end
end

function Feeder:currentFraction()
    local doc = self.ui.document
    local page = self.view and self.view.state and self.view.state.page or doc:getCurrentPage()
    local n = doc:getPageCount()
    if not page or not n or n <= 0 then return 0, nil, nil end
    return math.max(0, math.min(1, (page - 1) / math.max(1, n - 1))), page, n
end

function Feeder:queuePosition()
    if not self.book_id or self.jumping then return end
    local ok, c = pcall(self.currentCfi, self)
    if not ok or not c then return end
    local f, page, pages = self:currentFraction()
    local last = self.settings.data.positions[self.book_id]
    if last and last.cfi == c then return end
    local v = { cfi = c, f = f, dv = self.settings.data.device_id, dn = self:deviceName() }
    if page and pages then v.p, v.n = page, pages end
    local ts = self:sync():queue("bookpos", self.book_id, v)
    self.settings.data.positions[self.book_id] = { cfi = c, f = f, ts = ts }
    self:save()
end

--- Where a synced position is in this book: { xp } for EPUBs, { page } for PDFs and comics,
--- { percent } otherwise.
function Feeder:locate(v)
    if self.ui.rolling and self.epub then
        local p = CFI.parse(v.cfi)
        for _i, xp in ipairs(p and self.epub:toXPointers(p, self.strict_fragments) or {}) do
            if self.ui.document:isXPointerInDocument(xp) then return { xp = xp } end
        end
    elseif self.ui.paging then
        local p = CFI.parse(v.cfi)
        local ext = extOf(self.ui.document.file)
        if p and (ext == "pdf" or ext == "cbz") and p.spine >= 1 then return { page = p.spine } end
    end
    if type(v.f) == "number" then return { percent = v.f } end
end

function Feeder:maybeJump(interactive)
    local id = self.book_id
    if not id then return end
    local r = self:sync():known("bookpos", id)
    if not r or type(r.v) ~= "table" or not r.v.cfi then return end
    local mine = self.settings.data.positions[id]
    if r.v.dv == self.settings.data.device_id then return end
    if mine and mine.ts >= r.ts then return end
    if mine and mine.cfi == r.v.cfi then return end
    local where = self:locate(r.v)
    if not where then return end
    local doc = self.ui.document
    local targetPage
    if where.xp then targetPage = doc:getPageFromXPointer(where.xp)
    elseif where.page then targetPage = where.page
    else targetPage = math.floor(where.percent * (doc:getPageCount() - 1) + 1.5) end
    local current = self.view.state.page or doc:getCurrentPage()
    local function remember()
        self.settings.data.positions[id] = { cfi = r.v.cfi, f = r.v.f, ts = r.ts }
        self:save()
    end
    if targetPage == current then remember() return end
    local from = r.v.dn and r.v.dn ~= "" and r.v.dn or _("another device")
    local function go()
        self.jumping = true
        if where.xp then
            self.ui:handleEvent(Event:new("GotoXPointer", where.xp, where.xp))
        else
            self.ui:handleEvent(Event:new("GotoPage", targetPage))
        end
        self.jumping = false
        remember()
    end
    local mode = self.settings.data.jump
    if mode == "off" and not interactive then remember() return end
    if mode == "ask" or (mode == "off" and interactive) then
        UIManager:show(ConfirmBox:new{
            text = T(_("Feeder: %1 is at page %2 (you're at %3). Go there?"), from, targetPage, current),
            ok_text = _("Go"),
            cancel_text = _("Stay"),
            ok_callback = go,
            cancel_callback = remember,
        })
    else
        go()
        UIManager:show(Notification:new{ text = T(_("Feeder: moved to page %1, from %2"), targetPage, from) })
    end
end

-- Highlights -------------------------------------------------------------------------------

local function epochOf(datetime)
    local y, mo, d, h, mi, s = tostring(datetime or ""):match("(%d+)-(%d+)-(%d+) (%d+):(%d+):(%d+)")
    if not y then return os.time() * 1000 end
    return os.time({ year = tonumber(y), month = tonumber(mo), day = tonumber(d), hour = tonumber(h), min = tonumber(mi), sec = tonumber(s) }) * 1000
end

local function squash(s)
    return (tostring(s or ""):gsub("[%s\194\160]+", ""))
end

function Feeder:textBetween(x0, x1)
    local t = self.ui.document:getTextFromXPointers(x0, x1)
    if type(t) == "table" then t = t.text end
    return t
end

function Feeder:firstValid(candidates)
    for _i, xp in ipairs(candidates or {}) do
        if self.ui.document:isXPointerInDocument(xp) then return xp end
    end
end

--- Finds a Feeder highlight in the open book: by its CFI, checked against its text; else by
--- searching for the text near where the CFI points.
function Feeder:placeHighlight(v)
    if not (self.ui.rolling and self.epub) or type(v.text) ~= "string" or v.text == "" then return nil end
    local doc = self.ui.document
    local p = CFI.parse(v.cfi)
    local x0, x1
    if p and p.range_end then
        x0 = self:firstValid(self.epub:toXPointers({ spine = p.spine, path = p.path, offset = p.offset }, self.strict_fragments))
        x1 = self:firstValid(self.epub:toXPointers({ spine = p.spine, path = p.range_end.path, offset = p.range_end.offset }, self.strict_fragments))
    end
    local want = squash(v.text)
    if not (x0 and x1 and squash(self:textBetween(x0, x1)) == want) then
        x0, x1 = self:searchText(v.text, x0)
    end
    if not (x0 and x1) then return nil end
    local item = {
        pos0 = x0,
        pos1 = x1,
        page = x0,
        text = v.text,
        datetime = os.date("%Y-%m-%d %H:%M:%S", math.floor((v.createdAt or os.time() * 1000) / 1000)),
        drawer = self.view.highlight.saved_drawer or "lighten",
        color = Highlights.koColor(v.color),
        note = (v.note and v.note ~= "") and v.note or nil,
    }
    if self.ui.toc then
        local ok, ch = pcall(self.ui.toc.getTocTitleByPage, self.ui.toc, x0)
        if ok then item.chapter = ch end
    end
    if doc._document and doc._document.getEPubCFIRangeFromXPointers then
        item.epubcfi = doc:getEPubCFIRangeFromXPointers(x0, x1)
    end
    return item
end

--- Text search for a highlight (its first and last 40 characters on one line), nearest to near.
function Feeder:searchText(text, near)
    local doc = self.ui.document
    if not doc.findAllText then return nil end
    local lines = {}
    for line in text:gmatch("[^\n]+") do
        line = line:gsub("^%s+", ""):gsub("%s+$", ""):gsub("%s+", " ")
        if line ~= "" then lines[#lines + 1] = line end
    end
    if #lines == 0 then return nil end
    local function cut(s, fromEnd)
        local cps = {}
        for ch in s:gmatch("[%z\1-\127\194-\244][\128-\191]*") do cps[#cps + 1] = ch end
        if #cps <= 40 then return s end
        if fromEnd then return table.concat(cps, "", #cps - 39) end
        return table.concat(cps, "", 1, 40)
    end
    local function closest(hits, after)
        local best, bestScore
        for _i, h in ipairs(hits or {}) do
            local ok = not after or doc:compareXPointers(after, h.start) >= 0
            if ok then
                local score = 0
                if near then
                    local pn, ph = doc:getPageFromXPointer(near), doc:getPageFromXPointer(h.start)
                    score = math.abs(pn - ph)
                end
                if not bestScore or score < bestScore then best, bestScore = h, score end
            end
        end
        return best
    end
    local head = cut(lines[1], false)
    local startHit = closest(doc:findAllText(head, false, 0, 200, false))
    if not startHit then return nil end
    local tail = cut(lines[#lines], true)
    if #lines == 1 and head == lines[1] then return startHit.start, startHit["end"] end
    local endHit = closest(doc:findAllText(tail, false, 0, 200, false), startHit.start)
    if not endHit then return nil end
    return startHit.start, endHit["end"]
end

function Feeder:highlightValue(a, base)
    local id = self.book_id
    local b = self.settings.data.books[id] or {}
    local v = {}
    if base then for k, x in pairs(base) do v[k] = x end end -- keep fields Feeder knows (sketch, ink…)
    v.item = BOOK_ITEM_PREFIX .. id
    v.title = v.title or b.title or ""
    v.feed = v.feed or b.author or ""
    v.text = a.text or v.text or ""
    v.start = v.start or 0
    v.prefix = v.prefix or ""
    v.color = Highlights.feederColor(a.color)
    v.note = a.note or ""
    v.createdAt = v.createdAt or epochOf(a.datetime)
    if not v.cfi or not base then
        local doc = self.ui.document
        local c
        if doc._document and doc._document.getEPubCFIRangeFromXPointers then
            local ok, r = pcall(doc.getEPubCFIRangeFromXPointers, doc, a.pos0, a.pos1)
            if ok and r and r ~= "" then c = r end
        end
        c = c or (self.epub and self.epub:rangeFromXPointers(a.pos0, a.pos1, self.strict_fragments))
        if c then v.cfi = c end
    end
    if v.text == "" then return nil end
    return v
end

function Feeder:syncHighlights()
    local id = self.book_id
    if not id or not (self.ui.rolling and self.epub) or not self.ui.annotation then return end
    local sync = self:sync()
    local remote = {}
    local item = BOOK_ITEM_PREFIX .. id
    local map = self.settings.data.hl[id] or {}
    self.settings.data.hl[id] = map
    for fid, r in pairs(sync:knownOf("highlight")) do
        local v = r.v
        if type(v) == "table" and (v.item == item or (v.deleted and map[fid])) then remote[fid] = r end
    end
    local annotations = self.ui.annotation.annotations
    self.applying = true
    local ok, res = pcall(Highlights.reconcile, {
        anns = annotations,
        map = map,
        remote = remote,
        place = function(v) return self:placeHighlight(v) end,
        insert = function(a)
            local index = self.ui.annotation:addItem(a)
            self.ui:handleEvent(Event:new("AnnotationsModified", { a, nb_highlights_added = 1, index_modified = index }))
        end,
        remove = function(a)
            for i, x in ipairs(annotations) do
                if x == a then
                    self.ui.bookmark:removeItemByIndex(i)
                    break
                end
            end
        end,
        changed = function(a)
            self.ui:handleEvent(Event:new("AnnotationsModified", { a }))
        end,
        value = function(a, base) return self:highlightValue(a, base) end,
        queue = function(fid, v) return sync:queue("highlight", fid, v) end,
        newId = crypto.uuid,
        fresh = self.hl_fresh,
    })
    self.applying = false
    if not ok then
        logger.warn("Feeder: highlight sync failed", res)
        return
    end
    self.hl_fresh = false
    self:save()
    if res.added + res.removed + res.updated > 0 then
        UIManager:setDirty(self.view.dialog, "ui")
        UIManager:show(Notification:new{ text = T(_("Feeder: %1 highlights from your other devices"), res.added + res.updated + res.removed) })
    end
end

return Feeder
