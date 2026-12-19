// 译名纠错表：官方语言文件也有个别不准/前后不一致的地方，在这里集中修正。 (Name correction table: even the official language files have a few wrong or inconsistent names, corrected centrally here.)
// 你可以直接往下面加条目，重新构建即生效；不会影响其它来自语言文件的译名。 (Just add entries below and rebuild to apply them; other names from the language files are unaffected.)
export const NAME_FIXES = [
  // [错误/不规范写法, 修正] —— 对所有译名做一次替换 ([wrong/informal spelling, correction] -- applied once to all names)
  ['硫黄', '硫磺'],
  ['风化铜', '锈蚀铜'],
  ['烈性硫磺', '浓缩硫磺']
];

export const NAME_OVERRIDES = {
  // 方块 id（不含 minecraft:）→ 你想要的名称 (Block id (without minecraft:) -> the name you want)
  sulfur_spike: '硫磺尖锥',
  sulfur_spike_base: '硫磺尖锥基座',
  // 物品 (Items)
  // 实体 (Entities)
};
