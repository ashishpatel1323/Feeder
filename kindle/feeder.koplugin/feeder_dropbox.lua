--[[--
Dropbox for the plugin: Feeder's app folder (Apps/Feeder), reached with the sign-in every Feeder
device already shares through sync (kind "dropbox": { appKey, refreshToken, name, email }).
Refresh tokens from Feeder's PKCE sign-in need only the app key, no secret.
]]

local json = require("feeder_json")
local http = require("feeder_http")

local M = {}

M.EBOOKS_FOLDER = "/Ebooks"
-- Overridable for tests (kindle/test/e2e.mjs runs a stand-in Dropbox)
M.API = os.getenv("FEEDER_TEST_DROPBOX") or "https://api.dropboxapi.com"
M.CONTENT = os.getenv("FEEDER_TEST_DROPBOX") or "https://content.dropboxapi.com"

--- link = { appKey, refreshToken }; cache = table kept between calls { accessToken, expiresAt }
local function accessToken(link, cache)
    if cache.accessToken and cache.refreshToken == link.refreshToken and (cache.expiresAt or 0) > os.time() + 60 then
        return cache.accessToken
    end
    local body = "grant_type=refresh_token&refresh_token=" .. link.refreshToken:gsub("[^%w%-_.~]", function(c)
        return string.format("%%%02X", c:byte())
    end) .. "&client_id=" .. link.appKey
    local status, text, err = http.request({
        url = M.API .. "/oauth2/token",
        method = "POST",
        headers = { ["Content-Type"] = "application/x-www-form-urlencoded" },
        body = body,
    })
    if not status then return nil, "Could not reach Dropbox (" .. tostring(err) .. ")" end
    local ok, t = pcall(json.decode, text)
    if status ~= 200 or not ok or not t.access_token then
        return nil, "Dropbox sign-in didn't work (" .. tostring(ok and (t.error_description or t.error) or status) .. "). Sign in to Dropbox again in Feeder."
    end
    cache.accessToken = t.access_token
    cache.refreshToken = link.refreshToken
    cache.expiresAt = os.time() + (tonumber(t.expires_in) or 14400)
    return cache.accessToken
end

local function api(link, cache, endpoint, args)
    local token, err = accessToken(link, cache)
    if not token then return nil, err end
    local status, text, herr = http.request({
        url = M.API .. "/2/" .. endpoint,
        method = "POST",
        headers = { ["Authorization"] = "Bearer " .. token, ["Content-Type"] = "application/json" },
        body = json.encode(args),
    })
    if not status then return nil, "Could not reach Dropbox (" .. tostring(herr) .. ")" end
    local ok, res = pcall(json.decode, text)
    if status ~= 200 then
        if status == 409 and text:find("not_found") then return { entries = {}, has_more = false } end
        return nil, string.format("Dropbox said %d: %s", status, (ok and type(res) == "table" and res.error_summary) or text:sub(1, 200))
    end
    if not ok then return nil, "Dropbox sent something unreadable" end
    return res
end

--- Files in one folder of the app folder: { name, path, size, hash, modified }
function M.listFolder(link, cache, path)
    local files = {}
    local res, err = api(link, cache, "files/list_folder", { path = path, limit = 2000 })
    while res do
        for _, e in ipairs(res.entries or {}) do
            if e[".tag"] == "file" then
                files[#files + 1] = { name = e.name, path = e.path_display, size = e.size, hash = e.content_hash, modified = e.server_modified }
            end
        end
        if not res.has_more then return files end
        res, err = api(link, cache, "files/list_folder/continue", { cursor = res.cursor })
    end
    return nil, err
end

--- Downloads one file to `dest` (written to dest .. ".part" first).
function M.download(link, cache, path, dest)
    local token, err = accessToken(link, cache)
    if not token then return nil, err end
    local part = dest .. ".part"
    local status, _, herr = http.request({
        url = M.CONTENT .. "/2/files/download",
        method = "POST",
        headers = {
            ["Authorization"] = "Bearer " .. token,
            ["Dropbox-API-Arg"] = json.encode({ path = path }, true),
            ["Content-Type"] = "application/octet-stream",
        },
        body = "",
        file = part,
    })
    if status ~= 200 then
        os.remove(part)
        return nil, status and ("Dropbox said " .. status) or ("Could not reach Dropbox (" .. tostring(herr) .. ")")
    end
    os.remove(dest)
    local ok, rerr = os.rename(part, dest)
    if not ok then return nil, rerr end
    return true
end

return M
