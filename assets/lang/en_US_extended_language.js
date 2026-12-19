/*!
 * MC工具箱 语言包 · 英文深层界面兜底（en_US_extended）（* MC Toolbox language pack · English deep-UI fallback (en_US_extended)）
 * 版本 1.2.9.1 · 手写词条（* Version 1.2.9.1 · hand-written entries）
 *
 * 用途：制作器、创作工坊等旧面板的表单字段目前只有英文兜底。（* Purpose: form fields in older panels such as the maker and creative studio only have an English fallback today.）
 * 结构与 *_language.js 相同，键名为简体中文原文。（* Same structure as *_language.js, with Simplified Chinese source keys.）
 *   window.MCBE_LANG_EXTENDED["en_US"] = { ... };
 */
(function () {
  var X = (window.MCBE_LANG_EXTENDED = window.MCBE_LANG_EXTENDED || {});
  X["en_US"] = {
    "附加包制作器": "Add-on Maker",
    "重置版": "Rebuilt edition",
    "本地生成 · 不联网 · UUID 和贴图全部现场生成": "Generated locally · No network · UUIDs and textures created on the spot",
    "基础信息": "Basic info",
    "包名会显示在游戏资源包列表里。": "The pack name appears in the game’s resource-pack list.",
    "包名": "Pack name",
    "命名空间": "Namespace",
    "作者（可选）": "Author (optional)",
    "包内容": "Pack contents",
    "勾选什么就生成什么，不再塞固定模板。": "Only what you check is generated; no fixed template is forced in.",
    "方块": "Block",
    "物品": "Item",
    "生物": "Entity",
    "方块设置": "Block settings",
    "方块 ID": "Block ID",
    "中文名": "Chinese name",
    "英文名": "English name",
    "挖掘时间（秒）": "Mining time (seconds)",
    "贴图风格": "Texture style",
    "石质噪点": "Stone noise",
    "木纹": "Wood grain",
    "金属": "Metal",
    "水晶": "Crystal",
    "羊毛": "Wool",
    "树叶": "Leaves",
    "物品设置": "Item settings",
    "物品 ID": "Item ID",
    "最大堆叠": "Max stack",
    "生物设置": "Entity settings",
    "生物 ID": "Entity ID",
    "模型": "Model",
    "四足（猪模型）": "Quadruped (pig model)",
    "人形（玩家模型）": "Humanoid (player model)",
    "生命值": "Health",
    "贴图": "Texture",
    "方块、物品、生物共用一套主色，生成后仍可在资源包编辑器里替换。": "Blocks, items and entities share one palette; you can still replace textures in the resource-pack editor after generation.",
    "方块 ruby_block · 物品 ruby": "Block ruby_block · Item ruby",
    "主色": "Primary color",
    "副色": "Secondary color",
    "尺寸": "Size",
    "脚本": "Script",
    "只生成游戏能执行的 JavaScript，不再提供 Python / TypeScript 假选项。": "Only JavaScript the game can execute is generated; fake Python / TypeScript options are no longer offered.",
    "生成脚本": "Generate script",
    "模板": "Template",
    "进服欢迎": "Join welcome",
    "计分板加分": "Scoreboard points",
    "玩家脚下粒子": "Particles under player",
    "生成检查": "Build check",
    "错误会直接拦下，不生成坏包。": "Errors stop the build; no broken pack is produced.",
    "16 个文件": "16 files",
    "行为包 + 资源包": "Behavior pack + resource pack",
    "检查通过，可以生成": "Check passed; ready to generate",
    "生成并打开": "Generate and open",
    "恢复默认": "Restore defaults",
    "从模板往当前包写内容；新建完整附加包请用“附加包制作器（重置版）”。": "Write template content into the current pack; use “Add-on Maker (Rebuilt)” to create a complete new add-on.",
    "新建附加包（重置版）": "New add-on (Rebuilt)",
    "方块/物品/生物/脚本完整生成，自动写 manifest 与语言文件": "Fully generate blocks/items/entities/scripts and write manifest and language files automatically",
    "贴图生成器": "Texture generator",
    "16/32/64/128，方块/物品/实体立绘": "16/32/64/128, block/item/entity artwork",
    "语法模板库": "Syntax template library",
    "JSON / JS / TS / Python / Lua / mcfunction 片段": "JSON / JS / TS / Python / Lua / mcfunction snippets"
  };
})();
