/*!
 * MC工具箱 1.2.9.1 · 多语言引擎（* MC Toolbox 1.2.9.1 · multilingual engine）
 * 词条本身不写在这一个文件里：全部语言放在 ../lang/ 目录，每种语言一个文件，（* The entries themselves are not in this file: every language lives in ../lang/, one file per language,）
 * 文件名固定 <locale>_language.js，格式见 lang/zh_CN_language.js（格式标准）。（* named <locale>_language.js; the format is defined by lang/zh_CN_language.js (the format standard).）
 *
 * 本文件只做三件事：（* This file only does three things:）
 *   1. 把 window.MCBE_LANG 里的 33 份词表整理成 assets_app.js 需要的 keys / table 数组；（* 1. turn the 33 word tables in window.MCBE_LANG into the keys / table arrays assets_app.js expects;）
 *   2. 合并英文深层界面兜底 window.MCBE_LANG_EXTENDED.en_US；（* 2. merge the English deep-UI fallback window.MCBE_LANG_EXTENDED.en_US;）
 *   3. 提供 window.MCBE_T(s) 给脚本工坊等动态文案取词。（* 3. expose window.MCBE_T(s) so dynamic copy (Script Studio and friends) can look words up.）
 */
(function () {
  var LANGS = window.MCBE_LANG || {};
  var EXT = (window.MCBE_LANG_EXTENDED || {}).en_US || {};
  var BASE = "zh_CN";

  var keys = Object.keys(LANGS[BASE] || {});
  var table = {};
  var localeCodes = Object.keys(LANGS);

  for (var i = 0; i < localeCodes.length; i++) {
    var code = localeCodes[i];
    if (code === BASE) continue;
    var dict = LANGS[code] || {};
    var arr = new Array(keys.length);
    for (var j = 0; j < keys.length; j++) arr[j] = dict[keys[j]] || "";
    table[code] = arr;
  }

  var EXTRA = (window.MCBE_EXTRA_I18N = {
    version: "1.2.9.1",
    base: BASE,
    locales: localeCodes.length,
    keys: keys,
    table: table,
    enFull: EXT
  });

  window.MCBE_T = function (s) {
    if (!s) return s;
    var cur = EXTRA.current || BASE;
    var i = keys.indexOf(s);
    if (i < 0) return cur === BASE ? s : (EXT[s] || s);
    if (cur === BASE) return s;
    var a = table[cur] || table.en_US;
    return (a && a[i]) || s;
  };
})();
