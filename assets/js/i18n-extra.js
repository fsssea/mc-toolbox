/*!
 * MC Toolbox 1.2.9.1 · multilingual engine
 * The entries themselves are not in this file: every language lives in ../lang/, one file per language,
 * named <locale>_language.js; the format is defined by lang/zh_CN_language.js (the format standard).
 *
 * This file only does three things:
 * 1. turn the 33 word tables in window.MCBE_LANG into the keys / table arrays assets_app.js expects;
 * 2. merge the English deep-UI fallback window.MCBE_LANG_EXTENDED.en_US;
 * 3. expose window.MCBE_T(s) so dynamic copy (Script Studio and friends) can look words up.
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
