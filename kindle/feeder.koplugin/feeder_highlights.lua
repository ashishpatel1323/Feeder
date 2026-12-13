--[[--
Keeps one book's KOReader highlights and Feeder's highlights (sync kind "highlight") in step.

KOReader annotations have no id, so the plugin remembers, per book, which Feeder highlight id
belongs to which annotation (by its creation time and start xpointer) and the color and note it
last agreed on. A sync then:
  1. applies what changed in Feeder since (new highlights placed in the book, recolors, notes,
     deletions), unless the same highlight also changed here later;
  2. sends what changed here (new highlights, recolors, notes, deletions).

reconcile(opts) does both; KOReader specifics come in as functions, so this file has no
KOReader dependencies and is tested on its own.
]]

local M = {}

M.FEEDER_COLORS = { yellow = true, green = true, blue = true, pink = true }

local TO_KO = { yellow = "yellow", green = "green", blue = "blue", pink = "red" }
local TO_FEEDER = {
    yellow = "yellow", green = "green", olive = "green", blue = "blue", cyan = "blue",
    red = "pink", orange = "pink", purple = "pink", gray = "yellow",
}

function M.koColor(feederColor)
    return TO_KO[feederColor] or "yellow"
end

function M.feederColor(koColor)
    return TO_FEEDER[koColor or "yellow"] or "yellow"
end

function M.keyOf(a)
    return tostring(a.datetime) .. "|" .. tostring(a.pos0)
end

local function note(s)
    if s == nil then return "" end
    return s
end

--[[ opts:
  anns     list of the book's KOReader annotations (only highlights, i.e. with a drawer, count)
  map      per-book table, kept by the caller: fid → { key, color, note, ts, base }
  remote   fid → { v, ts }: Feeder highlights of this book (and deletions) as last synced
  place(v)          → a new annotation table for Feeder value v (not inserted yet), or nil
  insert(a), remove(a), changed(a)   apply to the open book
  value(a, base)    → Feeder value for annotation a (base = the Feeder value it came from)
  queue(fid, value) → ts the change was queued with
  newId()           → a new highlight id
  fresh             true on the first run after the book was opened: a Feeder highlight missing
                    from the book then was lost here (sidecar reset, crash before KOReader saved),
                    not deleted by the reader, so it is placed again instead of deleted in Feeder.
                    Only highlights that go missing while the book is open count as deletions.
Returns counts { added, removed, updated, sent }.
]]
function M.reconcile(opts)
    local map, out = opts.map, { added = 0, removed = 0, updated = 0, sent = 0 }
    local byKey = {}
    for _, a in ipairs(opts.anns) do
        if a.drawer and a.pos0 then byKey[M.keyOf(a)] = a end
    end

    -- 1. Feeder's changes
    for fid, r in pairs(opts.remote) do
        local e = map[fid]
        local v = r.v or {}
        if v.deleted then
            if e and r.ts > (e.ts or 0) then
                local a = byKey[e.key]
                if a then
                    local unchangedHere = a.color == e.color and note(a.note) == note(e.note)
                    if unchangedHere then
                        opts.remove(a)
                        byKey[e.key] = nil
                        out.removed = out.removed + 1
                    end
                end
                map[fid] = nil
            end
        elseif not e then
            local a = opts.place(v)
            if a then
                opts.insert(a)
                local key = M.keyOf(a)
                byKey[key] = a
                map[fid] = { key = key, color = a.color, note = note(a.note), ts = r.ts, base = v }
                out.added = out.added + 1
            else
                -- Couldn't find it in this copy of the book; don't try on every sync
                map[fid] = { unplaced = true, ts = r.ts, base = v }
            end
        elseif r.ts > (e.ts or 0) then
            e.ts, e.base = r.ts, v
            local a = not e.unplaced and byKey[e.key]
            if a then
                local localChanged = a.color ~= e.color or note(a.note) ~= note(e.note)
                if not localChanged then
                    if M.feederColor(a.color) ~= v.color then a.color = M.koColor(v.color) end
                    local n = v.note or ""
                    a.note = n ~= "" and n or nil
                    e.color, e.note = a.color, note(a.note)
                    opts.changed(a)
                    out.updated = out.updated + 1
                end
            elseif e.unplaced then
                local placed = opts.place(v)
                if placed then
                    opts.insert(placed)
                    local key = M.keyOf(placed)
                    byKey[key] = placed
                    map[fid] = { key = key, color = placed.color, note = note(placed.note), ts = r.ts, base = v }
                    out.added = out.added + 1
                end
            end
        end
    end

    -- 2. Changes made here
    local mapped = {}
    for fid, e in pairs(map) do
        if not e.unplaced then
            mapped[e.key] = fid
            local a = byKey[e.key]
            if not a and opts.fresh then
                local placed = e.base and not e.base.deleted and opts.place(e.base)
                if placed then
                    opts.insert(placed)
                    local key = M.keyOf(placed)
                    byKey[key] = placed
                    mapped[e.key] = nil
                    mapped[key] = fid
                    e.key, e.color, e.note = key, placed.color, note(placed.note)
                    out.added = out.added + 1
                else
                    e.unplaced = true
                end
            elseif not a then
                e.ts = opts.queue(fid, { deleted = true })
                map[fid] = nil
                out.sent = out.sent + 1
            elseif a.color ~= e.color or note(a.note) ~= note(e.note) then
                local v = opts.value(a, e.base)
                e.ts = opts.queue(fid, v)
                e.color, e.note, e.base = a.color, note(a.note), v
                out.sent = out.sent + 1
            end
        end
    end
    for key, a in pairs(byKey) do
        if not mapped[key] then
            local fid = opts.newId()
            local v = opts.value(a, nil)
            if v then
                local ts = opts.queue(fid, v)
                map[fid] = { key = key, color = a.color, note = note(a.note), ts = ts, base = v }
                out.sent = out.sent + 1
            end
        end
    end
    return out
end

return M
