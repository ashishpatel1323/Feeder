--[[--
HTTP for the plugin. In KOReader it uses luasocket + luasec, like KOReader's own sync plugin;
outside KOReader (the tests on a computer) it falls back to curl.

request{ url, method, headers, body, file } → status (number or nil), body (string), err
With `file` the response body is written to that path instead of returned.
]]

local M = {}

local function viaSocket(opts)
    local ok_http, http = pcall(require, "socket.http")
    if not ok_http then return nil end
    local ltn12 = require("ltn12")
    local socket = require("socket")
    local ok_su, socketutil = pcall(require, "socketutil")
    local chunks = {}
    local sink, fh
    if opts.file then
        fh = io.open(opts.file, "wb")
        if not fh then return nil, "", "cannot write " .. opts.file end
        sink = ltn12.sink.file(fh)
    else
        sink = ltn12.sink.table(chunks)
    end
    local headers = {}
    for k, v in pairs(opts.headers or {}) do headers[k:lower()] = v end
    if opts.body then headers["content-length"] = tostring(#opts.body) end
    if ok_su then
        if opts.file then
            socketutil:set_timeout(socketutil.FILE_BLOCK_TIMEOUT, socketutil.FILE_TOTAL_TIMEOUT)
        else
            socketutil:set_timeout(socketutil.LARGE_BLOCK_TIMEOUT, socketutil.LARGE_TOTAL_TIMEOUT)
        end
    end
    local code, _, status = socket.skip(1, http.request({
        url = opts.url,
        method = opts.method or (opts.body and "POST" or "GET"),
        headers = headers,
        source = opts.body and ltn12.source.string(opts.body) or nil,
        sink = sink,
    }))
    if ok_su then socketutil:reset_timeout() end
    -- ltn12.sink.file closes the file itself
    if type(code) ~= "number" then
        return nil, "", tostring(status or code)
    end
    return code, table.concat(chunks)
end

local function shellQuote(s)
    return "'" .. tostring(s):gsub("'", "'\\''") .. "'"
end

local function viaCurl(opts)
    local tmp = os.tmpname()
    local out = opts.file or (tmp .. ".out")
    local cmd = { "curl -s -S -L --max-time 120 -o", shellQuote(out), "-w '%{http_code}'" }
    cmd[#cmd + 1] = "-X " .. (opts.method or (opts.body and "POST" or "GET"))
    for k, v in pairs(opts.headers or {}) do
        cmd[#cmd + 1] = "-H " .. shellQuote(k .. ": " .. v)
    end
    if opts.body then
        local f = io.open(tmp, "wb")
        f:write(opts.body)
        f:close()
        cmd[#cmd + 1] = "--data-binary @" .. shellQuote(tmp)
    end
    cmd[#cmd + 1] = shellQuote(opts.url)
    local p = io.popen(table.concat(cmd, " ") .. " 2>&1")
    local res = p:read("*a")
    p:close()
    os.remove(tmp)
    local code = tonumber(res:match("(%d%d%d)$"))
    local body = ""
    if not opts.file then
        local f = io.open(out, "rb")
        if f then
            body = f:read("*a")
            f:close()
        end
        os.remove(out)
    end
    if not code or code == 0 then return nil, body, res end
    return code, body
end

M.backend = nil -- tests can set "curl"

function M.request(opts)
    if M.backend ~= "curl" and package.loaded["ui/uimanager"] then
        local code, body, err = viaSocket(opts)
        if code ~= nil or err then return code, body, err end
    end
    return viaCurl(opts)
end

return M
