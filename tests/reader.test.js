const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const read = file => readFileSync(path.join(root,file),'utf8');
const { pieces } = vm.runInNewContext(read('page-translation.js') + '\nPageTranslation');

test('新旧页面入口加载原页阅读脚本与样式，移除独立全文滚动层', () => {
  const bundle = JSON.parse(read('manifest.json')).content_scripts[0];
  for (const file of [...bundle.js,...bundle.css]) assert.ok(existsSync(path.join(root,file)));
  assert.ok(bundle.css.includes('page-translation.css'));
  assert.ok(bundle.js.includes('page-translation.js'));
  assert.ok(bundle.js.indexOf('page-translation.js') < bundle.js.indexOf('content.js'));
  assert.doesNotMatch(read('content.js') + read('styles.css'),/st-fullpage-overlay/);
  assert.match(read('scripts/smoke.cjs'),/st-reader-both/);
});

test('超长自然段按字数限制优先在句尾分段，不截断 Unicode 代理对', () => {
  const sample = 'Hello there. Another sentence. More here.';
  assert.deepEqual(Array.from(pieces(sample,20)),['Hello there.','Another sentence.','More here.']);
  const long = '文'.repeat(99) + '🌐' + '本'.repeat(165);
  const chunks = pieces(long,100);
  assert.equal(chunks.join(''),long);
  assert.ok(chunks.every(x=>x.length <= 100 && x.isWellFormed()));
  assert.throws(()=>pieces(sample,0),/字数上限/);
});

test('补译上方 120 段时不累计像素舍入误差，用户继续滚动后改用新位置', () => {
  let layout = 200;
  const root = { scrollTop:100, scrollBy({top}) { this.scrollTop += Math.round(top * 1.75)/1.75; } };
  const anchor = { isConnected:true, parentElement:null, getBoundingClientRect() {
    const top = layout - root.scrollTop;
    return {top,bottom:top+90,left:280,right:760};
  }};
  const { keepPosition } = vm.runInNewContext(read('page-translation.js') + '\nPageTranslation',{
    innerHeight:800,innerWidth:1080,document:{ scrollingElement:root }
  });
  for (const step of [0,1]) {
    if (step) root.scrollTop += 50;
    const before = anchor.getBoundingClientRect().top;
    for (let i=0;i<120;i++) {
      keepPosition([anchor],()=>{layout+=63.15;});
      assert.ok(Math.abs(anchor.getBoundingClientRect().top - before) < 0.3);
    }
  }
});
