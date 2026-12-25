-- 附加包体检 · MC工具箱扩展
-- 只读不写：挑一个包，把常见的“装不上 / 装上去不对”的原因列出来。
-- 沙箱里没有 io / os / require，能看的只有你亲手交给它的这个包。

local MAX_ENTRIES = 6000
local MAX_READ = 24 * 1048576

local ACCEPT = ".mcpack,.mcaddon,.mcworld,.mctemplate,.mctext,.zip"

-- 常见错误（红色）与提醒（黄色）分开记
local function add(list, level, text)
  list[#list + 1] = { level = level, text = text }
end

local function decode(s)
  local ok, v = pcall(mc.json.decode, s)
  if ok then return v end
  return nil
end

local function is_uuid(s)
  return type(s) == "string" and
    string.match(s, "^%x%x%x%x%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%-%x%x%x%x%x%x%x%x%x%x%x%x$") ~= nil
end

local function ends_with(s, tail)
  return string.sub(s, -#tail) == tail
end

local function lower(s) return string.lower(s) end

local function is_manifest(path)
  return path == "manifest.json" or ends_with(path, "/manifest.json")
end

-- PNG 宽高：读前 24 字节里的 IHDR
local function png_size(bytes)
  if type(bytes) ~= "string" or #bytes < 24 then return nil end
  if string.sub(bytes, 2, 4) ~= "PNG" then return nil end
  local w = string.byte(bytes, 17) * 16777216 + string.byte(bytes, 18) * 65536 + string.byte(bytes, 19) * 256 + string.byte(bytes, 20)
  local hh = string.byte(bytes, 21) * 16777216 + string.byte(bytes, 22) * 65536 + string.byte(bytes, 23) * 256 + string.byte(bytes, 24)
  return w, hh
end

local function check(h)
  local issues, stats = {}, { entries = 0, bytes = 0, read = 0, manifests = 0, langs = 0, funcs = 0, pngs = 0 }
  local list = h.list()
  stats.entries = #list
  for _, f in ipairs(list) do stats.bytes = stats.bytes + (tonumber(f.size) or 0) end

  -- 1. 路径本身
  for _, f in ipairs(list) do
    local p = f.path or ""
    if string.find(p, "\\", 1, true) then add(issues, "err", "路径里有反斜杠：" .. p) end
    if string.sub(p, 1, 1) == "/" then add(issues, "err", "路径以 / 开头：" .. p) end
    if string.find(p, "..", 1, true) then add(issues, "err", "路径里有 ..：" .. p) end
  end

  -- 2. 清单
  local seen_uuid = {}
  local uuid_files = {}
  for _, f in ipairs(list) do
    local p = f.path or ""
    if is_manifest(p) then
      stats.manifests = stats.manifests + 1
      local txt = h.read(p)
      if not txt then
        add(issues, "err", p .. " 读不出来")
      else
        local m = decode(txt)
        if not m then
          add(issues, "err", p .. " 不是合法 JSON")
        else
          local header = m.header or {}
          if m.format_version ~= nil and m.format_version ~= 1 and m.format_version ~= 2 then
            add(issues, "warn", p .. " 的 format_version 是 " .. tostring(m.format_version) .. "（常见是 2）")
          end
          if not is_uuid(header.uuid) then
            add(issues, "err", p .. " 的 header.uuid 不是标准 UUID")
          end
          if type(header.version) ~= "table" then
            add(issues, "err", p .. " 的 header.version 缺失或不是数组")
          end
          local name = header.name
          if type(name) == "string" and string.match(name, "^[%w_%.%-]+$") and string.find(name, "%.") then
            add(issues, "warn", p .. " 的名字像翻译键「" .. name .. "」，记得在 texts/*.lang 里补上")
          end
          local mods = m.modules
          if type(mods) ~= "table" or #mods == 0 then
            add(issues, "err", p .. " 没有 modules")
          else
            local has_script = false
            for _, md in ipairs(mods) do
              if not is_uuid(md.uuid) then add(issues, "err", p .. " 里有模块的 uuid 不合法") end
              if md.type == "script" then
                has_script = true
                if type(md.entry) ~= "string" then add(issues, "err", p .. " 的脚本模块没有 entry") end
              end
            end
            if has_script then
              local deps = m.dependencies
              local has_srv = false
              if type(deps) == "table" then
                for _, d in ipairs(deps) do
                  if d.module_name == "@minecraft/server" then has_srv = true end
                end
              end
              if not has_srv then add(issues, "warn", p .. " 有脚本模块但没声明 @minecraft/server 依赖") end
            end
          end
          -- 记 uuid，后面查重复
          local function take(u, where)
            if not is_uuid(u) then return end
            if seen_uuid[u] then
              add(issues, "err", "UUID 重复：" .. u .. "（" .. where .. " 与 " .. uuid_files[u] .. "）")
            else
              seen_uuid[u] = true
              uuid_files[u] = where
            end
          end
          take(header.uuid, p .. " 的 header")
          if type(mods) == "table" then
            for i, md in ipairs(mods) do take(md.uuid, p .. " 的第 " .. i .. " 个模块") end
          end
        end
      end
    end
  end
  if stats.manifests == 0 then add(issues, "err", "整个包里没有 manifest.json") end

  -- 3. 语言文件
  local lang_keys = {}
  for _, f in ipairs(list) do
    local p = f.path or ""
    if lower(p):match("^texts/.*%.lang$") or lower(p):match("/texts/.*%.lang$") then
      stats.langs = stats.langs + 1
      if stats.read < MAX_READ then
        local txt = h.read(p) or ""
        stats.read = stats.read + #txt
        local seen, dup = {}, 0
        for line in string.gmatch(txt .. "\n", "([^\n]*)\n") do
          local k = string.match(line, "^%s*([^=#]+)%s*=")
          if k then
            k = string.gsub(k, "%s+$", "")
            if seen[k] then dup = dup + 1 else seen[k] = true end
            lang_keys[k] = true
          end
        end
        if dup > 0 then add(issues, "warn", p .. " 里有 " .. dup .. " 个重复的键") end
      end
    end
  end

  -- 4. 函数文件
  for _, f in ipairs(list) do
    local p = f.path or ""
    if ends_with(lower(p), ".mcfunction") then
      stats.funcs = stats.funcs + 1
      if stats.read < MAX_READ then
        local txt = h.read(p) or ""
        stats.read = stats.read + #txt
        local n = 0
        for line in string.gmatch(txt .. "\n", "([^\n]*)\n") do
          n = n + 1
          if string.match(line, "^%s*/") then
            add(issues, "warn", p .. " 第 " .. n .. " 行以 / 开头（函数里不用写 /）")
            break
          end
          if string.find(line, "//", 1, true) and not string.find(line, "://", 1, true) then
            add(issues, "warn", p .. " 第 " .. n .. " 行有 // 注释（基岩版不认识，用 #）")
            break
          end
        end
      end
    end
  end

  -- 5. 贴图尺寸
  for _, f in ipairs(list) do
    local p = f.path or ""
    if ends_with(lower(p), ".png") and stats.read < MAX_READ then
      stats.pngs = stats.pngs + 1
      local head = h.read(p)
      if head then
        local w, hh = png_size(head)
        if w and hh and w > 0 and hh > 0 then
          local function pow2(v) return v > 0 and (v & (v - 1)) == 0 end
          if not pow2(w) or not pow2(hh) then
            add(issues, "warn", p .. " 是 " .. w .. "×" .. hh .. "，不是 2 的幂（可能被拉伸）")
          end
        end
      end
    end
  end

  return issues, stats
end

local function report(name, issues, stats)
  local err_n, warn_n = 0, 0
  for _, it in ipairs(issues) do
    if it.level == "err" then err_n = err_n + 1 else warn_n = warn_n + 1 end
  end

  mc.log(string.format("体检：%s（%d 个文件，%.1f KB）", name, stats.entries, stats.bytes / 1024))
  mc.log(string.format("清单 %d 个 · 语言文件 %d 个 · 函数 %d 个 · 贴图 %d 张", stats.manifests, stats.langs, stats.funcs, stats.pngs))

  if #issues == 0 then
    mc.log("没有发现问题。")
    mc.toast("体检通过：没发现问题")
    return
  end

  local shown = 0
  for _, it in ipairs(issues) do
    if shown >= 60 then
      mc.log(string.format("…… 还有 %d 条，先修上面这些", #issues - shown))
      break
    end
    mc.log((it.level == "err" and "✗ " or "! ") .. it.text)
    shown = shown + 1
  end

  mc.toast(string.format("体检完成：%d 个错误，%d 个提醒", err_n, warn_n))
end

mc.ui.registerTool({
  id = "pack-doctor",
  title = "附加包体检",
  desc = "挑一个包，列出装不上或显示不对的常见原因",
  run = function()
    mc.archive.open({
      accept = ACCEPT,
      title = "选择要体检的包",
      callback = function(h)
        if #h.list() > MAX_ENTRIES then
          mc.toast("包里条目太多（超过 " .. MAX_ENTRIES .. "），先挑个小的试")
          return
        end
        local ok, issues, stats = pcall(function()
          local a, b = check(h)
          return a, b
        end)
        if not ok then
          mc.log("体检中断：" .. tostring(issues))
          mc.toast("体检中断，看扩展日志")
          return
        end
        report(h.name(), issues, stats)
      end
    })
  end
})
