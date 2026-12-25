-- 函数体检（.mcfunction）· MC工具箱扩展
-- 基岩版的函数文件有几个坑：行首写了 /、用了 // 注释、命令名拼错，装上去都不报错，
-- 只是那一行静默不执行。这个扩展把这类问题按文件、按行号列出来。只读，不改包。

local ACCEPT = ".mcpack,.mcaddon,.mcworld,.mctemplate,.mctext,.zip"
local MAX_READ = 16 * 1048576

-- 基岩版认识的命令（小写）。不在表里又不带命名空间的，基本就是拼错了。
local KNOWN = {}
local RAW = [[
ability allowlist alwaysday camera changesetting clear clearspawnpoint clone come damage
daylock deop dialogue difficulty effect enchant event execute fill fog function gamemode
gamerule give help inputpermission kick kill list locate loot me mobevent msg music op
particle permission place playanimation playsound position project random reload
replaceitem ride save say schedule scoreboard seed sendmessage setblock setmaxplayers
setworldspawn spawnpoint spectate spreadplayers stopsound structure summon tag teleport
tell tellraw testfor testforblock testforblocks tickingarea time title titleraw
toggledownfall tp transfer w weather whitelist wsserver xp scriptevent
]]
for w in string.gmatch(RAW, "%S+") do KNOWN[w] = true end

local function decode(s)
  local ok, v = pcall(mc.json.decode, s)
  if ok then return v end
  return nil
end

local function ends_with(s, tail) return string.sub(s, -#tail) == tail end
local function trim(s) return (string.gsub(s, "^%s*(.-)%s*$", "%1")) end

-- 一行里的“命令名”：第一个词，可能带命名空间 a:b
local function command_of(line)
  local s = trim(line)
  if s == "" then return nil end
  if string.sub(s, 1, 1) == "#" then return nil end
  local word = string.match(s, "^([^%s]+)")
  return word
end

local function is_known(word)
  if not word then return true end
  local w = string.lower(word)
  if string.sub(w, 1, 1) == "/" then return true end -- 单独报“行首 /”
  local ns, rest = string.match(w, "^([%w_%-]+):(.+)$")
  if ns then w = rest end -- 自定义命令 mct:foo 按 foo 判，判不出来也不报
  if KNOWN[w] then return true end
  -- 数字/选择器开头的（比如坐标）不当命令
  if string.match(w, "^[@%~%^%d%.%-%+%*]") then return true end
  return false
end

local function check(h)
  local files, issue_n, lines_n, read = 0, 0, 0, 0
  local per_file = {}
  local unknown = {}
  local list = h.list()
  for _, f in ipairs(list) do
    local p = f.path or ""
    if ends_with(string.lower(p), ".mcfunction") and read < MAX_READ then
      files = files + 1
      local txt = h.read(p) or ""
      read = read + #txt
      local n = 0
      local bad = { slash = 0, comment = 0, trailing = 0, tab = 0, unknown = 0 }
      for line in string.gmatch(txt .. "\n", "([^\n]*)\n") do
        n = n + 1
        lines_n = lines_n + 1
        if string.match(line, "^%s*/") then
          bad.slash = bad.slash + 1
          if bad.slash == 1 then mc.log(string.format("%s:%d 行首有 /（函数里不写斜杠）", p, n)) end
        end
        if string.find(line, "//", 1, true) and not string.find(line, "://", 1, true) then
          bad.comment = bad.comment + 1
          if bad.comment == 1 then mc.log(string.format("%s:%d 用了 // 注释（基岩版用 #）", p, n)) end
        end
        if string.match(line, "[ \t]+$") then bad.trailing = bad.trailing + 1 end
        if string.find(line, "\t", 1, true) then bad.tab = bad.tab + 1 end
        local w = command_of(line)
        if w and not is_known(w) then
          bad.unknown = bad.unknown + 1
          local key = string.lower(w)
          unknown[key] = (unknown[key] or 0) + 1
          if bad.unknown <= 2 then mc.log(string.format("%s:%d 不认识的命令：%s", p, n, w)) end
        end
      end
      issue_n = issue_n + bad.slash + bad.comment + bad.trailing + bad.tab + bad.unknown
      if bad.slash + bad.comment + bad.trailing + bad.tab + bad.unknown > 0 then
        per_file[#per_file + 1] = { path = p, bad = bad }
      end
    end
  end
  return files, lines_n, issue_n, per_file, unknown
end

mc.ui.registerTool({
  id = "mcfunc-lint",
  title = "函数体检",
  desc = "检查 .mcfunction 里不会生效的写法：行首 /、// 注释、拼错的命令",
  run = function()
    mc.archive.open({
      accept = ACCEPT,
      title = "选择含 .mcfunction 的包",
      callback = function(h)
        local ok, files, lines_n, issue_n, per_file, unknown = pcall(check, h)
        if not ok then
          mc.log("体检中断：" .. tostring(files))
          mc.toast("体检中断，看扩展日志")
          return
        end
        if files == 0 then
          mc.toast("这个包里没有 .mcfunction")
          return
        end
        mc.log(string.format("扫了 %d 个函数文件、%d 行", files, lines_n))
        if issue_n == 0 then
          mc.log("没发现问题。")
          mc.toast("函数体检通过")
          return
        end
        for _, it in ipairs(per_file) do
          local b = it.bad
          local seg = {}
          if b.slash > 0 then seg[#seg + 1] = "行首/" .. b.slash end
          if b.comment > 0 then seg[#seg + 1] = "//注释" .. b.comment end
          if b.trailing > 0 then seg[#seg + 1] = "行尾空格" .. b.trailing end
          if b.tab > 0 then seg[#seg + 1] = "Tab" .. b.tab end
          if b.unknown > 0 then seg[#seg + 1] = "陌生命令" .. b.unknown end
          mc.log(it.path .. " → " .. table.concat(seg, "，"))
        end
        local names = {}
        for k, v in pairs(unknown) do names[#names + 1] = k .. "×" .. v end
        table.sort(names)
        if #names > 0 then
          mc.log("可疑命令：" .. table.concat(names, " ", 1, math.min(#names, 12)))
        end
        mc.toast(string.format("函数体检完成：%d 处问题，涉及 %d 个文件", issue_n, #per_file))
      end
    })
  end
})
