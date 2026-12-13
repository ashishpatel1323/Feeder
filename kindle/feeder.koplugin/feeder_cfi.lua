--[[--
EPUB CFI ↔ KOReader xpointer, for EPUB books.

Feeder (web and Android) reads ebooks with foliate-js, which saves places as EPUB CFIs, e.g.
  epubcfi(/6/14[ch7]!/4/2/10/1:120)
KOReader (crengine) uses xpointers, e.g.
  /body/DocFragment[7]/body/div/p[5]/text().120

Both count from the book's own XHTML, in different ways: CFI steps count every child element
(even numbers) and text chunks (odd numbers), offsets in raw DOM characters; xpointers count
same-named siblings, and crengine collapses runs of white space in text. This module reads the
book's spine and chapter XHTML (through a readFile function, KOReader's getDocumentFileContent)
and walks the elements to turn one into the other.

KOReader builds from October 2026 on have doc:getEPubCFIFromXPointer(); main.lua prefers that
for xpointer → CFI when it exists.
]]

local M = {}

-- CFI strings ----------------------------------------------------------------------------

--- "/6/14[id]!/4/2/1:120" → { 6, 14 }, { 4, 2, 1 }, 120
local function parseSteps(s)
    s = s:gsub("%b[]", "") -- assertions
    local steps, offset = {}, nil
    for step in s:gmatch("/([^/]+)") do
        local n, rest = step:match("^(%d+)(.*)$")
        if not n then return nil end
        steps[#steps + 1] = tonumber(n)
        local off = rest:match("^:(%d+)")
        if off then offset = tonumber(off) end
    end
    return steps, offset
end

--- Parses a point or range CFI. Returns { spine = n (1-based itemref), path = {…}, offset = n|nil,
--- range_end = { path, offset } | nil }, or nil.
function M.parse(cfi)
    if type(cfi) ~= "string" then return nil end
    local inner = cfi:match("^epubcfi%((.*)%)$")
    if not inner then return nil end
    inner = inner:gsub("%b[]", function(a) return a:gsub(",", "\1") end) -- commas inside assertions
    local parent, s, e = inner:match("^([^,]*),([^,]*),([^,]*)$")
    local function point(str)
        str = str:gsub("\1", ",")
        local before, after = str:match("^(.-)!(.*)$")
        if not before then return nil end
        local pkg = parseSteps(before)
        local path, offset = parseSteps(after)
        if not pkg or #pkg < 1 or not path then return nil end
        return { spine = math.floor(pkg[#pkg] / 2), path = path, offset = offset }
    end
    if parent then
        local a = point(parent .. s)
        local b = point(parent .. e)
        if not a or not b then return nil end
        a.range_end = { path = b.path, offset = b.offset }
        return a
    end
    return point(inner)
end

--- <0, 0, >0 like a comparator, for two parsed (start) points.
function M.compare(a, b)
    if a.spine ~= b.spine then return a.spine - b.spine end
    local n = math.max(#a.path, #b.path)
    for i = 1, n do
        local x, y = a.path[i], b.path[i]
        if x == nil then return -1 end
        if y == nil then return 1 end
        if x ~= y then return x - y end
    end
    return (a.offset or 0) - (b.offset or 0)
end

-- A small XML reader ---------------------------------------------------------------------

local ENTITIES = {
    amp = "&", lt = "<", gt = ">", quot = '"', apos = "'", nbsp = "\194\160", shy = "\194\173",
    mdash = "\226\128\148", ndash = "\226\128\147", hellip = "\226\128\166", lsquo = "\226\128\152",
    rsquo = "\226\128\153", ldquo = "\226\128\156", rdquo = "\226\128\157", copy = "\194\169",
    reg = "\194\174", trade = "\226\132\162", middot = "\194\183", bull = "\226\128\162",
    laquo = "\194\171", raquo = "\194\187", times = "\195\151", eacute = "\195\169", egrave = "\195\168",
    aacute = "\195\161", agrave = "\195\160", ouml = "\195\182", uuml = "\195\188", auml = "\195\164",
    szlig = "\195\159", ccedil = "\195\167", thinsp = "\226\128\137", ensp = "\226\128\130",
    emsp = "\226\128\131", zwnj = "\226\128\140", zwj = "\226\128\141",
}

local function utf8char(cp)
    if cp < 0x80 then return string.char(cp) end
    if cp < 0x800 then return string.char(0xC0 + math.floor(cp / 64), 0x80 + cp % 64) end
    if cp < 0x10000 then
        return string.char(0xE0 + math.floor(cp / 4096), 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
    end
    return string.char(0xF0 + math.floor(cp / 262144), 0x80 + math.floor(cp / 4096) % 64, 0x80 + math.floor(cp / 64) % 64, 0x80 + cp % 64)
end

local function decode(s)
    return (s:gsub("&(#?[xX]?%w+);", function(e)
        if e:sub(1, 2):lower() == "#x" then return utf8char(tonumber(e:sub(3), 16) or 63) end
        if e:sub(1, 1) == "#" then return utf8char(tonumber(e:sub(2)) or 63) end
        return ENTITIES[e] or ("&" .. e .. ";")
    end))
end

local function localName(name)
    return (name:match(":([^:]+)$") or name):lower()
end

--- Parses XML into { name, attrs, children = { element | { text = "…" } } }.
--- Comments and processing instructions are dropped. Text on both sides of a comment stays two
--- text nodes, as in crengine; CFI code counts them as one chunk (see chunkOf).
function M.parseXml(s)
    local root = { name = "#root", children = {} }
    local stack = { root }
    local i, n = 1, #s
    local split = false
    local function addText(t)
        if t == "" then return end
        local cur = stack[#stack]
        local last = cur.children[#cur.children]
        if last and last.text and not split then last.text = last.text .. t
        else cur.children[#cur.children + 1] = { text = t, parent = cur } end
        split = false
    end
    while i <= n do
        local lt = s:find("<", i, true)
        if not lt then
            addText(decode(s:sub(i)))
            break
        end
        if lt > i then addText(decode(s:sub(i, lt - 1))) end
        if s:sub(lt, lt + 3) == "<!--" then
            local e = s:find("-->", lt + 4, true)
            i = e and e + 3 or n + 1
            split = true
        elseif s:sub(lt, lt + 8) == "<![CDATA[" then
            local e = s:find("]]>", lt + 9, true)
            addText(s:sub(lt + 9, (e or n + 1) - 1))
            i = e and e + 3 or n + 1
        elseif s:sub(lt + 1, lt + 1) == "?" or s:sub(lt + 1, lt + 1) == "!" then
            -- <?xml …?>, <!DOCTYPE …> (may hold [ … ] with '>' inside)
            local e
            if s:sub(lt, lt + 8) == "<!DOCTYPE" then
                local br = s:find("[", lt, true)
                local gt = s:find(">", lt, true)
                if br and gt and br < gt then
                    local close = s:find("]", br, true)
                    e = s:find(">", close or br, true)
                else
                    e = gt
                end
            else
                e = s:find(">", lt, true)
            end
            i = e and e + 1 or n + 1
        elseif s:sub(lt + 1, lt + 1) == "/" then
            local e = s:find(">", lt, true) or n
            local name = localName(s:sub(lt + 2, e - 1):match("^%s*([^%s>]+)") or "")
            -- Close up to the matching element (tolerates stray closing tags)
            for j = #stack, 2, -1 do
                if stack[j].name == name then
                    for _ = #stack, j, -1 do table.remove(stack) end
                    break
                end
            end
            i = e + 1
        else
            -- Start tag; attribute values may contain '>'
            local j = lt + 1
            local e
            while true do
                local q = s:find("[\"'>]", j)
                if not q then e = n break end
                local c = s:sub(q, q)
                if c == ">" then e = q break end
                local close = s:find(c, q + 1, true)
                j = (close or n) + 1
            end
            local tag = s:sub(lt + 1, e - 1)
            local selfClosing = tag:sub(-1) == "/"
            if selfClosing then tag = tag:sub(1, -2) end
            local name = tag:match("^%s*([^%s/>]+)") or ""
            local attrs = {}
            for k, _, v in tag:gmatch("([%w_:%-%.]+)%s*=%s*([\"'])(.-)%2") do
                attrs[localName(k)] = decode(v)
            end
            local el = { name = localName(name), attrs = attrs, children = {}, parent = stack[#stack] }
            local cur = stack[#stack]
            cur.children[#cur.children + 1] = el
            if not selfClosing then stack[#stack + 1] = el end
            i = e + 1
        end
    end
    return root
end

local function childElements(node)
    local out = {}
    for _, c in ipairs(node.children) do
        if c.name then out[#out + 1] = c end
    end
    return out
end

local function findChild(node, name)
    for _, c in ipairs(node.children) do
        if c.name == name then return c end
    end
end

-- Text measures --------------------------------------------------------------------------

local function codepoints(s)
    local out = {}
    for ch in s:gmatch("[%z\1-\127\194-\244][\128-\191]*") do out[#out + 1] = ch end
    return out
end

local function utf16len(ch)
    return (#ch == 4) and 2 or 1
end

local WS = { [" "] = true, ["\t"] = true, ["\n"] = true, ["\r"] = true }

local function isWhitespace(s)
    return not s:find("[^ \t\r\n]")
end

--- Raw DOM offset (UTF-16 units) → crengine offset (white-space runs collapsed to one space).
local function rawToCre(text, raw)
    local cps = codepoints(text)
    local u16, cre, prevSpace = 0, 0, false
    for _, ch in ipairs(cps) do
        if u16 >= raw then break end
        u16 = u16 + utf16len(ch)
        if WS[ch] then
            if not prevSpace then cre = cre + 1 end
            prevSpace = true
        else
            cre = cre + 1
            prevSpace = false
        end
    end
    return cre
end

--- crengine offset → raw DOM offset (UTF-16 units).
local function creToRaw(text, creOff)
    local cps = codepoints(text)
    local u16, cre, prevSpace = 0, 0, false
    for _, ch in ipairs(cps) do
        if cre >= creOff and not (WS[ch] and prevSpace) then break end
        if WS[ch] then
            if not prevSpace then cre = cre + 1 end
            prevSpace = true
        else
            cre = cre + 1
            prevSpace = false
        end
        u16 = u16 + utf16len(ch)
    end
    return u16
end

M._rawToCre, M._creToRaw = rawToCre, creToRaw

--- The text nodes crengine keeps under an element: a white-space-only text that comes first
--- in a block is dropped; in an element without any other text (a block holding blocks) the
--- white space between children is dropped too.
local function creTextNodes(el, keepAll)
    local hasText = false
    for _, c in ipairs(el.children) do
        if c.text and not isWhitespace(c.text) then hasText = true break end
    end
    local out = {}
    for idx, c in ipairs(el.children) do
        if c.text then
            local ws = isWhitespace(c.text)
            if keepAll or not ws or (hasText and idx > 1) then out[#out + 1] = c end
        end
    end
    return out
end

local function u16len(s)
    local n = 0
    for _, ch in ipairs(codepoints(s)) do n = n + utf16len(ch) end
    return n
end

--- The text nodes of CFI chunk `step` (odd) under el: the ones after element (step - 1) / 2.
local function chunkNodes(el, step)
    local before = (step - 1) / 2
    local seen, out = 0, {}
    for _, c in ipairs(el.children) do
        if c.name then
            seen = seen + 1
            if seen > before then break end
        elseif seen == before then
            out[#out + 1] = c
        end
    end
    return out
end

-- The book -------------------------------------------------------------------------------

local Book = {}
Book.__index = Book

local function dirname(p)
    return p:match("^(.*/)") or ""
end

local function unescapeUrl(s)
    return (s:gsub("%%(%x%x)", function(h) return string.char(tonumber(h, 16)) end))
end

local function normalizePath(p)
    local parts = {}
    for seg in p:gmatch("[^/]+") do
        if seg == ".." then table.remove(parts)
        elseif seg ~= "." then parts[#parts + 1] = seg end
    end
    return table.concat(parts, "/")
end

--- readFile(path inside the EPUB) → string or nil
function M.openBook(readFile)
    local container = readFile("META-INF/container.xml")
    if not container then return nil, "no container.xml" end
    local opfPath = container:match("full%-path%s*=%s*[\"']([^\"']+)[\"']")
    if not opfPath then return nil, "no rootfile" end
    local opf = readFile(opfPath)
    if not opf then return nil, "no OPF" end
    local doc = M.parseXml(opf)
    local manifest, spine = {}, {}
    local function walk(node)
        for _, c in ipairs(node.children) do
            if c.name == "item" and c.attrs.id then
                manifest[c.attrs.id] = { href = c.attrs.href, type = c.attrs["media-type"] }
            elseif c.name == "itemref" and c.attrs.idref then
                spine[#spine + 1] = { idref = c.attrs.idref, linear = c.attrs.linear }
            end
            if c.children then walk(c) end
        end
    end
    walk(doc)
    -- Where the spine sits in the package document, for the "/6/14" part of CFIs
    local spineStep = 6
    local pkg = findChild(doc, "package")
    if pkg then
        for i, e in ipairs(childElements(pkg)) do
            if e.name == "spine" then spineStep = i * 2 end
        end
    end
    local base = dirname(opfPath)
    local items = {}
    for _, ref in ipairs(spine) do
        local m = manifest[ref.idref]
        if m and m.href then
            items[#items + 1] = {
                path = normalizePath(base .. unescapeUrl(m.href:gsub("#.*$", ""))),
                xhtml = m.type == "application/xhtml+xml",
            }
        else
            items[#items + 1] = { missing = true }
        end
    end
    return setmetatable({ readFile = readFile, items = items, cache = {}, spineStep = spineStep }, Book)
end

--- crengine's DocFragment number for spine item i. Books first opened with an older KOReader
--- (DOM version < 20240114) only made fragments for XHTML items.
function Book:fragmentOf(spineIndex, strict)
    if not strict then return spineIndex end
    local n = 0
    for i = 1, math.min(spineIndex, #self.items) do
        if self.items[i].xhtml then n = n + 1 end
    end
    return n
end

function Book:spineOf(fragment, strict)
    if not strict then return fragment end
    local n = 0
    for i, it in ipairs(self.items) do
        if it.xhtml then
            n = n + 1
            if n == fragment then return i end
        end
    end
end

function Book:chapter(spineIndex)
    if self.cache[spineIndex] ~= nil then return self.cache[spineIndex] or nil end
    local it = self.items[spineIndex]
    local text = it and not it.missing and self.readFile(it.path)
    local root = text and M.parseXml(text)
    local html = root and findChild(root, "html")
    local body = html and findChild(html, "body")
    self.cache[spineIndex] = body and { html = html, body = body } or false
    return body and self.cache[spineIndex] or nil
end

-- CFI → xpointer -------------------------------------------------------------------------

--- Returns candidate xpointers, most precise first (the caller keeps the first one KOReader
--- accepts), or nil when the CFI can't be followed.
function Book:toXPointers(cfi, strict)
    local p = type(cfi) == "table" and cfi or M.parse(cfi)
    if not p then return nil end
    local ch = self:chapter(p.spine)
    if not ch then return nil end
    local frag = "/body/DocFragment[" .. self:fragmentOf(p.spine, strict) .. "]"
    -- The first step is <body> among <html>'s children
    local htmlEls = childElements(ch.html)
    local first = p.path[1]
    if not first or first % 2 == 1 or htmlEls[first / 2] ~= ch.body then
        return { frag .. "/body", frag }
    end
    local node, xp = ch.body, frag .. "/body"
    local candidates = { xp, frag }
    local textChunk, offset
    for i = 2, #p.path do
        local step = p.path[i]
        if step % 2 == 0 then
            local el = childElements(node)[step / 2]
            if not el then break end
            local same = 0
            for _, c in ipairs(node.children) do
                if c.name == el.name then same = same + 1 end
                if c == el then break end
            end
            node = el
            xp = xp .. "/" .. el.name .. "[" .. same .. "]"
            table.insert(candidates, 1, xp)
        else
            -- A text chunk; foliate counts its offset over all the chunk's text nodes
            local remaining = p.offset or 0
            for _, t in ipairs(chunkNodes(node, step)) do
                local len = u16len(t.text)
                textChunk = t
                if len >= remaining then break end
                remaining = remaining - len
            end
            offset = remaining
            break
        end
    end
    if textChunk then
        local creOff = rawToCre(textChunk.text, offset)
        local texts = {}
        for _, keepAll in ipairs({ false, true }) do
            for idx, t in ipairs(creTextNodes(node, keepAll)) do
                if t == textChunk then
                    local x = xp .. "/text()[" .. idx .. "]." .. creOff
                    if texts[#texts] ~= x then texts[#texts + 1] = x end
                end
            end
        end
        for n = #texts, 1, -1 do table.insert(candidates, 1, texts[n]) end
    end
    return candidates
end

-- xpointer → CFI -------------------------------------------------------------------------

--- "/body/DocFragment[7]/body/div/p[5]/text()[2].120" → CFI, or nil.
function Book:fromXPointer(xp, strict)
    if type(xp) ~= "string" then return nil end
    local frag = tonumber(xp:match("^/body/DocFragment%[(%d+)%]"))
    if not frag then return nil end
    local spine = self:spineOf(frag, strict)
    local ch = spine and self:chapter(spine)
    if not ch then return nil end
    local rest = xp:gsub("^/body/DocFragment%[%d+%]", "")
    local offset = tonumber(rest:match("%.(%d+)$"))
    rest = rest:gsub("%.%d+$", "")
    local steps = {}
    for s in rest:gmatch("/([^/]+)") do steps[#steps + 1] = s end
    if steps[1] ~= "body" then return nil end
    local htmlEls = childElements(ch.html)
    local bodyIdx
    for i, e in ipairs(htmlEls) do if e == ch.body then bodyIdx = i end end
    local path = { bodyIdx * 2 }
    local node = ch.body
    local textOffset
    for i = 2, #steps do
        local name, idx = steps[i]:match("^([^%[]+)%[(%d+)%]$")
        name = name or steps[i]
        idx = tonumber(idx) or 1
        if name == "text()" then
            local t = creTextNodes(node)[idx] or creTextNodes(node, true)[idx]
            if not t then break end
            -- Its chunk number (after how many elements), and the text before it in the chunk
            local els, before = 0, 0
            for _, c in ipairs(node.children) do
                if c == t then break end
                if c.name then els, before = els + 1, 0 else before = before + u16len(c.text) end
            end
            path[#path + 1] = els * 2 + 1
            textOffset = before + creToRaw(t.text, offset or 0)
            break
        end
        local seen, found = 0, nil
        local elIndex = 0
        for _, c in ipairs(node.children) do
            if c.name then
                elIndex = elIndex + 1
                if c.name == name:lower() then
                    seen = seen + 1
                    if seen == idx then found = c break end
                end
            end
        end
        if not found then break end
        path[#path + 1] = elIndex * 2
        node = found
    end
    local s = "epubcfi(/" .. self.spineStep .. "/" .. (spine * 2) .. "!/" .. table.concat(path, "/")
    if textOffset then s = s .. ":" .. textOffset end
    return s .. ")"
end

--- A range CFI from two xpointers (for highlights).
function Book:rangeFromXPointers(xp0, xp1, strict)
    local a, b = self:fromXPointer(xp0, strict), self:fromXPointer(xp1, strict)
    if not a or not b then return nil end
    a, b = a:match("^epubcfi%((.*)%)$"), b:match("^epubcfi%((.*)%)$")
    -- Common parent: shared leading steps (never splitting the "!" step)
    local pa, pb = {}, {}
    for st in a:gmatch("/[^/]+") do pa[#pa + 1] = st end
    for st in b:gmatch("/[^/]+") do pb[#pb + 1] = st end
    local n = 0
    while n < math.min(#pa, #pb) - 1 and pa[n + 1] == pb[n + 1] do n = n + 1 end
    -- keep the indirection inside the parent
    local parent = table.concat(pa, "", 1, n)
    if not parent:find("!") then return "epubcfi(" .. a .. "," .. ")" end
    return "epubcfi(" .. parent .. "," .. table.concat(pa, "", n + 1) .. "," .. table.concat(pb, "", n + 1) .. ")"
end

--- Fake CFI for PDF/CBZ pages, as foliate-js makes for books without a package document.
function M.pageCfi(page)
    return "epubcfi(/6/" .. (page * 2) .. "!/4)"
end

M.Book = Book
return M
