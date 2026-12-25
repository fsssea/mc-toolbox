-- UUID 冲突修复 · MC工具箱扩展
-- 两个包（或者一个包里的两个子包）用了同一个 UUID，装上去会互相顶掉、只生效一个。
-- 这个扩展把重复的那几个换成新的，第一个保留原位，改完导出新包，原包不动。

local ACCEPT = ".mcpack,.mcaddon,.mcworld,.mctemplate,.mctext,.zip"
local HEX = "0123456789abcdef"

local function decode(s)
  local ok, v = pcall(mc.json.decode, s)
  if ok then return v end
  return nil
end

local function is_uuid(s)
  return type(s) == "string" and
    string.match(s, "^%x%x%x%x%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%x%x%x%x%x%x%x%x$") ~= nil
end

local function ends_with(s, tail) return string.sub(s, -#tail) == tail end
local function is_manifest(p) return p == "manifest.json" or ends_with(p, "/manifest.json") end
local function base_name(n) local s = string.gsub(n or "包", "%.[^%.\\/]+$", ""); if s == "" then return "包" end return s end

local function hiccup(t) return string.sub(HEX, t + 1, t + 1) end

local function rand_hex(n)
  local t = {}
  for i = 1, n do t[i] = hiccup(math.random(0, 15)) end
  return table.concat(t)
end

-- 版本位固定 4，变体位固定 8/9/a/b，和真 UUID 一个形状
local function gen_uuid(used)
  for _ = 1, 500 do
    local u = rand_hex(8) .. "-" .. rand_hex(4) .. "-4" .. rand_hex(3) .. "-" ..
      hiccup(math.random(8, 11)) .. rand_hex(3) .. "-" .. rand_hex(12)
    if not used[u] then return u end
  end
  return nil
end

-- 把最后一次出现的 needle 换掉：manifest 里 header 在前、modules 在后，倒着处理才不会错位
local function replace_last(s, needle, repl)
  if type(s) ~= "string" or needle == "" then return s, false end
  local pos, from = nil, 1
  while true do
    local i, j = string.find(s, needle, from, true)
    if not i then break end
    pos = i
    from = j + 1
  end
  if not pos then return s, false end
  return string.sub(s, 1, pos - 1) .. repl .. string.sub(s, pos + #needle), true
end

local function seed_mix(a, b, c)
  local n = 17
  for i = 1, #a do n = (n * 31 + string.byte(a, i)) % 2147483647 end
  n = (n * 31 + (b or 0)) % 2147483647
  n = (n * 31 + (c or 0)) % 2147483647
  return n
end

local function fix(h)
  local list = h.list()
  local manifests = {}
  for _, f in ipairs(list) do
    if is_manifest(f.path or "") then manifests[#manifests + 1] = f.path end
  end
  table.sort(manifests)

  local used, changed, touched, skipped = {}, 0, 0, 0
  local total = 0
  for _, f in ipairs(list) do total = total + (tonumber(f.size) or 0) end
  math.randomseed(seed_mix(h.name() or "pack", total, #list))

  for _, path in ipairs(manifests) do
    local txt = h.read(path)
    local m = txt and decode(txt)
    if not m then
      mc.log("跳过：" .. path .. " 不是合法 JSON")
      skipped = skipped + 1
    else
      local uuids = {}
      local header = m.header or {}
      uuids[#uuids + 1] = header.uuid
      if type(m.modules) == "table" then
        for _, md in ipairs(m.modules) do uuids[#uuids + 1] = md.uuid end
      end
      local before = txt
      for i = #uuids, 1, -1 do
        local u = uuids[i]
        if not is_uuid(u) then
          skipped = skipped + 1
        elseif used[u] then
          local nu = gen_uuid(used)
          if nu then
            local ok
            txt, ok = replace_last(txt, u, nu)
            if ok then
              used[nu] = true
              changed = changed + 1
              mc.log(string.format("%s：%s → %s", path, u, nu))
            end
          end
        else
          used[u] = true
        end
      end
      if txt ~= before then
        h.write(path, txt)
        touched = touched + 1
      end
    end
  end
  return changed, touched, #manifests, skipped
end

mc.ui.registerTool({
  id = "uuid-fix",
  title = "UUID 冲突修复",
  desc = "把包里重复的 UUID 换成新的，导出为新包",
  run = function()
    mc.archive.open({
      accept = ACCEPT,
      title = "选择要修 UUID 的包",
      callback = function(h)
        local ok, changed, touched, total, skipped = pcall(fix, h)
        if not ok then
          mc.log("修复中断：" .. tostring(changed))
          mc.toast("修复中断，看扩展日志")
          return
        end
        if total == 0 then
          mc.toast("这个包里没有 manifest.json")
          return
        end
        if changed == 0 then
          mc.log("清单 " .. total .. " 个，没有重复的 UUID，不用改。")
          mc.toast("没有重复的 UUID，包没动")
          return
        end
        local out = base_name(h.name()) .. "-UUID修复.zip"
        mc.log(string.format("改了 %d 处，涉及 %d 个清单", changed, touched))
        if skipped > 0 then mc.log("另有 " .. skipped .. " 处不是标准 UUID，没动") end
        mc.toast("修好了，正在导出 " .. out)
        h.export(out)
      end
    })
  end
})
