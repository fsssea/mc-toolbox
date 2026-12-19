/* 原版物品图标 —— 不内置贴图，运行时从官方资源包的开源镜像按需拉取 (Vanilla item icons -- no bundled textures, pulled on demand at runtime from the open-source mirror of the official resource pack)
 * ------------------------------------------------------------------
 * 现场反馈：只挂一个 jsDelivr 域名时，国内经常整批加载失败，几十个图标全成占位（Field report: with only one jsDelivr domain, whole batches often failed to load in China and dozens of icons became placeholders.）
 *
 * 这版的做法（This version works like this:）
 *   1. 多个镜像轮着试（国内镜像排前面），某张图在某个源上失败就把这个源标记为不可用，后面所有图直接跳过它，不会每张都白试一遍（several mirrors are tried in turn, China mirrors first; when an image fails on a source, that source is marked unusable and every later image skips it, so nothing is retried for each image.）
 *   2. 用 <img> 直连而不是 fetch —— file:// 页面里 fetch 跨域会被拦，img 不受这个限制，安卓 WebView 和桌面都稳（use <img> directly instead of fetch -- fetch is blocked by CORS from the page, while <img> is not restricted that way and works in both the Android WebView and desktop.）
 *   3. 全部源都失败才退回首字占位，并在列表上方说明"图源连不上"，不假装正常（only when every source fails does the first-character placeholder appear, with a note above the list that the image sources are unreachable, never pretending all is well.）
 * 本地不放任何 PNG，只有浏览器自己的 HTTP 缓存，符合"不内置贴图"（No PNG is stored locally; only the browser's own HTTP cache, which matches "no bundled textures".）
 */
(function () {
  'use strict';
  if (window.MCTIcon && window.MCTIcon.__v3) return;

  var VER = '1.21';
  var GH = 'InventivetalentDev/minecraft-assets';
  var P = 'assets/minecraft/textures/';

  /* 国内镜像优先，GitHub 直连兜底 (China mirrors first, direct GitHub as the last resort) */
  var SOURCES = [
    { id: 'jsd-cn', name: '国内镜像', base: 'https://jsd.onmicrosoft.cn/gh/' + GH + '@' + VER + '/' + P },
    { id: 'jsd-mirror', name: '国内镜像2', base: 'https://cdn.jsdmirror.com/gh/' + GH + '@' + VER + '/' + P },
    { id: 'jsdelivr', name: 'jsDelivr', base: 'https://cdn.jsdelivr.net/gh/' + GH + '@' + VER + '/' + P },
    { id: 'fastly', name: 'jsDelivr Fastly', base: 'https://fastly.jsdelivr.net/gh/' + GH + '@' + VER + '/' + P },
    { id: 'gcore', name: 'jsDelivr Gcore', base: 'https://gcore.jsdelivr.net/gh/' + GH + '@' + VER + '/' + P },
    { id: 'ghproxy', name: 'GitHub 代理', base: 'https://gh-proxy.com/https://raw.githubusercontent.com/' + GH + '/' + VER + '/' + P },
    { id: 'github', name: 'GitHub 直连', base: 'https://raw.githubusercontent.com/' + GH + '/' + VER + '/' + P }
  ];

  /* 英文名对不上资源 id 的 (Where the English name does not match the resource id) */
  var OVER = {
    'Turtle Shell': 'turtle_helmet',
    'Leather Armor': 'leather_chestplate',
    'Chainmail Armor': 'chainmail_chestplate',
    'Iron Armor': 'iron_chestplate',
    'Golden Armor': 'golden_chestplate',
    'Diamond Armor': 'diamond_chestplate',
    'Netherite Armor': 'netherite_chestplate',
    'Shield': 'entity/shield_base',
    'Crossbow': 'crossbow_standby',
    'Enchanted Golden Apple': 'golden_apple',
    'Clownfish': 'tropical_fish',
    'Steak': 'cooked_beef',
    'Raw Beef': 'beef',
    'Raw Porkchop': 'porkchop',
    'Raw Chicken': 'chicken',
    'Raw Mutton': 'mutton',
    'Raw Rabbit': 'rabbit',
    'Raw Cod': 'cod',
    'Raw Salmon': 'salmon',
    'Mushroom Stew': 'mushroom_stew',
    'Rabbit Stew': 'rabbit_stew',
    'Beetroot Soup': 'beetroot_soup',
    'Suspicious Stew': 'suspicious_stew'
  };

  function idOf(en) {
    if (!en) return '';
    if (OVER[en]) return OVER[en];
    return String(en).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  }

  function url(id, si) {
    if (!id) return '';
    var s = SOURCES[si || 0] || SOURCES[0];
    if (id.indexOf('/') >= 0) return s.base + id + '.png';
    return s.base + 'item/' + id + '.png';
  }

  /* ---------------- 源状态：死了的源全局记下来 ---------------- (---------------- source state: dead sources recorded globally ----------------) */
  var dead = {};
  var cur = 0;                /* 当前首选源 (The current preferred source) */
  var okSrc = -1;             /* 第一个成功的源，优先复用 (The first source that succeeded, reused first) */

  function nextAlive(from) {
    var i = Math.max(0, from || 0);
    for (; i < SOURCES.length; i++) {
      if (!dead[i]) return i;
    }
    return -1;
  }

  function liveNames() {
    var out = [];
    for (var i = 0; i < SOURCES.length; i++) if (!dead[i]) out.push(SOURCES[i].name);
    return out;
  }

  function warn() {
    try {
      if (document.querySelector('.iconwarn')) return;
      var host = document.getElementById('list');
      if (!host || !host.parentNode) return;
      var bar = document.createElement('div');
      bar.className = 'iconwarn';
      bar.textContent = '图标要联网从官方资源仓库拉取，当前网络一个图源都连不上。文字内容不受影响，换网络后重新打开就会恢复。';
      host.parentNode.insertBefore(bar, host);
    } catch (e) { }
  }

  /* ---------------- 并发控制 ---------------- (---------------- concurrency control ----------------) */
  var queue = [], running = 0, MAX = 8;
  function pump() {
    while (running < MAX && queue.length) {
      var job = queue.shift();
      running++;
      job(function () { running--; pump(); });
    }
  }
  function enqueue(fn) { queue.push(fn); pump(); }

  function miss(img) {
    try {
      img.style.display = 'none';
      img.removeAttribute('data-pending');
      var box = img.parentNode;
      if (box && !box.querySelector('.ico-miss')) {
        var s = document.createElement('i');
        s.className = 'ico-miss';
        s.textContent = img.getAttribute('data-ch') || '?';
        box.appendChild(s);
      }
    } catch (e) { }
  }

  function done(img) {
    img.removeAttribute('data-pending');
    if (img.parentNode) img.parentNode.className = 'ico has-icon';
  }

  /* 依次尝试各个源，失败就把这个源标记为不可用 (Try each source in turn and mark a source unusable once it fails) */
  function trySrc(img, id, startAt, finish) {
    var i = startAt;
    function go() {
      if (i < 0 || i >= SOURCES.length) { warn(); miss(img); if (finish) finish(); return; }
      var settled = false;
      img.onload = function () {
        if (settled) return;
        settled = true;
        okSrc = i; cur = i;
        done(img);
        if (finish) finish();
      };
      img.onerror = function () {
        if (settled) return;
        settled = true;
        dead[i] = true;
        if (okSrc === i) okSrc = -1;
        var nx = nextAlive(i + 1);
        if (nx < 0) nx = nextAlive(0);
        if (nx >= 0 && nx !== i) { i = nx; go(); return; }
        warn(); miss(img); if (finish) finish();
      };
      try { img.referrerPolicy = 'no-referrer'; } catch (e) { }
      img.src = url(id, i);
    }
    go();
  }

  function load(img) {
    var id = img.getAttribute('data-id');
    if (!id) return;
    enqueue(function (finish) {
      var start = okSrc >= 0 ? okSrc : nextAlive(cur);
      if (start < 0) { warn(); miss(img); finish(); return; }
      trySrc(img, id, start, finish);
    });
  }

  /* 渲染完调用一次：屏幕上先看见的先加载，下面的排后面 (Called once after rendering: what is visible on screen loads first, the rest queues behind) */
  function hydrate(root) {
    var box = root || document;
    var nodes = box.querySelectorAll ? box.querySelectorAll('img[data-id][data-pending]') : [];
    if (!nodes.length) return;
    var imgs = Array.prototype.slice.call(nodes);
    var vh = window.innerHeight || 800;
    var first = [], later = [];
    for (var i = 0; i < imgs.length; i++) {
      var vis = true;
      try {
        var r = imgs[i].getBoundingClientRect();
        vis = r.top < vh + 240 && r.bottom > -240;
      } catch (e) { }
      (vis ? first : later).push(imgs[i]);
    }
    var order = first.concat(later);
    for (var k = 0; k < order.length; k++) load(order[k]);
  }

  /* 生成图标盒子（src 由 hydrate 按可用源填） (Build the icon box (src filled by hydrate from available sources)) */
  function html(en, name) {
    var id = idOf(en);
    if (!id) return '';
    var ch = String(name || en || '?').charAt(0);
    return '<span class="ico">' +
      '<img data-id="' + id + '" data-pending="1" data-ch="' + ch + '" alt="" decoding="async">' +
      '</span>';
  }

  window.MCTIcon = {
    __v3: true,
    ver: VER,
    idOf: idOf,
    url: url,
    html: html,
    hydrate: hydrate,
    sources: SOURCES,
    state: function () {
      return { cur: cur, okSrc: okSrc, dead: Object.keys(dead).map(Number), live: liveNames() };
    },
    /* 兼容老调用 (Compatible with older callers) */
    fail: function (img) { miss(img); }
  };
})();