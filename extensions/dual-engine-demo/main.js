const util = require('scripts/util.js');
mc.ui.registerTool({
  id: 'js-hello',
  title: 'JS 打招呼',
  desc: '来自 JS 引擎',
  run: async function () {
    const n = (parseInt(mc.store.get('js.n') || '0', 10) || 0) + 1;
    mc.store.set('js.n', String(n));
    mc.toast(util.greet(n));
  }
});
mc.log('JS 入口已加载', mc.version());
