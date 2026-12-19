/* 扩展语言包无头测试：校验 / 打包 / 语言选择 / 回退锁定 (Headless test for extension language packs: validation / packing / language choice / fallback locking)
 * Run: node extensions/test-langpack.js
 */
const path = require('path');
const fs = require('fs');

// ---- 浏览器环境桩 ---- (---- browser environment stub ----)
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  get length() { return Object.keys(store).length; },
  key: i => Object.keys(store)[i]
};
global.navigator = { language: 'zh-CN', languages: ['zh-CN'] };
global.document = {
  readyState: 'loading',
  documentElement: { getAttribute: () => 'zh-CN' },
  createElement: () => ({ style: {}, setAttribute() { }, appendChild() { } }),
  getElementById: () => null,
  addEventListener: () => { },
  body: { appendChild() { } }
};
global.window = global;
global.addEventListener = () => { };
global.JSZip = require('../站点/public/app/js/ext/jszip.min.js');
const M = require('../站点/public/app/js/ext/mctoolbox-ext.js');

const MANIFEST = {
  schemaVersion: 1, id: 'com.test.lang', name: 'Lang Test', version: '1.0.0',
  author: 'tester', description: 'lang pack test', engines: { js: 'main.js' },
  permissions: ['ui.tool']
};
const LANG_INDEX = {
  schemaVersion: 1, id: 'com.test.lang', default: 'zh_CN',
  files: { zh_CN: 'lang/zh_CN.json', en_US: 'lang/en_US.json', ja_JP: 'lang/ja_JP.json' }
};
const LANGS = {
  zh_CN: { schemaVersion: 1, id: 'com.test.lang', name: '语言包测试', description: '测试用扩展', author: '测试员', tools: { hello: '打个招呼' } },
  en_US: { schemaVersion: 1, id: 'com.test.lang', name: 'Lang pack test', description: 'Test extension', author: 'Tester', tools: { hello: 'Say hello' } },
  ja_JP: { schemaVersion: 1, id: 'com.test.lang', name: '言語パックのテスト', description: 'テスト用拡張', author: 'テスター', tools: { hello: 'あいさつ' } }
};

function mkzip(extra) {
  const zip = new global.JSZip();
  zip.file('mctoolbox.json', JSON.stringify(MANIFEST));
  zip.file('main.js', 'mc.log("hi")');
  zip.file('README.md', '# test');
  if (extra) extra(zip);
  return zip.generateAsync({ type: 'uint8array' });
}

function pass(name, ok, info) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : ''));
  if (!ok) process.exitCode = 1;
}

(async () => {
  // 1. 合法包 (1. Valid pack)
  const good = await mkzip(z => {
    z.file('lang/langs.json', JSON.stringify(LANG_INDEX));
    Object.keys(LANGS).forEach(c => z.file('lang/' + c + '.json', JSON.stringify(LANGS[c])));
  });
  const pkg = await M.readPackage(good, 'good.mctoolbox');
  pass('合法包读取', pkg.lang && pkg.lang.codes.length === 3, 'codes=' + (pkg.lang && pkg.lang.codes.join(',')));
  pass('默认语言', pkg.lang.default === 'zh_CN');
  pass('语言文件内容', pkg.lang.texts.zh_CN.name === '语言包测试');

  // 2. 缺 lang/ 目录 (2. Missing lang/ directory)
  const bad1 = await mkzip();
  let err1 = '';
  try { await M.readPackage(bad1, 'bad1.mctoolbox'); } catch (e) { err1 = e.message; }
  pass('缺 lang/ 被拒绝', /lang\/langs\.json|语言文件/.test(err1), err1.slice(0, 60));

  // 3. 只有 langs.json、没有语言文件 (3. Only langs.json, no language files)
  const bad2 = await mkzip(z => z.file('lang/langs.json', JSON.stringify(LANG_INDEX)));
  let err2 = '';
  try { await M.readPackage(bad2, 'bad2.mctoolbox'); } catch (e) { err2 = e.message; }
  pass('只有索引被拒绝', /语言文件/.test(err2), err2.slice(0, 60));

  // 4. 不支持的语言码 (4. Unsupported language code)
  const bad3 = await mkzip(z => {
    z.file('lang/langs.json', JSON.stringify({ schemaVersion: 1, files: { kk_KK: 'lang/kk_KK.json' } }));
    z.file('lang/kk_KK.json', JSON.stringify({ name: 'x' }));
  });
  let err3 = '';
  try { await M.readPackage(bad3, 'bad3.mctoolbox'); } catch (e) { err3 = e.message; }
  pass('非法语言码被拒绝', /不支持的语言码|语言文件名/.test(err3), err3.slice(0, 60));

  // 5. 语言文件缺 name (5. Language file missing name)
  const bad4 = await mkzip(z => {
    z.file('lang/langs.json', JSON.stringify({ schemaVersion: 1, files: { zh_CN: 'lang/zh_CN.json' } }));
    z.file('lang/zh_CN.json', JSON.stringify({ description: 'no name' }));
  });
  let err4 = '';
  try { await M.readPackage(bad4, 'bad4.mctoolbox'); } catch (e) { err4 = e.message; }
  pass('缺 name 被拒绝', /name/.test(err4), err4.slice(0, 60));

  // 6. 33 种语言全部 (6. All 33 languages)
  const all = await mkzip(z => {
    const files = {};
    M.LANGS33.forEach(c => { files[c] = 'lang/' + c + '.json'; });
    z.file('lang/langs.json', JSON.stringify({ schemaVersion: 1, default: 'zh_CN', files }));
    M.LANGS33.forEach(c => z.file('lang/' + c + '.json', JSON.stringify({ name: 'X ' + c })));
  });
  const pkgAll = await M.readPackage(all, 'all.mctoolbox');
  pass('33 语言全部通过', pkgAll.lang.codes.length === 33);

  // 7. 34 个语言文件（超限） (7. 34 language files (over the limit))
  const over = await mkzip(z => {
    const files = {};
    M.LANGS33.forEach(c => { files[c] = 'lang/' + c + '.json'; });
    z.file('lang/langs.json', JSON.stringify({ schemaVersion: 1, files }));
    M.LANGS33.forEach(c => z.file('lang/' + c + '.json', JSON.stringify({ name: 'X' })));
    z.file('lang/xx_XX.json', JSON.stringify({ name: 'extra' }));
  });
  let err5 = '';
  try { await M.readPackage(over, 'over.mctoolbox'); } catch (e) { err5 = e.message; }
  pass('超过 33 个被拒绝', /最多/.test(err5), err5.slice(0, 60));

  // 8. 语言选择：系统语言命中 (8. Language choice: system language matches)
  const rec = { id: 'com.test.lang', manifest: MANIFEST, lang: pkg.lang };
  const pickZh = M.pickExtLang(rec, 'zh_CN');
  pass('系统语言命中', pickZh.code === 'zh_CN' && pickZh.src === 'system');

  const pickEn = M.pickExtLang(rec, 'en_US');
  pass('英文命中', pickEn.code === 'en_US');

  // 9. 同语族：zh_TW 没有 → zh_CN (9. Same family: zh_TW absent -> zh_CN)
  const pickTw = M.pickExtLang(rec, 'zh_TW');
  pass('同语族回退 zh_TW→zh_CN', pickTw.code === 'zh_CN' && pickTw.src === 'family', pickTw.code + '/' + pickTw.src);

  // 10. 完全没覆盖的语言 → 锁定，且两次一致 (10. A language not covered at all -> locked, and identical twice)
  const a = M.pickExtLang(rec, 'fr_FR');
  const b = M.pickExtLang(rec, 'fr_FR');
  pass('未覆盖语言锁定', a.code === b.code && a.src === 'locked' && b.src === 'locked', a.code);
  pass('锁定写入 localStorage', store['mctbox.langlock.com.test.lang'] === a.code);

  // 11. 手动指定优先 (11. Manual selection wins)
  M.setLangPref(rec.id, 'ja_JP');
  const man = M.pickExtLang(rec, 'en_US');
  pass('手动指定优先', man.code === 'ja_JP' && man.src === 'manual');
  M.setLangPref(rec.id, '');

  // 12. extText 取本地化文案 (12. extText returns localised copy)
  M.setLangPref(rec.id, 'en_US');
  pass('extText 英文', M.extText(rec, 'name') === 'Lang pack test');
  pass('extText 回退清单', M.extText({ id: 'x', manifest: MANIFEST, lang: null }, 'name') === 'Lang Test');
  M.setLangPref(rec.id, '');
  console.log('done');
})().catch(e => { console.error('测试异常：', e); process.exitCode = 1; });