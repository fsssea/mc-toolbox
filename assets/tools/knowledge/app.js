/* 原版知识讲解专区 · 主题驱动 (Vanilla knowledge zone · topic driven)
 * 主题：指令知识 / 食物讲解，每个主题都有 Java 与基岩两套数据，顶部切版本，分类做筛选。（* Topics: command knowledge / food, each with Java and Bedrock data sets, a version switch at the top and category filters.）
 * 纯静态数据 + 前端搜索，不联网。（* Static data plus client-side search, no network.） */
(function () {
  'use strict';
  const $ = function (id) { return document.getElementById(id); };

  /* 主题定义：unit 用来拼「83 条指令」「44 种食物」 (Topic definition: unit builds "83 commands" and "44 foods") */
  const TOPICS = {
    cmd: { key: 'cmd', label: '指令知识', unit: '条指令', tip: '点一条指令展开，能看到完整语法、每个参数的意思和示例。语法块可以直接点复制。' },
    food: { key: 'food', label: '食物讲解', unit: '种食物', tip: '点一种食物展开，能看到饥饿值、饱和度、怎么拿到、吃下去有什么效果，以及要注意的坑。' },
    gear: { key: 'gear', label: '武器与装备', unit: '件装备', tip: '点一件武器或装备展开，能看到伤害、攻速、耐久、防护、修复材料、常用附魔和获取方式。数值按版本分开，Java 有攻速、基岩没有。' },
  };

  const DATA = {
    cmd: {
      java: { label: 'Java 版', rows: window.MCT_CMD_JAVA || [] },
      bedrock: { label: '基岩版', rows: window.MCT_CMD_BEDROCK || [] },
    },
    food: {
      java: { label: 'Java 版', rows: window.MCT_FOOD_JAVA || [] },
      bedrock: { label: '基岩版', rows: window.MCT_FOOD_BEDROCK || [] },
    },
    gear: {
      java: { label: 'Java 版', rows: window.MCT_GEAR_JAVA || [] },
      bedrock: { label: '基岩版', rows: window.MCT_GEAR_BEDROCK || [] },
    },
  };

  const state = { topic: 'cmd', ver: 'java', cat: '全部', q: '', open: new Set() };

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* 语法着色：/命令名 蓝色，<必填> 橙色，[可选] 灰色 (Syntax colouring: /command name in blue, <required> orange, [optional] grey) */
  function paint(syntax) {
    return esc(syntax)
      .replace(/^(\/[\w-]+)/, '<i class="c-name">$1</i>')
      .replace(/(&lt;[^&]*?&gt;)/g, '<i class="c-req">$1</i>')
      .replace(/(\[[^\]]*?\])/g, '<i class="c-opt">$1</i>');
  }

  /* ---------- 两种条目统一成同一形状 ---------- (---------- both entry kinds share one shape ----------) */
  function norm(item) {
    if (state.topic === 'gear') return item; /* 装备数据本身就是对象 (Equipment data is an object itself) */
    if (state.topic === 'food') {
      return {
        n: item[0], en: item[1], c: item[2], v: '',
        h: item[3], sat: item[4], src: item[5], eff: item[6], m: item[7],
      };
    }
    return item;
  }

  function rows() {
    const pack = DATA[state.topic][state.ver];
    return (pack && pack.rows ? pack.rows : []).map(norm);
  }

  function categories(list) {
    const seen = [];
    list.forEach(function (item) { if (seen.indexOf(item.c) < 0) seen.push(item.c); });
    return ['全部'].concat(seen);
  }

  function matches(item) {
    if (state.cat !== '全部' && item.c !== state.cat) return false;
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    let hay;
    if (state.topic === 'gear') {
      hay = [item.n, item.en, item.c, item.dmg, item.spd, item.dur, item.prot, item.rep, item.ench, item.src, item.m, String(item.dmg)];
    } else if (state.topic === 'food') {
      hay = [item.n, item.en, item.c, item.src, item.eff, item.m, String(item.h), String(item.sat)];
    } else {
      hay = [item.n, item.c, item.v, item.m || '', item.e || '']
        .concat(item.s || [])
        .concat((item.p || []).map(function (row) { return row[0] + ' ' + row[1]; }));
    }
    return hay.join(' ').toLowerCase().indexOf(q) >= 0;
  }

  /* 饥饿值画成小方块：一格 = 2 点，最多 10 格 (Hunger drawn as small blocks: one unit = 2 points, at most 10 units) */
  function hungerBar(points) {
    const total = 10;
    const on = Math.max(0, Math.min(total, Math.round((points || 0) / 2)));
    let html = '<span class="hbar">';
    for (let i = 0; i < total; i++) html += '<i class="' + (i < on ? 'on' : '') + '"></i>';
    return html + '</span>';
  }

  /* 原版图标：从官方资源包的开源镜像按需加载，本地不存图 (Vanilla icons: loaded on demand from the open-source mirror of the official resource pack; no images stored locally) */
  function icon(item) {
    if (!window.MCTIcon || state.topic === 'cmd') return '';
    return window.MCTIcon.html(item.en, item.n);
  }

  function cmdCard(item) {
    const key = state.topic + ':' + state.ver + ':' + item.n;
    const open = state.open.has(key);
    const first = (item.s && item.s[0]) || '';
    const body = open ? (
      '<div class="body">' +
        '<div class="label">语法</div>' +
        (item.s || []).map(function (line) {
          return '<div class="code"><code>' + paint(line) + '</code>' +
            '<button class="copy" type="button" data-copy="' + esc(line) + '">复制</button></div>';
        }).join('') +
        (item.p && item.p.length ? (
          '<div class="label">参数</div>' +
          '<div class="params">' + item.p.map(function (row) {
            return '<div class="prow"><code>' + esc(row[0]) + '</code><span>' + esc(row[1]) + '</span></div>';
          }).join('') + '</div>'
        ) : '') +
        (item.e ? '<div class="label">示例</div><div class="code ex"><code>' + paint(item.e) + '</code>' +
          '<button class="copy" type="button" data-copy="' + esc(item.e) + '">复制</button></div>' : '') +
        (item.m ? '<div class="note">' + esc(item.m) + '</div>' : '') +
      '</div>'
    ) : ('<div class="peek"><code>' + paint(first) + '</code></div>');
    return '<div class="card' + (open ? ' open' : '') + '" data-key="' + esc(key) + '">' +
      '<div class="head">' +
        '<div class="title"><b>/' + esc(item.n) + '</b>' +
          '<span class="pill">' + esc(item.c) + '</span>' +
          '<span class="ver-tag">' + esc(item.v || '') + '</span></div>' +
        '<span class="arrow">' + (open ? '收起' : '展开') + '</span>' +
      '</div>' + body + '</div>';
  }

  function foodCard(item) {
    const key = state.topic + ':' + state.ver + ':' + item.n;
    const open = state.open.has(key);
    const body = open ? (
      '<div class="body">' +
        '<div class="label">数值</div>' +
        '<div class="fstats">' +
          '<div class="fstat"><span>饥饿值</span><b>+' + item.h + '</b><em>（' + (item.h / 2) + ' 格）</em>' + hungerBar(item.h) + '</div>' +
          '<div class="fstat"><span>饱和度</span><b>+' + item.sat + '</b><em>饥饿条上的金边</em></div>' +
          '<div class="fstat"><span>效果</span><b class="eff">' + esc(item.eff || '无') + '</b></div>' +
        '</div>' +
        '<div class="label">怎么拿到</div><div class="src">' + esc(item.src) + '</div>' +
        '<div class="label">讲解</div><div class="note">' + esc(item.m) + '</div>' +
      '</div>'
    ) : (
      '<div class="peek fpeek">' +
        '<span class="fmeta">饥饿 +' + item.h + '</span>' +
        '<span class="fmeta">饱和 ' + item.sat + '</span>' +
        '<span class="fsrc">' + esc(item.src) + '</span>' +
      '</div>'
    );
    return '<div class="card food' + (open ? ' open' : '') + '" data-key="' + esc(key) + '">' +
      '<div class="head">' +
        '<div class="title">' + icon(item) + '<b>' + esc(item.n) + '</b>' +
          '<span class="pill">' + esc(item.c) + '</span>' +
          '<span class="en">' + esc(item.en || '') + '</span></div>' +
        '<span class="arrow">' + (open ? '收起' : '展开') + '</span>' +
      '</div>' + body + '</div>';
  }

  /* 武器与装备卡片：收起看关键数值，展开看全表 + 附魔 + 讲解 (Weapon and equipment cards: collapsed shows key stats, expanded shows the whole table plus enchantments and notes) */
  function gearCard(item) {
    const key = state.topic + ':' + state.ver + ':' + item.n;
    const open = state.open.has(key);
    const stat = function (name, val) {
      if (val == null || val === '' || val === '—') return '';
      return '<div class="gstat"><span>' + name + '</span><b>' + esc(val) + '</b></div>';
    };
    const peekBits = [];
    if (item.dmg) peekBits.push('<span class="gmeta dmg">伤害 ' + esc(item.dmg) + '</span>');
    if (item.prot && !item.dmg) peekBits.push('<span class="gmeta prot">防护 ' + esc(String(item.prot).split('（')[0]) + '</span>');
    if (item.dur) peekBits.push('<span class="gmeta">耐久 ' + esc(item.dur) + '</span>');
    const body = open ? (
      '<div class="body">' +
        '<div class="label">数值</div>' +
        '<div class="gstats">' +
          stat('攻击伤害', item.dmg) + stat('攻击速度', item.spd) +
          stat('耐久', item.dur) + stat('防护', item.prot) + stat('修复材料', item.rep) +
        '</div>' +
        (item.ench ? '<div class="label">常用附魔</div><div class="ench">' + esc(item.ench) + '</div>' : '') +
        '<div class="label">怎么拿到</div><div class="src">' + esc(item.src) + '</div>' +
        '<div class="label">讲解</div><div class="note">' + esc(item.m) + '</div>' +
      '</div>'
    ) : (
      '<div class="peek gpeek">' + peekBits.join('') +
        '<span class="gsrc">' + esc(item.src) + '</span>' +
      '</div>'
    );
    return '<div class="card gear' + (open ? ' open' : '') + '" data-key="' + esc(key) + '">' +
      '<div class="head">' +
        '<div class="title">' + icon(item) + '<b>' + esc(item.n) + '</b>' +
          '<span class="pill">' + esc(item.c) + '</span>' +
          '<span class="en">' + esc(item.en || '') + '</span></div>' +
        '<span class="arrow">' + (open ? '收起' : '展开') + '</span>' +
      '</div>' + body + '</div>';
  }

  function card(item) {
    if (state.topic === 'gear') return gearCard(item);
    return state.topic === 'food' ? foodCard(item) : cmdCard(item);
  }

  function renderCats(list) {
    const cats = categories(list);
    $('cats').innerHTML = cats.map(function (name) {
      return '<button class="chip' + (state.cat === name ? ' on' : '') + '" data-cat="' + esc(name) + '" type="button">' +
        esc(name) + '</button>';
    }).join('');
  }

  function render() {
    const all = rows();
    const list = all.filter(matches);
    const pack = DATA[state.topic][state.ver];
    $('count').textContent = pack.label + ' · ' + all.length + ' ' + TOPICS[state.topic].unit;
    $('tip').textContent = TOPICS[state.topic].tip;
    document.body.setAttribute('data-ver', state.ver);
    document.body.setAttribute('data-topic', state.topic);
    $('q').placeholder = state.topic === 'food'
      ? '搜食物名或关键词，如 牛排 / 饱和 / 金苹果'
      : (state.topic === 'gear'
        ? '搜武器或装备名，如 剑 / 耐久 / 下界合金 / 附魔'
        : '搜指令名或关键词，如 fill / 传送 / 克隆');
    Array.prototype.forEach.call(document.querySelectorAll('.topic'), function (btn) {
      if (btn.dataset.t) btn.classList.toggle('on', btn.dataset.t === state.topic);
    });
    renderCats(all);
    if (!list.length) {
      $('list').innerHTML = '';
      $('empty').textContent = state.topic === 'gear'
        ? '没有匹配的武器或装备，换个关键词试试。'
        : (state.topic === 'food' ? '没有匹配的食物，换个关键词试试。' : '没有匹配的指令，换个关键词试试。');
      $('empty').hidden = false;
      return;
    }
    $('empty').hidden = true;
    const order = categories(all).filter(function (c) { return c !== '全部'; });
    const groups = [];
    order.forEach(function (cat) {
      const inCat = list.filter(function (item) { return item.c === cat; });
      if (!inCat.length) return;
      groups.push('<div class="group"><div class="gtitle">' + esc(cat) +
        '<span class="gnum">' + inCat.length + '</span></div>' +
        inCat.map(card).join('') + '</div>');
    });
    $('list').innerHTML = groups.join('');
    if (window.MCTIcon && window.MCTIcon.hydrate) window.MCTIcon.hydrate($('list'));
  }

  function switchTopic(topic) {
    if (!TOPICS[topic] || !DATA[topic]) return;
    state.topic = topic;
    state.cat = '全部';
    state.open.clear();
    render();
  }

  function switchVersion(ver) {
    if (!DATA[state.topic][ver]) return;
    state.ver = ver;
    state.cat = '全部';
    state.open.clear();
    Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function (btn) {
      btn.classList.toggle('on', btn.dataset.v === ver);
    });
    render();
  }

  const topicsEl = document.querySelector('.topics');
  if (topicsEl) {
    topicsEl.addEventListener('click', function (event) {
      const btn = event.target.closest('.topic');
      if (!btn || !btn.dataset.t) return;
      switchTopic(btn.dataset.t);
    });
  }

  document.querySelector('.ver').addEventListener('click', function (event) {
    const btn = event.target.closest('.vbtn');
    if (btn) switchVersion(btn.dataset.v);
  });

  $('cats').addEventListener('click', function (event) {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.cat = chip.dataset.cat;
    render();
  });

  $('q').addEventListener('input', function () {
    state.q = this.value;
    render();
  });

  $('list').addEventListener('click', function (event) {
    const copy = event.target.closest('.copy');
    if (copy) {
      const text = copy.dataset.copy || '';
      const done = function () {
        copy.textContent = '已复制';
        setTimeout(function () { copy.textContent = '复制'; }, 1100);
      };
      try {
        navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
      } catch (e) { fallback(text, done); }
      event.stopPropagation();
      return;
    }
    const cardEl = event.target.closest('.card');
    if (!cardEl) return;
    const key = cardEl.dataset.key;
    if (state.open.has(key)) state.open.delete(key);
    else state.open.add(key);
    render();
    const again = document.querySelector('.card[data-key="' + key.replace(/"/g, '\\"') + '"]');
    if (again && again.scrollIntoView) {
      const box = again.getBoundingClientRect();
      if (box.top < 60 || box.bottom > window.innerHeight) again.scrollIntoView({ block: 'nearest' });
    }
  });

  function fallback(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /*复制不了就算了 (cannot copy, never mind) */ }
    ta.remove();
  }

  $('close').addEventListener('click', function () {
    if (window.parent && window.parent !== window && window.parent.mctCloseKnowledge) {
      window.parent.mctCloseKnowledge();
      return;
    }
    if (window.history.length > 1) window.history.back();
  });

  if (window.parent && window.parent !== window) document.body.classList.add('embedded');

  switchVersion('java');
  window.__knowledge = { state: state, render: render, switchVersion: switchVersion, switchTopic: switchTopic };
})();