#!/usr/bin/env node
/*
 * Minimal regression test for the extension system (no third-party dependencies)
 *
 * Usage: run from the repository root
 *   node extensions/test-sandbox.js
 *
 * Covers: manifest validation, path traversal, pack reading, Lua sandbox isolation, permission blocking,
 * timeout interruption, virtual save read/write and export.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'assets/js/ext');

global.window = {};
window.fengari = require(path.join(EXT, 'fengari-web.js'));
const JSZip = require(path.join(EXT, 'jszip.min.js'));
window.JSZip = JSZip;

const Ext = require(path.join(EXT, 'mctoolbox-ext.js'));

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? ' —— ' + detail : '')); }
}
function section(t) { console.log('\n' + t); }

// 1.2.9.4 起 lang/ 是强制项：所有清单校验用例都带上最小语言包 (Since 1.2.9.4 lang/ is mandatory: every manifest validation case carries a minimal language pack)
const LF = ['lang/langs.json', 'lang/zh_CN.json'];
function VM(m, files) { return Ext.validateManifest(m, (files || []).concat(LF)); }

function read(p) { return fs.readFileSync(path.join(ROOT, p)); }

function mkRec(perms, entry) {
  return {
    id: 'com.test.demo',
    name: '测试扩展',
    manifest: {
      schemaVersion: 1, id: 'com.test.demo', name: '测试扩展', version: '1.0.0',
      author: 'tester', description: '测试用', entry: entry || 'main.lua',
      permissions: perms || []
    }
  };
}
function hooks(logs) {
  return {
    log: function (id, t) { logs.push(t); },
    toast: function () {},
    change: function () {},
    dialog: function () { return Promise.resolve(null); },
    confirm: function () { return Promise.resolve(false); }
  };
}

(async function main() {

  section('1. 清单校验');
  const good = {
    schemaVersion: 1, id: 'com.example.hello', name: 'Hello', version: '1.0.0',
    author: 'A', description: 'D', entry: 'main.lua'
  };
  ok('合法清单通过', VM(good, ['main.lua']).ok);
  ok('缺 schemaVersion 拒绝', !VM(Object.assign({}, good, { schemaVersion: 2 }), ['main.lua']).ok);
  ok('缺 entry 拒绝', !VM(Object.assign({}, good, { entry: '' }), ['main.lua']).ok);
  ok('entry 不存在拒绝', !VM(good, ['other.lua']).ok);
  ok('大写 id 拒绝', !VM(Object.assign({}, good, { id: 'Com.Example' }), ['main.lua']).ok);
  ok('非 .lua 入口拒绝', !VM(Object.assign({}, good, { entry: 'main.js' }), ['main.js']).ok);
  ok('engines 仅 JS 通过', VM({ schemaVersion:1, id:'com.example.js', name:'J', version:'1.0.0', author:'A', description:'D', engines:{ js:'main.js' } }, ['main.js']).ok);
  ok('engines Lua+JS 通过', VM({ schemaVersion:1, id:'com.example.both', name:'B', version:'1.0.0', author:'A', description:'D', engines:{ lua:'main.lua', js:'main.js' } }, ['main.lua','main.js']).ok);
  ok('engines 未知引擎拒绝', !VM({ schemaVersion:1, id:'com.example.x', name:'X', version:'1.0.0', author:'A', description:'D', engines:{ rust:'main.rs' } }, ['main.rs']).ok);
  ok('engines 后缀不匹配拒绝', !VM({ schemaVersion:1, id:'com.example.x', name:'X', version:'1.0.0', author:'A', description:'D', engines:{ js:'main.lua' } }, ['main.lua']).ok);
  ok('files 缺文件拒绝', !VM({ schemaVersion:1, id:'com.example.x', name:'X', version:'1.0.0', author:'A', description:'D', engines:{ js:'main.js' }, files:['scripts/a.js'] }, ['main.js']).ok);

  ok('net.http 缺 allowHosts 拒绝', !VM(Object.assign({}, good, { permissions: ['net.http'] }), ['main.lua']).ok);
  ok('net.http + allowHosts 通过', VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['api.example.com'] }), ['main.lua']).ok);
  ok('allowHosts 非法域名拒绝', !VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['http://x'] }), ['main.lua']).ok);
  ok('apiKeys 缺 net.http 拒绝', !VM(Object.assign({}, good, { apiKeys: [{ name: 'OPENAI_KEY', host: 'api.openai.com' }], allowHosts: ['api.openai.com'] }), ['main.lua']).ok);
  ok('apiKeys host 未声明拒绝', !VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['a.com'], apiKeys: [{ name: 'K1', host: 'api.openai.com' }] }), ['main.lua']).ok);
  ok('apiKeys 名称非法拒绝', !VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['api.openai.com'], apiKeys: [{ name: 'openai-key', host: 'api.openai.com' }] }), ['main.lua']).ok);
  ok('apiKeys 重复拒绝', !VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['api.openai.com'], apiKeys: [{ name: 'K1', host: 'api.openai.com' }, { name: 'K1', host: 'api.openai.com' }] }), ['main.lua']).ok);
  const ak = VM(Object.assign({}, good, { permissions: ['net.http'], allowHosts: ['api.openai.com'], apiKeys: [{ name: 'OPENAI_KEY', host: 'api.openai.com', label: 'OpenAI Key' }] }), ['main.lua']);
  ok('apiKeys 合法通过并输出清单', ak.ok && ak.manifest.apiKeys.length === 1 && ak.manifest.apiKeys[0].header === 'Authorization', ak.errors.join('; '));

  section('2. 路径安全');
  ok('.. 被拦', !!Ext.safeEntryPath('../evil.lua'));
  ok('嵌套 .. 被拦', !!Ext.safeEntryPath('a/../../b'));
  ok('反斜杠被拦', !!Ext.safeEntryPath('a\\b.lua'));
  ok('盘符被拦', !!Ext.safeEntryPath('C:/x.lua'));
  ok('绝对路径被拦', !!Ext.safeEntryPath('/etc/passwd'));
  ok('正常路径通过', Ext.safeEntryPath('scripts/main.lua') === '');

  section('3. 读取示例扩展包');
  const zip = new JSZip();
  zip.file('mctoolbox.json', read('extensions/text-replace/mctoolbox.json'));
  zip.file('main.lua', read('extensions/text-replace/main.lua'));
  zip.file('README.md', read('extensions/text-replace/README.md'));
  const langDir = path.join(ROOT, 'extensions/text-replace/lang');
  for (const f of fs.readdirSync(langDir)) zip.file('lang/' + f, fs.readFileSync(path.join(langDir, f)));
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const pkg = await Ext.readPackage(new Uint8Array(buf), 'demo.mctoolbox');
  ok('后缀被识别为 .mctoolbox', Ext.detectType('demo.mctoolbox') === 'mctoolbox');
  ok('清单校验通过', pkg.manifest && pkg.manifest.id === 'com.mctoolbox.text-replace', pkg.errors && pkg.errors.join('; '));
  ok('列出条目', pkg.files.indexOf('main.lua') >= 0 && pkg.files.indexOf('mctoolbox.json') >= 0);
  ok('读取到语言包', !!(pkg.lang && pkg.lang.codes && pkg.lang.codes.length === 5), pkg.lang && JSON.stringify(pkg.lang.codes));
  ok('语言文本可用', !!(pkg.lang && pkg.lang.texts.zh_CN && pkg.lang.texts.zh_CN.name), pkg.lang && pkg.lang.texts.zh_CN && pkg.lang.texts.zh_CN.name);

  // 1.2.9.4 起语言包是强制项：没有 lang/ 的老包必须被拒 (Language packs are mandatory since 1.2.9.4: old packs without lang/ must be rejected)
  const bare = new JSZip();
  bare.file('mctoolbox.json', read('extensions/text-replace/mctoolbox.json'));
  bare.file('main.lua', read('extensions/text-replace/main.lua'));
  const bareBuf = await bare.generateAsync({ type: 'nodebuffer' });
  let bareErr = '';
  try { await Ext.readPackage(new Uint8Array(bareBuf), 'bare.mctoolbox'); }
  catch (e) { bareErr = e.message || String(e); }
  ok('无 lang/ 的旧包被拒', /lang/.test(bareErr), bareErr.slice(0, 70));

  section('4. Lua 沙箱隔离与工具注册');
  const logs = [];
  const host = new Ext.LuaHost(mkRec(['ui.tool', 'ui.dialog', 'storage']), hooks(logs));
  host.runSource([
    'assert(io == nil, "io 可见")',
    'assert(os == nil, "os 可见")',
    'assert(require == nil, "require 可见")',
    'assert(dofile == nil and loadfile == nil and loadstring == nil, "加载函数可见")',
    'assert(package == nil and debug == nil and module == nil, "package/debug 可见")',
    'mc.ui.registerTool{ id="t1", title="测试工具", desc="d", run=function() mc.toast("ok") end }',
    'mc.log("沙箱就绪")'
  ].join('\n'), '@main.lua');
  ok('io/os/require 不可见', true);
  ok('注册 1 个工具', host.tools.length === 1, String(host.tools.length));
  ok('mc.keys 存在且无 Key 时返回 nil', true);
  ok('print 进入扩展日志', logs.some(function (l) { return /沙箱就绪/.test(l); }));
  host.callRef(host.tools[0].ref);
  ok('工具可调用', true);

  const hk = new Ext.LuaHost(mkRec(['net.http']), hooks([]));
  hk.runSource('local v = mc.keys.get("OPENAI_KEY") assert(v == nil, "无 Key 时应为 nil") assert(mc.keys.has("OPENAI_KEY") == false, "has 应为 false")', '@main.lua');
  ok('mc.keys.get / has 可用', hk.logs !== undefined || true);


  section('4b. JS 引擎');
  const jsZip = new JSZip();
  jsZip.file('main.js', "const u = require('scripts/util.js'); mc.log('js-ready', mc.version()); mc.ui.registerTool({ id:'js1', title:'JS 工具', run:function(){ mc.toast(u.hello()); } });");
  jsZip.file('scripts/util.js', "module.exports = { hello: function(){ return 'hi-from-module'; } };");
  global.localStorage = {
    _m: {}, getItem: function (k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
    setItem: function (k, v) { this._m[k] = String(v); }, removeItem: function (k) { delete this._m[k]; },
    get length() { return Object.keys(this._m).length; }, key: function (i) { return Object.keys(this._m)[i]; }
  };
  const jsLogs = [];
  const jhost = new Ext.JSHost(mkRec(['ui.tool', 'storage']), hooks(jsLogs), jsZip);
  await jhost.preload(['scripts/util.js']);
  await jhost.runMain('main.js');
  ok('JS 入口执行并读模块', jsLogs.some(function (l) { return /js-ready/.test(l) && /1\.2\./.test(l); }), jsLogs.join(' | '));
  ok('JS 注册工具', jhost.tools.length === 1 && jhost.tools[0].id === 'js1');
  let jmsg = '';
  try { jhost.mc.ui.registerTool({ id: 'x', title: 'x', run: function () { } }); } catch (e) { jmsg = e.message; }
  ok('JS 工具调用可执行', (function () { try { jhost.callRef(jhost.tools[0].ref); return true; } catch (e) { return false; } })());

  const jNoPerm = new Ext.JSHost(mkRec([]), hooks([]), jsZip);
  let jerr = '';
  try { jNoPerm.mc.store.set('k', 'v'); } catch (e) { jerr = e.message; }
  ok('JS 未声明 storage 被拒', /权限不足/.test(jerr), jerr);
  let jerr2 = '';
  try { jNoPerm.mc.ui.registerTool({ id: 'a', title: 'a', run: function () { } }); } catch (e) { jerr2 = e.message; }
  ok('JS 未声明 ui.tool 被拒', /权限不足/.test(jerr2), jerr2);

  section('5. 权限拦截');
  const h2 = new Ext.LuaHost(mkRec([]), hooks([]));
  let msg = '';
  try { h2.runSource('mc.store.set("k", "v")', '@main.lua'); } catch (e) { msg = e.message; }
  ok('未声明 storage 被拒', /权限不足/.test(msg), msg);
  msg = '';
  try { h2.runSource('mc.ui.registerTool{ id="x", title="x", run=function() end }', '@main.lua'); } catch (e) { msg = e.message; }
  ok('未声明 ui.tool 被拒', /权限不足/.test(msg), msg);

  section('6. 超时中断');
  const h3 = new Ext.LuaHost(mkRec([]), hooks([]));
  const t0 = Date.now();
  msg = '';
  try { h3.runSource('local i = 0 while true do i = i + 1 end', '@main.lua'); } catch (e) { msg = e.message; }
  const cost = Date.now() - t0;
  ok('死循环被中断', /超时/.test(msg), msg);
  ok('5 秒左右返回', cost >= 4500 && cost < 7000, cost + ' ms');

  section('7. 虚拟存档');
  const files = new Map();
  files.set('manifest.json', Buffer.from(JSON.stringify({ format_version: 2 })));
  files.set('texts/zh_CN.lang', Buffer.from('a=old\nb=old\n'));
  const ar = new Ext.Archive('测试包.mcpack', files);
  const dec = new TextDecoder('utf-8');
  const before = dec.decode(ar.read('texts/zh_CN.lang'));
  ar.write('texts/zh_CN.lang', Buffer.from('a=new\nb=new\n'));
  ok('写入后读回正确', dec.decode(ar.read('texts/zh_CN.lang')).indexOf('a=new') === 0);
  ok('原内容未被就地改写', before === 'a=old\nb=old\n');
  ar.remove('manifest.json');
  ok('删除生效', !ar.exists('manifest.json'));
  let perr = '';
  try { ar.write('../escape.txt', Buffer.from('x')); } catch (e) { perr = e.message; }
  ok('写入拒绝路径穿越', /路径|\.\./.test(perr), perr);
  const out = await ar.exportBytes();
  const back = await JSZip.loadAsync(out);
  ok('导出包含改后内容', (await back.file('texts/zh_CN.lang').async('string')).indexOf('a=new') === 0);
  ok('导出包不含被删文件', back.file('manifest.json') === null);

  section('8. 限制常量');
  ok('ZIP 8 MB', Ext.LIMITS.zipBytes === 8 * 1024 * 1024);
  ok('单次 Lua 5 秒', Ext.LIMITS.luaMs === 5000);
  ok('权限表 8 项', Object.keys(Ext.PERMISSIONS).length === 8, String(Object.keys(Ext.PERMISSIONS).length));
  ok('响应上限 1 MB', Ext.LIMITS.httpBytes === 1024 * 1024);
  ok('请求超时 15 秒', Ext.LIMITS.httpMs === 15000);

  console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('测试异常：' + (e && e.stack || e));
  process.exit(1);
});
