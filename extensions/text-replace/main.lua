-- 文本批量替换 · MC工具箱示例扩展
-- 说明：扩展运行在沙箱里，能读写的只有你亲手交给它的包（虚拟存档），
--       io / os / require 这些能碰系统文件的能力一律不提供。

local DEFAULT_EXTS = ".json,.lang,.txt,.mcfunction,.mcmeta,.jsonc"

-- 按字面量查找（不当作 Lua 模式），返回新串与替换次数
local function plain_replace(s, find, repl)
  if find == "" then return s, 0 end
  local out, pos, n = {}, 1, 0
  while true do
    local i, j = string.find(s, find, pos, true)
    if not i then break end
    out[#out + 1] = string.sub(s, pos, i - 1)
    out[#out + 1] = repl
    pos = j + 1
    n = n + 1
    if n >= 200000 then break end
  end
  if n == 0 then return s, 0 end
  out[#out + 1] = string.sub(s, pos)
  return table.concat(out), n
end

local function split_exts(text)
  local set = {}
  for e in string.gmatch(text or "", "[^,，%s]+") do
    e = string.lower(e)
    if e ~= "" then set[e] = true end
  end
  return set
end

local function match_ext(path, set)
  local lower = string.lower(path)
  for ext in pairs(set) do
    if string.sub(lower, -#ext) == ext then return true end
  end
  return false
end

local function base_name(name)
  local stem = string.gsub(name or "包", "%.[^%.\\/]+$", "")
  return stem == "" and "包" or stem
end

mc.ui.registerTool({
  id = "text-replace",
  title = "文本批量替换",
  desc = "在包内文本文件里查找并替换，导出为新包",
  run = function()
    mc.ui.dialog({
      title = "文本批量替换",
      text = "先选一个包，扩展只在内存里改你交给它的副本；替换完成后点导出，仍由软件弹保存。",
      fields = {
        { key = "find", label = "查找文本（必填）", type = "string", placeholder = "例如 old_name" },
        { key = "repl", label = "替换为（可留空=删除）", type = "string", placeholder = "例如 new_name" },
        { key = "exts", label = "只处理这些后缀", type = "string", default = DEFAULT_EXTS }
      },
      submit = function(v)
        local find = v.find or ""
        if find == "" then
          mc.toast("查找文本不能为空")
          return
        end
        local repl = v.repl or ""
        local extsText = v.exts
        if extsText == nil or extsText == "" then extsText = DEFAULT_EXTS end
        local suffix = split_exts(extsText)

        mc.archive.open({
          accept = ".mcpack,.mcaddon,.mcworld,.mctemplate,.mctext,.zip",
          title = "选择要替换文本的包",
          callback = function(h)
            local total, files, skipped = 0, 0, 0
            local list = h.list()
            for _, f in ipairs(list) do
              if match_ext(f.path, suffix) then
                local data = h.read(f.path)
                if data then
                  local new, n = plain_replace(data, find, repl)
                  if n > 0 then
                    h.write(f.path, new)
                    total = total + n
                    files = files + 1
                  end
                end
              else
                skipped = skipped + 1
              end
            end

            if total == 0 then
              mc.toast("没找到「" .. find .. "」，包未改动")
              mc.log("扫描完毕，0 处匹配")
              return
            end

            local out = base_name(h.name()) .. "-替换后.zip"
            mc.log(string.format("替换 %d 处，涉及 %d 个文件，跳过 %d 个文件", total, files, skipped))
            mc.toast("替换完成，正在导出 " .. out)
            h.export(out)
          end
        })
      end
    })
  end
})

mc.ui.registerTool({
  id = "about",
  title = "关于这个扩展",
  desc = "打印版本与沙箱状态",
  run = function()
    mc.log("扩展运行环境：" .. mc.version())
    mc.log("io=" .. tostring(io) .. " os=" .. tostring(os) .. " require=" .. tostring(require))
    mc.toast("沙箱正常：没有 io / os / require")
  end
})
