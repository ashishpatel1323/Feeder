-- Unit tests for feeder_highlights.reconcile (pure logic, no KOReader). Run: sh test/run_lua.sh test/test_highlights.lua
local H = require("feeder_highlights")
local fails = 0
local function eq(a, b, what)
    if a ~= b then
        fails = fails + 1
        print("FAIL " .. what .. ": " .. tostring(a) .. " ~= " .. tostring(b))
    end
end

local function world(anns)
    local w = { anns = anns, queued = {}, n = 0 }
    local ts = 100
    w.opts = function(remote, map, fresh)
        return {
            anns = w.anns, map = map, remote = remote, fresh = fresh,
            place = function(v) return { drawer = "lighten", pos0 = "p:" .. v.text, datetime = "d:" .. v.text, text = v.text, color = H.koColor(v.color), note = v.note ~= "" and v.note or nil } end,
            insert = function(a) table.insert(w.anns, a) end,
            remove = function(a) for i, x in ipairs(w.anns) do if x == a then table.remove(w.anns, i) break end end end,
            changed = function() end,
            value = function(a, base) local v = {} for k, x in pairs(base or {}) do v[k] = x end v.text, v.color, v.note = a.text, H.feederColor(a.color), a.note or "" return v end,
            queue = function(fid, v) ts = ts + 1 w.queued[fid] = v return ts end,
            newId = function() w.n = w.n + 1 return "new" .. w.n end,
        }
    end
    return w
end

-- Feeder highlight arrives, shows up with note and color
local w = world({})
local map = {}
local remote = { f1 = { ts = 10, v = { text = "hello", color = "pink", note = "n1", sketch = "s" } } }
local r = H.reconcile(w.opts(remote, map, true))
eq(r.added, 1, "added")
eq(w.anns[1].color, "red", "pink shows as red")
eq(w.anns[1].note, "n1", "note")
eq(next(w.queued), nil, "nothing sent back")

-- Edited here: sent with Feeder-only fields kept
w.anns[1].color = "cyan"
r = H.reconcile(w.opts(remote, map, false))
eq(w.queued.f1.color, "blue", "cyan → blue")
eq(w.queued.f1.sketch, "s", "sketch kept")

-- New highlight here
table.insert(w.anns, { drawer = "lighten", pos0 = "x", datetime = "t", text = "mine", color = "yellow" })
r = H.reconcile(w.opts(remote, map, false))
eq(w.queued.new1 and w.queued.new1.text, "mine", "new highlight sent")

-- Lost on this device (sidecar gone) on the first run after opening: placed again, not deleted
w.anns = {}
w.queued = {}
r = H.reconcile(w.opts(remote, map, true))
eq(#w.anns, 2, "both placed again")
eq(w.queued.f1, nil, "no delete sent for f1")
eq(w.queued.new1, nil, "no delete sent for new1")
eq(map.f1 and map.f1.key, "d:hello|p:hello", "map follows the new annotation")

-- Removed while the book is open: deleted in Feeder
for i, a in ipairs(w.anns) do if a.text == "mine" then table.remove(w.anns, i) break end end
r = H.reconcile(w.opts(remote, map, false))
eq(w.queued.new1 and w.queued.new1.deleted, true, "delete sent")
eq(map.new1, nil, "forgotten")

-- Deleted in Feeder: removed here unless changed here since
remote.f1 = { ts = 999, v = { deleted = true } }
r = H.reconcile(w.opts(remote, map, false))
eq(r.removed, 1, "removed")
eq(#w.anns, 0, "gone")
eq(map.f1, nil, "map forgets deleted")

print(fails == 0 and "highlights: all passed" or ("highlights: " .. fails .. " failed"))
os.exit(fails == 0 and 0 or 1)
