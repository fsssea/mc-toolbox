/*!
 * MC工具箱 1.2.9.4 · 原版物品表（* MC Toolbox 1.2.9.4 · vanilla item table）
 * 数据：assets/lang/vanilla/ids.js（ID 总表）+ assets/js/vanilla-keys.js（ID → 官方翻译键），（* Data: assets/lang/vanilla/ids.js (ID list) + assets/js/vanilla-keys.js (ID -> official translation key),）
 * 名称在打开时按所选语言从官方语言文件（Mojang/bedrock-samples 的 resource_pack/texts/<locale>.lang）现取，取过就缓存，（* names are fetched for the chosen language from the official Mojang/bedrock-samples resource_pack/texts/<locale>.lang when the dialog opens, then cached,）
 * 不再随包预存 33 份译名表；不使用任何在线翻译。（* instead of shipping 33 baked name tables. No machine translation is used.）
 */
(function () {
  if (window.mctOpenVanillaTable) return;

  var PAGE = 300;

  function ids() {
    return window.MCBE_VANILLA_IDS || [];
  }

  function table(loc) {
    var net = window.MCVanillaLang;
    var N = window.MCBE_VANILLA_NAMES || {};
    if (net) {
      var arr = net.names(loc);
      if (arr && arr.length) return arr;
      /* 有在线层时不要拿别的语言顶替，否则界面会误以为这门语言已就绪 (no cross-language substitution while the online layer is present) */
      return (N[loc] && N[loc].length) ? N[loc] : [];
    }
    return N[loc] || N.en_US || [];
  }

  /* 名字从官方语言文件现取 (names come from the official language file, on demand) */
  function ensure(loc) {
    var net = window.MCVanillaLang;
    if (!net) return Promise.resolve(false);
    return net.ready(loc).then(function (e) { return !!(e && e.arr && e.src !== "none"); },
      function () { return false; });
  }

  function uiLang() {
    try {
      var cur = window.MCBE_EXTRA_I18N && window.MCBE_EXTRA_I18N.current;
      if (cur) return cur;
    } catch (e) {}
    return "zh_CN";
  }

  function t(s) {
    return window.MCBE_T ? window.MCBE_T(s) : s;
  }

  window.MCVanillaName = function (id, loc) {
    var net = window.MCVanillaLang;
    if (net) {
      var n = net.nameOf(id, loc || uiLang());
      if (n) return n;
    }
    var i = ids().indexOf(id);
    if (i < 0) return "";
    return table(loc || uiLang())[i] || "";
  };

  window.mctOpenVanillaTable = function () {
    var modal = document.getElementById("modal");
    var box = document.getElementById("modalBody");
    if (!modal || !box) return;

    var all = ids();
    var loc = uiLang();
    var q = "";
    var shown = PAGE;

    box.innerHTML =
      '<h3>' + t("原版物品表") + '</h3>' +
      '<p class="muted" style="margin:0 0 10px">' + t("官方译名 · 跟随界面语言") +
      ' · <span id="vtCount"></span></p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
      '<input id="vtQ" class="code" style="flex:1 1 160px;height:34px;padding:0 10px" placeholder="' + t("搜索 ID 或名称") + '">' +
      '<select id="vtLang" class="themesel" style="flex:0 0 auto"></select>' +
      '<button id="vtClose" class="ghost" type="button">' + (window.MCBE_T ? window.MCBE_T("关闭") : "关闭") + '</button>' +
      "</div>" +
      '<style>' +
      '#vtList .vt-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);column-gap:10px;row-gap:2px;' +
      'padding:7px 10px;border-bottom:1px solid rgba(255,255,255,.07);align-items:start}' +
      '#vtList .vt-id{color:#7fb0ff;font-size:12px;line-height:1.45;overflow-wrap:anywhere}' +
      '#vtList .vt-nm{text-align:end;font-size:13px;line-height:1.45;overflow-wrap:anywhere}' +
      '@media(max-width:560px){#vtList .vt-row{grid-template-columns:minmax(0,1fr)}}' +
      '@media(max-width:560px){#vtList .vt-nm{text-align:start;font-size:13.5px}}' +
      '</style>' +
      '<div id="vtList" style="max-height:52vh;overflow:auto;border:1px solid var(--line,#2b3947);border-radius:10px"></div>' +
      '<p class="muted" id="vtMore" style="margin:8px 0 0"></p>';

    var sel = box.querySelector("#vtLang");
    var langs = (window.MCBE_LANG && Object.keys(window.MCBE_LANG)) || [loc];
    var names = { zh_CN: "简体中文", zh_TW: "繁體中文", en_US: "English (US)", en_GB: "English (UK)", ja_JP: "日本語", ko_KR: "한국어", fr_FR: "Français", de_DE: "Deutsch", es_ES: "Español (España)", es_MX: "Español (México)", pt_BR: "Português (Brasil)", pt_PT: "Português (Portugal)", ru_RU: "Русский", it_IT: "Italiano", pl_PL: "Polski", tr_TR: "Türkçe", nl_NL: "Nederlands", sv_SE: "Svenska", da_DK: "Dansk", nb_NO: "Norsk bokmål", fi_FI: "Suomi", cs_CZ: "Čeština", hu_HU: "Magyar", ro_RO: "Română", bg_BG: "Български", el_GR: "Ελληνικά", uk_UA: "Українська", id_ID: "Bahasa Indonesia", vi_VN: "Tiếng Việt", th_TH: "ไทย", ar_SA: "العربية", he_IL: "עברית", hi_IN: "हिन्दी" };
    sel.innerHTML = langs.map(function (l) {
      return '<option value="' + l + '"' + (l === loc ? " selected" : "") + ">" + (names[l] || l) + "</option>";
    }).join("");

    var asked = {};

    function render() {
      var arr = table(loc);
      /* 名字还没到位：先去官方语言文件取，取的过程中给个进度提示 (fetch on demand, with a small hint) */
      if (!arr.length && window.MCVanillaLang && !asked[loc]) {
        asked[loc] = true;
        var list0 = box.querySelector("#vtList");
        if (list0) list0.innerHTML = '<p class="muted" style="padding:10px">' + t("正在从官方语言文件取译名…") + '</p>';
        ensure(loc).then(function (ok) {
          if (!ok) asked[loc] = false;
          render();
        });
        return;
      }
      var hq = q.trim().toLowerCase();
      var hits = [];
      for (var i = 0; i < all.length; i++) {
        var nm = arr[i] || "";
        if (hq && all[i].toLowerCase().indexOf(hq) < 0 && nm.toLowerCase().indexOf(hq) < 0) continue;
        hits.push(i);
        if (hits.length >= shown) break;
      }
      var list = box.querySelector("#vtList");
      var frag = [];
      for (var j = 0; j < hits.length; j++) {
        var k = hits[j];
        frag.push('<div class="vt-row">' +
          '<code class="vt-id">' + all[k] + "</code>" +
          '<span class="vt-nm">' + (arr[k] || "") + "</span></div>");
      }
      list.innerHTML = frag.join("") || '<p class="muted" style="padding:10px">' + t("没有匹配的条目") + "</p>";
      box.querySelector("#vtCount").textContent = hits.length + " / " + all.length;
      box.querySelector("#vtMore").textContent = hits.length >= shown ? t("只显示前 300 条，输入关键字可缩小范围") : "";
    }

    box.querySelector("#vtQ").addEventListener("input", function (e) {
      q = e.target.value;
      shown = PAGE;
      render();
    });
    sel.addEventListener("change", function (e) {
      loc = e.target.value;
      render();
    });
    var onReady = function () { render(); };
    document.addEventListener("mcvanilla:ready", onReady);
    box.querySelector("#vtClose").addEventListener("click", function () {
      document.removeEventListener("mcvanilla:ready", onReady);
      box.style.maxWidth = "";
      modal.style.display = "none";
    });
    box.style.maxWidth = "560px";
    modal.style.display = "flex";
    render();
  };
})();
