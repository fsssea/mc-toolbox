/*!
 * MC工具箱 语言包加载器 · 1.2.9.2（MC Toolbox language pack loader 1.2.9.2）
 * 按 languages.json 的顺序同步加载 lang/ 下每个语言包（loads every language pack under lang/ synchronously in languages.json order）。
 * 用 document.write 同步加载，保证 assets_app.js 执行前词表已就绪（document.write is used so the tables are ready before assets_app.js runs）。
 * 同时兼容 file://（Android WebView / 桌面壳）与 https 两种环境（works with both file:// (Android WebView / desktop shell) and https）。
 */
(function () {
  var LOCALES = ["zh_CN","zh_TW","en_US","en_GB","ja_JP","ko_KR","fr_FR","de_DE","es_ES","es_MX","pt_BR","pt_PT","ru_RU","it_IT","pl_PL","tr_TR","nl_NL","sv_SE","da_DK","nb_NO","fi_FI","cs_CZ","hu_HU","ro_RO","bg_BG","el_GR","uk_UA","id_ID","vi_VN","th_TH","ar_SA","he_IL","hi_IN"];
  var base = "lang/";
  try {
    var cs = document.currentScript;
    if (cs && cs.src) base = cs.src.replace(/loader\.js(\?.*)?$/, "");
  } catch (e) {}
  for (var i = 0; i < LOCALES.length; i++) {
    document.write('<script src="' + base + LOCALES[i] + '_language.js"><\/script>');
  }
  document.write('<script src="' + base + 'en_US_extended_language.js"><\/script>');
  // 原版物品 / 方块 / 生物名：官方语言文件，ID 总表 + 每种语言一份 (Vanilla item / block / mob names: official language files, one ID table plus one file per language)
  document.write('<script src="' + base + 'vanilla/ids.js"><\/script>');
  for (var j = 0; j < LOCALES.length; j++) {
    document.write('<script src="' + base + 'vanilla/' + LOCALES[j] + '_items.js"><\/script>');
  }
})();
