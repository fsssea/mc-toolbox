/**
 * Windows self-check: actually run the installer on GitHub Actions' windows-latest.
 *
 * No GPU and no manual clicks:
 * 1. launch MC Toolbox.exe with --remote-debugging-port
 * 2. connect with Playwright (connectOverCDP) and assert the UI and API documentation
 * 3. screenshot plus a markdown report, left to the workflow to commit back to the repository
 *
 * Reading the result:
 * - launch failure: the report includes the exit code and the last 40 lines of stderr
 * - launched but assertions failed: a web-layer problem, with the specific item available
 */
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('playwright-core')); }
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = 9333;
const OUT_DIR = path.join(__dirname, '..', 'selftest');
const lines = [];
const log = (s = '') => { lines.push(s); console.log(s); };

function findExe() {
  const root = path.join(__dirname, '..');
  for (const d of fs.readdirSync(root)) {
    if (!d.startsWith('MC工具箱-Windows')) continue;
    const p = path.join(root, d, 'MC工具箱.exe');
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitCdp(timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return await r.json();
    } catch (e) { /* not up yet */ }
    await sleep(1000);
  }
  return null;
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const exe = findExe();
  log('## Windows 端实跑自检');
  log('');
  log(`- 时间：${new Date().toISOString()}`);
  log(`- 系统：${process.env.OS || ''} ${process.env.PROCESSOR_ARCHITECTURE || ''}`);
  log(`- 可执行文件：\`${exe || '未找到'}\``);
  log('');

  if (!exe) { log('**结论：包里没找到 MC工具箱.exe，解压可能不完整。**'); fs.writeFileSync(path.join(OUT_DIR, 'windows-report.md'), lines.join('\n')); process.exit(1); }
  const stat = fs.statSync(exe);
  log(`- exe 体积：${(stat.size / 1048576).toFixed(1)} MB`);

  const child = spawn(exe, ['--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`], {
    cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'], detached: false
  });
  let outbuf = '';
  child.stdout.on('data', d => { outbuf += d.toString(); });
  child.stderr.on('data', d => { outbuf += d.toString(); });
  let exited = null;
  child.on('exit', (code, sig) => { exited = { code, sig }; });

  const ver = await waitCdp(60000);
  if (!ver) {
    log('');
    log(`**结论：启动失败。** 进程 ${exited ? `已退出（code=${exited.code}, signal=${exited.sig}）` : '仍在运行但没有开出调试端口'}。`);
    log('');
    log('最后 40 行输出：');
    log('```');
    log(outbuf.split('\n').slice(-40).join('\n') || '(无输出)');
    log('```');
    try { child.kill(); } catch (e) { }
    fs.writeFileSync(path.join(OUT_DIR, 'windows-report.md'), lines.join('\n'));
    process.exit(1);
  }

  log(`- 浏览器：${ver.Browser}`);
  log(`- 用户代理：${ver['User-Agent']}`);
  log('');

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  let ctx = browser.contexts()[0];
  let page = null;
  for (let i = 0; i < 30 && !page; i++) {
    ctx = browser.contexts()[0];
    const pages = ctx ? ctx.pages() : [];
    page = pages.find(p => p.url().includes('index.html')) || pages[0] || null;
    if (!page) await sleep(1000);
  }
  if (!page) { log('**连上了调试端口，但没有拿到页面。**'); fs.writeFileSync(path.join(OUT_DIR, 'windows-report.md'), lines.join('\n')); process.exit(1); }
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(2500);

  const shot = async (name) => {
    try { await page.screenshot({ path: path.join(OUT_DIR, name), timeout: 15000 }); } catch (e) { log(`（截图 ${name} 失败：${e.message}）`); }
  };

  // 关掉启动更新日志 (Close the startup update log)
  await page.evaluate(() => {
    const want = ['确定', 'OK', '好的', '知道了'];
    const bs = [...document.querySelectorAll('button,div,a')]
      .filter(e => want.includes(e.textContent.trim()) && e.offsetParent);
    for (const b of bs) { if (b.offsetWidth > 0 && b.offsetHeight > 0) { b.click(); } }
    // 勾上「今天不再显示」再关，避免遮罩挡住截图 (Tick "do not show today" before closing so the mask does not block screenshots)
  });
  await page.waitForTimeout(1000);

  const head = await page.evaluate(() => ({
    title: document.title,
    badge: !!document.querySelector('h1 span'),
    h1: (document.querySelector('h1') || {}).textContent,
    ua: navigator.userAgent,
    docsHost: !!document.getElementById('mcApiDocsHost')
  }));
  log('### 1. 启动与界面');
  log('');
  log(`- 窗口标题：${head.title}`);
  log(`- 内测角标：${head.badge ? '有' : '无'}`);
  log(`- 主标题：${head.h1}`);
  log(`- 平台标识：${head.ua.includes('Win64') ? 'Win64（原生）' : head.ua.slice(0, 80)}`);
  log('');
  await shot('windows-01-home.png');

  let docOK = false;
  if (!head.docsHost) {
    log('- **API 文档组件没加载**（找不到 #mcApiDocsHost）');
  } else {
    await page.evaluate(() => document.getElementById('mcApiDocsHost').shadowRoot.getElementById('fab').click());
    await page.waitForTimeout(800);
    const detail = await page.evaluate(() => {
      const sr = document.getElementById('mcApiDocsHost').shadowRoot;
      const l = sr.getElementById('list');
      const p = sr.getElementById('panel').getBoundingClientRect();
      const before = l.scrollTop;
      l.scrollTop = l.scrollHeight;
      const maxScroll = l.scrollTop;
      const rows = l.querySelectorAll('.row');
      rows[Math.min(40, rows.length - 1)].click();
      const bk = sr.getElementById('dback').getBoundingClientRect();
      return {
        panelH: Math.round(p.height), rows: rows.length,
        scrollable: maxScroll > before + 10, maxScroll: Math.round(maxScroll),
        count: sr.getElementById('count').textContent,
        opened: sr.getElementById('detail').classList.contains('on'),
        name: sr.getElementById('dname').textContent,
        backW: Math.round(bk.width), backTop: Math.round(bk.top), backLeft: Math.round(bk.left),
        viewportH: window.innerHeight, viewportW: window.innerWidth
      };
    });
    await shot('windows-02-docs-detail.png');
    const backOK = await page.evaluate(() => {
      const sr = document.getElementById('mcApiDocsHost').shadowRoot;
      sr.getElementById('dback').click();
      return !sr.getElementById('detail').classList.contains('on');
    });
    docOK = detail.scrollable && detail.opened && detail.backW > 0 && detail.backTop >= 0 && detail.backTop < detail.viewportH && backOK;
    log('### 2. API 文档（这次改的部分）');
    log('');
    log(`- 面板高度：${detail.panelH}px（视口 ${detail.viewportH}×${detail.viewportW}）`);
    log(`- 条目：${detail.count}，行数 ${detail.rows}`);
    log(`- 列表可滚动：${detail.scrollable ? '是' : '否'}（最大滚动 ${detail.maxScroll}px）`);
    log(`- 详情打开：${detail.opened ? '是' : '否'}（${detail.name}）`);
    log(`- 返回按钮位置：left=${detail.backLeft} top=${detail.backTop} 宽=${detail.backW}px`);
    log(`- 点返回后回到列表：${backOK ? '是' : '否'}`);
    log(`- 结论：${docOK ? '**通过**' : '**不通过**'}`);
    log('');
  }

  // 朗读引擎冒烟 (Speech engine smoke test)
  let tts = null;
  try {
    tts = await page.evaluate(async () => {
      if (!window.MCTTS || !window.MCTTS.wavBlob) return { ok: false, why: 'MCTTS 未加载' };
      const t = performance.now();
      const blob = await window.MCTTS.wavBlob('这是一句朗读测试', 'zh_CN');
      return { ok: !!blob, bytes: blob ? blob.size : 0, ms: Math.round(performance.now() - t) };
    });
  } catch (e) { tts = { ok: false, why: e.message }; }
  log('### 3. 朗读引擎');
  log('');
  log(tts && tts.ok ? `- 生成成功：${tts.bytes} 字节 WAV，耗时 ${tts.ms}ms` : `- 生成失败：${tts && (tts.why || '未知')}`);
  log('');

  // -------- 区块视图（1.2.9.6-beta2 重点） -------- (-------- chunk view (the focus of 1.2.9.6-beta2) --------)
  let world = null;
  try {
    const base = page.url().split('index.html')[0];
    await page.goto(base + 'tools/chunkedit/index.html');
    await page.waitForTimeout(1500);
    await page.setInputFiles('#file', path.join(__dirname, 'fixtures', '区块视图测试世界.mcworld'));
    await page.waitForSelector('#workspace:not([hidden])', { timeout: 90000 });
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => ({
      mode: document.getElementById('mode').value,
      page: document.getElementById('pageInfo').textContent,
      edge: document.getElementById('edgeInfo').textContent,
      count: document.getElementById('chunkCount').textContent,
      canvas: document.getElementById('map').width + 'x' + document.getElementById('map').height,
      nav: !document.getElementById('worldNav').hidden
    }));
    await shot('windows-03-world.png');
    await page.click('#wRight');
    await page.click('#wDown');
    await page.waitForTimeout(800);
    for (let i = 0; i < 25; i++) { await page.click('#wRight').catch(() => {}); }
    await page.waitForTimeout(600);
    const east = await page.evaluate(() => ({
      page: document.getElementById('pageInfo').textContent,
      edge: document.getElementById('edgeInfo').textContent,
      right: document.getElementById('wRight').disabled
    }));
    await shot('windows-04-world-edge.png');
    world = { st, east, ok: st.mode === 'world' && st.nav && /共 400 个/.test(st.page) && st.canvas === '512x512' && east.right && /东/.test(east.edge) };
    log('### 3.5 区块视图（世界总览 / 碎片 / 边界）');
    log('');
    log(`- 打开存档后模式：${st.mode}（世界总览导航条：${st.nav ? '在' : '不在'}）`);
    log(`- 一屏：${st.canvas}，${st.count}`);
    log(`- 首屏页码：${st.page}`);
    log(`- 首屏边界：${st.edge}`);
    log(`- 连翻到东边：${east.page}｜${east.edge}｜→ 按钮${east.right ? '已置灰' : '仍可点'}`);
    log(`- 结论：${world.ok ? '**通过**' : '**不通过**'}`);
    log('');
  } catch (e) {
    log('### 3.5 区块视图');
    log('');
    log('- **失败**：' + e.message.split('\n')[0]);
    log('');
  }

  log('### 4. 结论');
  log('');
  log(docOK ? '- Windows 端启动正常，API 文档可滚动、可返回。' : '- 有检查项未通过，见上。');
  if (world) log(world.ok ? '- 区块视图：世界总览 4×4、翻页与东边界置灰都正常。' : '- 区块视图有检查项没通过，见上。');
  log('');
  log('> 截图见同目录 `windows-01-home.png`、`windows-02-docs-detail.png`。');

  fs.writeFileSync(path.join(OUT_DIR, 'windows-report.md'), lines.join('\n'));
  try { await browser.close(); } catch (e) { }
  try { child.kill(); } catch (e) { }
  process.exit(docOK ? 0 : 2);
})().catch(e => {
  log('');
  log('**脚本异常：** ' + e.message);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'windows-report.md'), lines.join('\n'));
  process.exit(1);
});