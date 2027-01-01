/* MC工具箱 · 更新日志弹层 (MC Toolbox · update-log overlay)
   数据来源：update_log/<版本>_<语言>'s_update_log.log（Data source: update_log/<version>_<language>'s_update_log.log）
   编译产物：js/update-log-data.js（window.MCT_UL_DATA[版本][语言]）（Build output: js/update-log-data.js (window.MCT_UL_DATA[version][language])）
   纯文字，无音频、无图片、无动画；内容超出时可上下拖动。（Plain text only, no audio, images or animation; long content scrolls vertically.）
   - 勾「今日不再提示」→ 当天不再弹（- "Do not show today" -> hidden for the rest of the day）
   - 勾「本版本不再提示」→ 该版本永久不弹（- "Do not show for this version" -> never shown again for that version）
   - 点「确定」关闭，未勾选则下次启动继续提示（- "OK" closes it; without a tick it appears again on the next start）
   - window.mctShowUpdateLog() 可随时手动打开（- window.mctShowUpdateLog() opens it manually at any time） */
(function () {
  'use strict';

  var VER = '1.2.9.7';
  var K_SKIP = 'mctUlSkipVer', K_DAY = 'mctUlSeenDay';

  var UI = {
    "zh_CN":  {"title": "更新日志", "today": "今日不再提示", "ver": "本版本不再提示", "ok": "确定", "hint": "可上下拖动查看"},
    "zh_TW":  {"title": "更新日誌", "today": "今日不再提示", "ver": "本版本不再提示", "ok": "確定", "hint": "可上下拖動查看"},
    "en_US":  {"title": "What's new", "today": "Don't show today", "ver": "Don't show for this version", "ok": "OK", "hint": "Scroll for more"},
    "ja_JP":  {"title": "リリースノート", "today": "今日は表示しない", "ver": "このバージョンでは表示しない", "ok": "OK", "hint": "スクロールできます"},
    "ko_KR":  {"title": "업데이트 노트", "today": "오늘은 표시 안 함", "ver": "이 버전에서는 표시 안 함", "ok": "확인", "hint": "스크롤할 수 있습니다"},
    "zh_CN":  {"title": "更新日志", "today": "今日不再提示", "ver": "本版本不再提示", "ok": "确定", "hint": "可上下拖动查看"},
    "zh_TW":  {"title": "更新日誌", "today": "今日不再提示", "ver": "本版本不再提示", "ok": "確定", "hint": "可上下拖動查看"},
    "en_US":  {"title": "What's new", "today": "Don't show today", "ver": "Don't show for this version", "ok": "OK", "hint": "Scroll for more"},
    "ja_JP":  {"title": "リリースノート", "today": "今日は表示しない", "ver": "このバージョンでは表示しない", "ok": "OK", "hint": "スクロールできます"},
    "ko_KR":  {"title": "업데이트 노트", "today": "오늘은 표시 안 함", "ver": "이 버전에서는 표시 안 함", "ok": "확인", "hint": "스크롤할 수 있습니다"},

    "en_GB":  {
      "title":  "Release notes",
      "today":  "Don't show today",
      "ver":  "Don't show for this version",
      "ok":  "OK",
      "hint":  "Scroll for more"
    },
    "es_ES":  {
      "title":  "Notas de la versión",
      "today":  "No mostrar hoy",
      "ver":  "No mostrar para esta versión",
      "ok":  "Aceptar",
      "hint":  "Desliza para ver más"
    },
    "es_MX":  {
      "title":  "Notas de la versión",
      "today":  "No mostrar hoy",
      "ver":  "No mostrar para esta versión",
      "ok":  "Aceptar",
      "hint":  "Desliza para ver más"
    },
    "de_DE":  {
      "title":  "Versionshinweise",
      "today":  "Heute nicht mehr zeigen",
      "ver":  "Für diese Version nicht mehr zeigen",
      "ok":  "OK",
      "hint":  "Zum Weiterscrollen ziehen"
    },
    "fr_FR":  {
      "title":  "Notes de version",
      "today":  "Ne plus afficher aujourd'hui",
      "ver":  "Ne plus afficher pour cette version",
      "ok":  "OK",
      "hint":  "Faites défiler pour en voir plus"
    },
    "it_IT":  {
      "title":  "Note di rilascio",
      "today":  "Non mostrare oggi",
      "ver":  "Non mostrare per questa versione",
      "ok":  "OK",
      "hint":  "Scorri per vedere altro"
    },
    "pt_BR":  {
      "title":  "Notas da versão",
      "today":  "Não mostrar hoje",
      "ver":  "Não mostrar para esta versão",
      "ok":  "OK",
      "hint":  "Role para ver mais"
    },
    "pt_PT":  {
      "title":  "Notas de versão",
      "today":  "Não mostrar hoje",
      "ver":  "Não mostrar para esta versão",
      "ok":  "OK",
      "hint":  "Deslize para ver mais"
    },
    "ru_RU":  {
      "title":  "Что нового",
      "today":  "Сегодня не показывать",
      "ver":  "Не показывать для этой версии",
      "ok":  "ОК",
      "hint":  "Прокрутите, чтобы увидеть больше"
    },
    "uk_UA":  {
      "title":  "Що нового",
      "today":  "Сьогодні не показувати",
      "ver":  "Не показувати для цієї версії",
      "ok":  "OK",
      "hint":  "Прокрутіть, щоб побачити більше"
    },
    "pl_PL":  {
      "title":  "Informacje o wersji",
      "today":  "Nie pokazuj dzisiaj",
      "ver":  "Nie pokazuj dla tej wersji",
      "ok":  "OK",
      "hint":  "Przewiń, aby zobaczyć więcej"
    },
    "nl_NL":  {
      "title":  "Release-opmerkingen",
      "today":  "Vandaag niet meer tonen",
      "ver":  "Niet meer tonen voor deze versie",
      "ok":  "OK",
      "hint":  "Scroll voor meer"
    },
    "sv_SE":  {
      "title":  "Versionsinformation",
      "today":  "Visa inte idag",
      "ver":  "Visa inte för den här versionen",
      "ok":  "OK",
      "hint":  "Skrolla för mer"
    },
    "da_DK":  {
      "title":  "Versionsnoter",
      "today":  "Vis ikke i dag",
      "ver":  "Vis ikke for denne version",
      "ok":  "OK",
      "hint":  "Rul for mere"
    },
    "fi_FI":  {
      "title":  "Julkaisutiedot",
      "today":  "Älä näytä tänään",
      "ver":  "Älä näytä tässä versiossa",
      "ok":  "OK",
      "hint":  " Vieritä nähdäksesi lisää"
    },
    "nb_NO":  {
      "title":  "Versjonsnotater",
      "today":  "Ikke vis i dag",
      "ver":  "Ikke vis for denne versjonen",
      "ok":  "OK",
      "hint":  "Rull for mer"
    },
    "cs_CZ":  {
      "title":  "Poznámky k verzi",
      "today":  "Dnes nezobrazovat",
      "ver":  "Nezobrazovat pro tuto verzi",
      "ok":  "OK",
      "hint":  "Posunutím zobrazíte více"
    },
    "hu_HU":  {
      "title":  "Kiadási megjegyzések",
      "today":  "Ma ne jelenjen meg",
      "ver":  "Ennél a verziónál ne jelenjen meg",
      "ok":  "OK",
      "hint":  "Görgessen tovább"
    },
    "ro_RO":  {
      "title":  "Note de versiune",
      "today":  "Nu afișa astăzi",
      "ver":  "Nu afișa pentru această versiune",
      "ok":  "OK",
      "hint":  "Derulează pentru mai mult"
    },
    "el_GR":  {
      "title":  "Σημειώσεις έκδοσης",
      "today":  "Να μην εμφανιστεί σήμερα",
      "ver":  "Να μην εμφανιστεί για αυτή την έκδοση",
      "ok":  "OK",
      "hint":  "Σύρετε για περισσότερα"
    },
    "bg_BG":  {
      "title":  "Бележки по версията",
      "today":  "Днес да не се показва",
      "ver":  "Да не се показва за тази версия",
      "ok":  "OK",
      "hint":  "Плъзнете за още"
    },
    "tr_TR":  {
      "title":  "Sürüm notları",
      "today":  "Bugün gösterme",
      "ver":  "Bu sürüm için gösterme",
      "ok":  "Tamam",
      "hint":  "Daha fazlası için kaydırın"
    },
    "id_ID":  {
      "title":  "Catatan rilis",
      "today":  "Jangan tampilkan hari ini",
      "ver":  "Jangan tampilkan untuk versi ini",
      "ok":  "OK",
      "hint":  "Geser untuk melihat lagi"
    },
    "vi_VN":  {
      "title":  "Ghi chú phát hành",
      "today":  "Hôm nay không hiển thị",
      "ver":  "Không hiển thị cho bản này",
      "ok":  "OK",
      "hint":  "Kéo để xem thêm"
    },
    "th_TH":  {
      "title":  "บันทึกการอัปเดต",
      "today":  "ไม่แสดงวันนี้",
      "ver":  "ไม่แสดงสำหรับเวอร์ชันนี้",
      "ok":  "ตกลง",
      "hint":  "เลื่อนเพื่อดูเพิ่ม"
    },
    "hi_IN":  {
      "title":  "रिलीज़ नोट्स",
      "today":  "आज न दिखाएँ",
      "ver":  "इस संस्करण के लिए न दिखाएँ",
      "ok":  "ठीक",
      "hint":  "और देखने के लिए स्क्रॉल करें"
    },
    "ar_SA":  {
      "title":  "ملاحظات الإصدار",
      "today":  "عدم العرض اليوم",
      "ver":  "عدم العرض لهذا الإصدار",
      "ok":  "حسنًا",
      "hint":  "اسحب لرؤية المزيد"
    },
    "he_IL":  {
      "title":  "הערות גרסה",
      "today":  "לא להציג היום",
      "ver":  "לא להציג עבור גרסה זו",
      "ok":  "אישור",
      "hint":  "גללו לעוד"
    }
  };


  /* 朗读按钮文案（33 种语言）：[朗读, 停止, 合成中, 音色] (Read-aloud button copy (33 languages): [read, stop, synthesising, voice]) */
  var LBL = {
    zh_CN: ['朗读', '停止', '合成中', '音色'], zh_TW: ['朗讀', '停止', '合成中', '音色'],
    en_US: ['Read aloud', 'Stop', 'Synthesizing', 'Voice'], en_GB: ['Read aloud', 'Stop', 'Synthesising', 'Voice'],
    ja_JP: ['読み上げ', '停止', '合成中', '音色'], ko_KR: ['읽어주기', '중지', '합성 중', '음색'],
    fr_FR: ['Lire', 'Arrêter', 'Synthèse', 'Voix'], de_DE: ['Vorlesen', 'Stopp', 'Synthese', 'Stimme'],
    es_ES: ['Leer', 'Detener', 'Sintetizando', 'Voz'], es_MX: ['Leer', 'Detener', 'Sintetizando', 'Voz'],
    pt_BR: ['Ler', 'Parar', 'Sintetizando', 'Voz'], pt_PT: ['Ler', 'Parar', 'A sintetizar', 'Voz'],
    ru_RU: ['Читать', 'Стоп', 'Синтез', 'Голос'], it_IT: ['Leggi', 'Stop', 'Sintesi', 'Voce'],
    pl_PL: ['Czytaj', 'Stop', 'Synteza', 'Głos'], tr_TR: ['Oku', 'Durdur', 'Sentez', 'Ses'],
    nl_NL: ['Voorlezen', 'Stop', 'Synthese', 'Stem'], sv_SE: ['Läs upp', 'Stopp', 'Syntes', 'Röst'],
    da_DK: ['Læs op', 'Stop', 'Syntese', 'Stemme'], nb_NO: ['Les opp', 'Stopp', 'Syntese', 'Stemme'],
    fi_FI: ['Lue', 'Stop', 'Synteesi', 'Ääni'], cs_CZ: ['Číst', 'Stop', 'Syntéza', 'Hlas'],
    hu_HU: ['Felolvasás', 'Stop', 'Szintézis', 'Hang'], ro_RO: ['Citește', 'Stop', 'Sinteză', 'Voce'],
    bg_BG: ['Чети', 'Стоп', 'Синтез', 'Глас'], el_GR: ['Ανάγνωση', 'Διακοπή', 'Σύνθεση', 'Φωνή'],
    uk_UA: ['Читати', 'Стоп', 'Синтез', 'Голос'], id_ID: ['Bacakan', 'Berhenti', 'Sintesis', 'Suara'],
    vi_VN: ['Đọc', 'Dừng', 'Đang tổng hợp', 'Giọng'], th_TH: ['อ่านออกเสียง', 'หยุด', 'กำลังสังเคราะห์', 'เสียง'],
    ar_SA: ['قراءة', 'إيقاف', 'جارٍ التوليد', 'الصوت'], he_IL: ['הקראה', 'עצור', 'סינתזה', 'קול'],
    hi_IN: ['पढ़ें', 'रोकें', 'संश्लेषण', 'आवाज़']
  };

  // 统一走 js/lang-resolve.js：设置里是 'auto'（跟随系统）时它会给回真实语言， (Always through js/lang-resolve.js: with 'auto' (follow system) in settings it returns the real language,)
  // 不会像以前那样把 'auto' 当语言码、最后一个都认不出来就掉到 en_US。 (instead of treating 'auto' as a language code and falling through to en_US as before.)
  function locale() {
    var l = '';
    try {
      if (window.MCT_LANG && window.MCT_LANG.resolved) l = window.MCT_LANG.resolved();
    } catch (e) { }
    if (!l) {
      try {
        l = String((window.MCBE_LANG && window.MCBE_LANG.current) ||
          localStorage.getItem('mcbeLang') || navigator.language || 'zh_CN').replace('-', '_');
      } catch (e) { l = 'zh_CN'; }
    }
    if (l !== 'auto' && UI[l]) return l;
    var keys = Object.keys(UI);
    var base = String(l).toLowerCase().split('_')[0];
    for (var i = 0; i < keys.length; i++) if (keys[i].toLowerCase().split('_')[0] === base) return keys[i];
    return 'zh_CN';
  }

  function pack() {
    var all = window.MCT_UL_DATA || {};
    var byVer = all[VER] || {};
    var L = locale();
    return byVer[L] || byVer.en_US || byVer[Object.keys(byVer)[0]] || null;
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function shouldShow() {
    try {
      if (localStorage.getItem(K_SKIP) === VER) return false;
      if (localStorage.getItem(K_DAY) === today()) return false;
    } catch (e) { }
    return true;
  }

  var closed = false;

  function show(force) {
    if (!force && !shouldShow()) return;
    if (document.getElementById('mctUl')) return;
    var p = pack();
    if (!p || !p.items || !p.items.length) return;

    var L = locale();
    lastBuilt = L;
    var t = UI[L] || UI.en_US;

    var wrap = document.createElement('div');
    wrap.id = 'mctUl';
    wrap.innerHTML =
      '<style>' +
      '#mctUl{position:fixed;inset:0;z-index:9990;background:rgba(6,9,18,.72);display:flex;align-items:center;' +
      'justify-content:center;padding:16px;font-family:inherit;opacity:0;transition:opacity .18s}' +
      '#mctUl.on{opacity:1}' +
      '#mctUl .ulcard{width:100%;max-width:470px;max-height:86vh;display:flex;flex-direction:column;' +
      'background:linear-gradient(180deg,var(--panel,#161d2e),var(--bg2,#121826));border:1px solid rgba(130,155,210,.22);' +
      'border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.55);overflow:hidden;color:var(--fg,#e7ecf8);' +
      'transform:translateY(10px);transition:transform .18s}' +
      '#mctUl.on .ulcard{transform:none}' +
      '#mctUl .ultop{display:flex;align-items:center;gap:8px;padding:16px 18px 8px;flex:0 0 auto}' +
      '#mctUl .ultop h2{margin:0;font-size:16px;font-weight:700;letter-spacing:.02em}' +
      '#mctUl .ullen{border:1px solid rgba(31,194,172,.45);background:rgba(31,194,172,.12);color:var(--dir,#b7cdff);' +
      'font:600 12px/1 inherit;font-family:inherit;border-radius:999px;padding:6px 11px;cursor:pointer;' +
      'white-space:nowrap;-webkit-tap-highlight-color:transparent}' +
      '#mctUl .ullen.on{background:rgba(255,86,86,.16);border-color:rgba(255,110,110,.5);color:var(--errtx,#ffc2c2)}' +
      '#mctUl .ulstat{font:11px/1.5 ui-monospace,Menlo,monospace;color:var(--sub,#8fa0c2);' +
      'margin:0 0 8px;padding:6px 9px;border-radius:8px;background:rgba(31,194,172,.07);' +
      'border:1px solid rgba(31,194,172,.18);visibility:hidden;word-break:break-all}' +
      '#mctUl .ulstat.on{visibility:visible}' +
      '#mctUl .ulver{margin-left:auto;font:600 12px/1 ui-monospace,Menlo,monospace;color:var(--sub,#9aa6c4);' +
      'border:1px solid rgba(120,140,190,.35);border-radius:999px;padding:5px 10px;white-space:nowrap}' +
      '#mctUl .ulhint{flex:0 0 auto;padding:0 18px 6px;font-size:11.5px;color:var(--muted,#71809f);display:none}' +
      '#mctUl.scroll .ulhint{display:block}' +
      '#mctUl .ulbody{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;' +
      'padding:2px 18px 18px;flex:1 1 auto;touch-action:pan-y}' +
      '#mctUl .ulhead{margin:6px 0 12px;font-size:13.5px;line-height:1.65;color:var(--fg2,#b9c4dc)}' +
      '#mctUl .ulitem{padding:10px 0;border-top:1px solid rgba(130,155,210,.12)}' +
      '#mctUl .ulitem:first-of-type{border-top:0}' +
      '#mctUl .ulitem b{display:block;font-size:13.5px;color:var(--fg,#eef2fb);margin-bottom:4px;font-weight:600}' +
      '#mctUl .ulitem span{display:block;font-size:12.8px;line-height:1.7;color:var(--fg2,#a9b5cf)}' +
      '#mctUl .ulfoot{flex:0 0 auto;padding:10px 18px 16px;border-top:1px solid rgba(130,155,210,.14);' +
      'background:var(--bg2,#121826);box-shadow:0 -10px 18px -10px rgba(0,0,0,.55)}' +
      '#mctUl .ulopts{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}' +
      '#mctUl .uldia{display:flex;align-items:center;gap:8px;margin:0 0 10px;position:relative}' +
      '#mctUl .uldia:after{content:"\\25BE";position:absolute;right:13px;bottom:9px;color:var(--sub,#8fa0c2);font-size:10px;pointer-events:none}' +
      '#mctUl .uldia label{font-size:12px;color:var(--sub,#8fa0c2);white-space:nowrap}' +
      '#mctUl .uldia select{flex:1 1 auto;min-width:0;font-family:inherit;font-size:12.5px;color:var(--fg,#dbe5ff);' +
      'background:var(--code,#1b2337);border:1px solid rgba(130,155,210,.3);border-radius:9px;padding:7px 9px;' +
      'outline:none;-webkit-appearance:none;appearance:none}' +
      '#mctUl .uldia select:focus{border-color:rgba(31,194,172,.65)}' +
      '#mctUl .uldia.hide{display:none}' +
      '#mctUl .ulopt{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--sub,#9fabc6);' +
      'border:1px solid rgba(130,155,210,.2);border-radius:999px;padding:6px 11px;cursor:pointer;' +
      '-webkit-tap-highlight-color:transparent;user-select:none}' +
      '#mctUl .ulopt.on{color:var(--codetx,#cfe0ff);border-color:rgba(31,194,172,.6);background:rgba(31,194,172,.16)}' +
      '#mctUl .ulopt i{width:12px;height:12px;border-radius:4px;border:1px solid currentColor;display:block;' +
      'position:relative;flex:0 0 auto}' +
      '#mctUl .ulopt.on i:after{content:"";position:absolute;inset:2px;background:currentColor;border-radius:2px}' +
      '#mctUl .ulok{width:100%;border:0;border-radius:12px;padding:13px;font-size:14.5px;font-weight:600;' +
      'color:#fff;background:linear-gradient(180deg,var(--primary,#4b7dff),var(--primary,#3563e6));cursor:pointer;' +
      '-webkit-tap-highlight-color:transparent;font-family:inherit}' +
      '#mctUl .ulok:active{transform:translateY(1px)}' +
      '@media(max-width:520px){#mctUl .uldia label{font-size:11.5px}' +
      '#mctUl .uldia{margin:-2px 0 8px}#mctUl .ulfoot{padding:8px 14px 12px}' +
      '#mctUl .ulopts{margin-bottom:9px}#mctUl .ulstat{margin-bottom:6px}}' +
      '@media(max-height:520px){#mctUl .ulbody{max-height:34vh}}' +
      '</style>' +
      '<div class="ulcard" role="dialog" aria-modal="true" aria-label="' + t.title + '">' +
      '<div class="ultop"><h2>' + t.title + '</h2>' +
      '<button class="ullen" type="button">▶ ' + (LBL[L] || LBL.en_US)[0] + '</button>' +
      '<span class="ulver">' + VER + '</span></div>' +
      '<div class="ulhint">↕ ' + t.hint + '</div>' +
      '<div class="ulbody">' +
      (p.head && p.head.length ? '<p class="ulhead">' + p.head.join(' ') + '</p>' : '') +
      p.items.map(function (it) {
        return '<div class="ulitem"><b>' + it[0] + '</b><span>' + it[1] + '</span></div>';
      }).join('') +
      '</div>' +
      '<div class="ulfoot">' +
      '<div class="ulstat"></div>' +
      '<div class="uldia"><label>' + ({zh_TW:'發音引擎',zh_CN:'发音引擎',ja_JP:'読み上げエンジン',ko_KR:'음성 엔진'}[L] || 'Engine') + '</label><select class="uleng"></select></div>' +
      '<div class="uldia"><label>' + ({zh_TW:'朗讀方言',zh_CN:'朗读方言',ja_JP:'読み上げの方言',ko_KR:'음성 방언'}[L] || 'Dialect') + '</label><select></select></div>' +
      '<div class="uldia"><label>' + ({zh_TW:'語速',zh_CN:'语速',ja_JP:'話す速さ',ko_KR:'말 속도'}[L] || 'Speed') + '</label><select class="ulspd"></select></div>' +
      '<div class="ulopts">' +
      '<div class="ulopt" data-k="day"><i></i>' + t.today + '</div>' +
      '<div class="ulopt" data-k="ver"><i></i>' + t.ver + '</div>' +
      '</div>' +
      '<button class="ulok" type="button">' + t.ok + '</button>' +
      '</div></div>';

    document.body.appendChild(wrap);
    requestAnimationFrame(function () { wrap.classList.add('on'); });

    var body = wrap.querySelector('.ulbody');
    setTimeout(function () {
      if (body.scrollHeight > body.clientHeight + 4) wrap.classList.add('scroll');
    }, 60);

    var optDay = wrap.querySelector('[data-k="day"]');
    var optVer = wrap.querySelector('[data-k="ver"]');

    function toggle(el, key) {
      var on = el.classList.toggle('on');
      try {
        if (key === 'day') { on ? localStorage.setItem(K_DAY, today()) : localStorage.removeItem(K_DAY); }
        else { on ? localStorage.setItem(K_SKIP, VER) : localStorage.removeItem(K_SKIP); }
      } catch (e) { }
    }
    optDay.addEventListener('click', function () { toggle(optDay, 'day'); });
    optVer.addEventListener('click', function () { toggle(optVer, 'ver'); });


    /* ---------- 现场合成朗读（无内置音频，全部由 JS 算出来） ---------- (---------- live speech synthesis (no bundled audio; everything computed in JS) ----------) */
    var lbl = LBL[L] || LBL.en_US;
    var btn = wrap.querySelector('.ullen');
    var stat = wrap.querySelector('.ulstat');
    var playing = false;

    /* ---------- 发音引擎：默认自动（有系统语音包就用系统语音，清楚得多） ---------- (---------- engine: auto by default (use the system voice pack when present, far clearer) ----------) */
    var engSel = wrap.querySelector('.uleng');
    if (engSel && window.MCTTS && window.MCTTS.engine) {
      var ENG = ({
        zh_CN: [['auto', '自动（推荐：优先系统语音）'], ['system', '系统语音包'], ['synth', '自研合成（纯离线）']],
        zh_TW: [['auto', '自動（推薦：優先系統語音）'], ['system', '系統語音包'], ['synth', '自研合成（純離線）']],
        ja_JP: [['auto', '自動（推奨：システム音声を優先）'], ['system', 'システム音声'], ['synth', '内蔵合成（オフライン）']],
        ko_KR: [['auto', '자동 (시스템 음성 우선)'], ['system', '시스템 음성'], ['synth', '내장 합성 (오프라인)']]
      }[L] || [['auto', 'Auto (prefer system voice)'], ['system', 'System voice'], ['synth', 'Built-in synth']]);
      ENG.forEach(function (x) {
        var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; engSel.appendChild(o);
      });
      engSel.value = window.MCTTS.engine();
      /* 本机有没有这门语言的语音包：有就标注出来，没有也不禁用（自动模式会自己回退） (Whether this machine has a voice pack for the language: annotate it, but do not disable without it (auto falls back)) */
      try {
        if (window.MCTTS.systemReady(L)) {
          var vn = window.MCTTS.systemVoiceName(L);
          engSel.options[2].textContent = ({ zh_CN: '系统语音包', zh_TW: '系統語音包', ja_JP: 'システム音声', ko_KR: '시스템 음성' }[L] || 'System voice') + (vn ? '（' + vn + '）' : '');
        }
      } catch (e) { }
      engSel.addEventListener('change', function () {
        try { window.MCTTS.setEngine(engSel.value); } catch (e) { }
        try { window.MCTTS.stop(); } catch (e) { }
        idle(); setStat('');
      });
    }

    /* ---------- 方言：默认普通话；只有中文日志、且系统里确实装了方言数据时才显示 ---------- (---------- dialects: Mandarin by default; shown only for Chinese logs and when the system really has dialect data ----------) */
    var DIA = window.MCTTS_DIA;
    /* 注意：脚注里有两行 .uldia —— 第 0 行是「发音引擎」，第 1 行才是方言。 (Note: the footnote has two .uldia rows -- row 0 is the engine, row 1 is the dialect.)
       以前写 querySelector('.uldia') 取到的是第一行，方言选项会被塞进引擎下拉里。（querySelector('.uldia') used to hit the first row, so the dialect options ended up inside the engine dropdown.） */
    var diaRows = wrap.querySelectorAll('.uldia');
    var diaRow = diaRows.length > 1 ? diaRows[1] : null;
    var diaSel = diaRow ? diaRow.querySelector('select') : null;

    /* 语速下拉：改完立刻清缓存，下次点朗读就是新速度 (Speed dropdown: the cache is cleared immediately, so the next read uses the new speed) */
    var spdSel = wrap.querySelector('.ulspd');
    if (spdSel && window.MCTTS && window.MCTTS.setSpeed) {
      var SPD = ({
        zh_CN: [['1.60', '慢'], ['1.28', '稍慢'], ['1.00', '正常'], ['0.85', '快']],
        zh_TW: [['1.60', '慢'], ['1.28', '稍慢'], ['1.00', '正常'], ['0.85', '快']],
        ja_JP: [['1.60', 'ゆっくり'], ['1.28', '少しゆっくり'], ['1.00', 'ふつう'], ['0.85', 'はやい']],
        ko_KR: [['1.60', '느리게'], ['1.28', '조금 느리게'], ['1.00', '보통'], ['0.85', '빠르게']]
      }[L] || [['1.60', 'Slow'], ['1.28', 'Slightly slow'], ['1.00', 'Normal'], ['0.85', 'Fast']]);
      SPD.forEach(function (x) {
        var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; spdSel.appendChild(o);
      });
      spdSel.value = String(window.MCTTS.speed ? window.MCTTS.speed() : 1.28);
      spdSel.addEventListener('change', function () {
        try { window.MCTTS.setSpeed(parseFloat(spdSel.value)); } catch (e) { }
      });
    }

    var diaZ = L === 'zh_TW';
    var diaNote = diaZ
      ? { yue: '粵語', sc: '四川話', hn: '河南話', db: '東北話', sx: '陝西話' }
      : { yue: '粤语', sc: '四川话', hn: '河南话', db: '东北话', sx: '陕西话' };
    var diaT = { none: '標準普通話（預設）', yue: '粵語（廣州話）', sc: '四川話', hn: '河南話', db: '東北話', sx: '陝西話' };
    function diaName() {
      return (DIA && DIA.get && DIA.get() !== 'none') ? (diaNote[DIA.get()] || '') : '';
    }
    if (diaRow && diaSel && DIA && DIA.LIST && /^zh/.test(L)) {
      DIA.LIST.forEach(function (it) {
        var o = document.createElement('option');
        o.value = it.id;
        o.textContent = diaZ && diaT[it.id] ? diaT[it.id]
          : (it.id === 'none' ? '普通话（默认，不启用方言）' : it.label);
        diaSel.appendChild(o);
      });
      diaSel.value = DIA.get();
      diaSel.addEventListener('change', function () {
        if (!DIA.set(diaSel.value)) return;
        // 换方言时立刻停掉旧声音，避免「点了粤语还在放普通话」 (Switching dialect stops the old voice at once so "clicked Cantonese and still hearing Mandarin" cannot happen)
        try { window.MCTTS.stop(); } catch (e) { }
        idle(); setStat('');
      });
    } else if (diaRow) {
      diaRow.classList.add('hide');
    }

    function speakText() {
      var txt = (p.head && p.head.length ? p.head.join(' ') + '。' : '') +
        p.items.map(function (it) { return it[0] + '。' + it[1]; }).join(' ');
      return txt;
    }
    function setStat(s) { stat.textContent = s; stat.classList.toggle('on', !!s); }
    function idle() {
      playing = false;
      btn.classList.remove('on');
      btn.textContent = '▶ ' + lbl[0];
    }
    function fmt(x) { return (Math.round(x * 10) / 10).toFixed(1); }

    btn.addEventListener('click', function () {
      if (playing) { try { window.MCTTS.stop(); } catch (e) { } idle(); setStat(''); return; }
      if (!window.MCTTS || !window.MCTTS.ready()) { btn.textContent = '✕'; setStat(lbl[3] + ': N/A'); return; }
      var text = speakText();
      if (!text) return;
      btn.textContent = '… ' + lbl[2];
      btn.classList.add('on');
      playing = true;
      var vi = window.MCTTS.voiceInfo();
      setTimeout(function () {
        var r = window.MCTTS.speak(text, L, function (state, d) {
          if (state === 'play') {
            btn.textContent = '■ ' + lbl[1];
            var engTag = d.engine === 'system' ? ('系统语音' + (d.vox ? ' ' + d.vox : '')) : vi.id;
            var segTag = (d.seg && d.segs) ? ('第 ' + d.seg + '/' + d.segs + ' 句 · ') : '';
            setStat(lbl[3] + ' ' + segTag + engTag + (diaName() ? ' · ' + diaName() : '') + ' · ' + fmt(d.dur) + 's' + (d.gen ? ' · ' + d.gen + 'ms' : ''));
          } else if (state === 'progress') {
            var seg2 = (d.seg && d.segs) ? ('第 ' + d.seg + '/' + d.segs + ' 句 · ') : '';
            setStat(lbl[3] + ' ' + seg2 + (window.MCTTS && window.MCTTS.engine && window.MCTTS.engine() !== 'synth' && window.MCTTS.systemReady(L) ? '系统语音' : vi.id) +
              (diaName() ? ' · ' + diaName() : '') + ' · ' + fmt(d.at) + '/' + fmt(d.dur) + 's');
          } else if (state === 'end' || state === 'stop') {
            idle(); setStat('');
          } else if (state === 'error') {
            idle(); setStat('✕ ' + (d && d.message ? d.message : ''));
          }
        });
        if (!r) { idle(); setStat(''); }
      }, 40);
    });

    function close() {
      if (closed) return;
      closed = true;
      try { if (window.MCTTS) window.MCTTS.stop(); } catch (e) { }
      wrap.classList.remove('on');
      setTimeout(function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 190);
    }
    wrap.querySelector('.ulok').addEventListener('click', close);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  }

  // 跟随系统时，系统语言或界面语言一变，已经弹出的日志要当场换过来 (When following the system, a change of system or UI language must switch an open log on the spot)
  var lastBuilt = null;
  function refreshLang() {
    var L = locale();
    if (L === lastBuilt) return;
    lastBuilt = L;
    var old = document.getElementById('mctUl');
    if (!old) return;
    try { if (window.MCTTS) window.MCTTS.stop(); } catch (e) { }
    if (old.parentNode) old.parentNode.removeChild(old);
    closed = false;
    show(true);
  }
  try { window.addEventListener('mctlangchange', function () { try { refreshLang(); } catch (e) { } }); } catch (e) { }

  window.mctShowUpdateLog = function () { closed = false; show(true); };
  window.mctShowChangelog = window.mctShowUpdateLog;   // 旧接口兼容 (Old interface compatibility)

  function boot() {
    if (window.top !== window.self) return;
    if (/[?&]embed=1/.test(location.search)) return;
    var run = function () { try { show(false); } catch (e) { } };
    setTimeout(run, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
