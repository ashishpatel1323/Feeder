-- CFIs made by foliate-js → xpointer → CFI again must give the same CFI.
local cfi = require("feeder_cfi")
local json = require("feeder_json")
local epub = arg[1] or "test/fixtures/test.epub"
local list = json.decode(io.open(arg[2] or "test/fixtures/cfis.json"):read("*a"))
local function readFile(p)
    local h = io.popen("unzip -p '" .. epub .. "' '" .. p:gsub("'", "'\\''") .. "' 2>/dev/null")
    local s = h:read("*a"); h:close()
    return #s > 0 and s or nil
end
local book = assert(cfi.openBook(readFile))
local ok, bad = 0, 0
local function strip(s) return (s:gsub("%b[]", "")) end
for _, c in ipairs(list) do
    if c.kind == "point" then
        local xps = book:toXPointers(c.cfi)
        local back = xps and book:fromXPointer(xps[1])
        if back and strip(back) == strip(c.cfi) then ok = ok + 1
        else
            bad = bad + 1
            if bad <= 15 then print("MISMATCH", c.cfi, xps and xps[1], back) end
        end
    else
        local p = cfi.parse(c.cfi)
        assert(p and p.range_end, "range parse " .. c.cfi)
    end
end
-- Ranges rebuilt from two xpointers
local rok, rbad = 0, 0
for _, c in ipairs(list) do
    if c.kind == "range" then
        local p = cfi.parse(c.cfi)
        local s = { spine = p.spine, path = p.path, offset = p.offset }
        local e = { spine = p.spine, path = p.range_end.path, offset = p.range_end.offset }
        local x0, x1 = book:toXPointers(s)[1], book:toXPointers(e)[1]
        local r = book:rangeFromXPointers(x0, x1)
        if r and strip(r) == strip(c.cfi) then rok = rok + 1 else rbad = rbad + 1; if rbad < 6 then print("RANGE", c.cfi, r) end end
    end
end
print(string.format("points: %d same, %d different; ranges: %d same, %d different", ok, bad, rok, rbad))
os.exit(bad + rbad == 0 and 0 or 1)
