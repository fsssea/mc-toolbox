local n = 0
mc.ui.registerTool({
  id = "lua-hello",
  title = "Lua 打招呼",
  desc = "来自 Lua 引擎",
  run = function()
    n = n + 1
    mc.toast("Lua 已运行 " .. n .. " 次")
  end
})
print("Lua 入口已加载")
