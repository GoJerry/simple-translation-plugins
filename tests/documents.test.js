const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => readFileSync(path.join(__dirname,'..',name),'utf8');
const modules = read('document-source.js') + '\n' + read('document-formats.js') + '\n({DocumentFormats,DocumentSource})';
function setup(extra = {}) {
  return vm.runInNewContext(modules,{ TextDecoder,URL,File,AbortSignal,...extra });
}
const {DocumentFormats:formats,DocumentSource:source} = setup();

test('文档入口和离线依赖随安装包加载，保留共享脚本顺序', () => {
  const html = read('reader.html');
  const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g),m => m[1]);
  assert.deepEqual(scripts.slice(0,3),['catalog.js','local-translate.js','translation.js']);
  assert.ok(scripts.indexOf('reader.js') < scripts.indexOf('content.js'));
  new vm.Script(scripts.map(read).join('\n'));
  assert.doesNotMatch(html,/https?:\/\//);
  assert.match(read('scripts/package.py'),/"reader.html"/);
  assert.match(read('pdf-reader.js'),/useWasm:false/);
  assert.match(read('scripts/vendor.cjs'),/build\/pdf\.worker\.min\.mjs/);
});

test('文档识别支持本机路径、签名链接、标题和锚点，阅读器地址只传标签编号', async () => {
  assert.equal(source.describe({url:'file:///tmp/Hello%20World.PDF#page=18&zoom=90'}).page,18);
  assert.equal(source.describe({url:'file:///tmp/Hello%20World.PDF'}).name,'Hello World.PDF');
  assert.equal(source.describe({url:'https://docs.test/file?name=test.pdf&v=1'}).pdf,true);
  assert.equal(source.describe({url:'https://docs.test/open',title:'Book.pdf'}).pdf,true);
  assert.equal(source.describe({url:'https://docs.test/Home.html'}).supported,false);
  assert.equal(source.describe({url:'file:///tmp/Home.html'}).supported,true);
  assert.equal(source.describe({url:'https://docs.test/news.MD'}).supported,true);
  assert.equal(source.describe({}).supported,false);
  const {DocumentSource} = setup({chrome:{runtime:{getURL:path => path},tabs:{create:({url}) => url}}});
  assert.equal(DocumentSource.open(42),'reader.html?tab=42');
  assert.equal(DocumentSource.open('https://docs.test/key'),'reader.html');
});

test('无文件权限或来源受限时不发请求，文件大小按响应流校验，不携带网页登录信息', async () => {
  let url, calls = 0, cookie, response;
  const { DocumentSource } = setup({
    chrome:{ tabs:{get:async () => ({url})}, extension:{isAllowedFileSchemeAccess:async () => false} },
    fetch:async (_,opts) => { calls++; cookie = opts.credentials; return response; }
  });
  const readTab = () => DocumentSource.readTab(1,new AbortController().signal);
  for (url of ['file:///tmp/test.pdf','chrome://extensions/','blob:https://docs.test/id','data:text/plain,hello',
    'https://user:pass@docs.test/a.pdf','chrome-extension://abc/page.html']) await assert.rejects(readTab);
  assert.equal(calls,0);
  url = 'https://docs.test/sample.pdf?token=abc#page=3';
  response = new Response('sign in',{headers:{'Content-Type':'text/html'}});
  await assert.rejects(readTab,/登录/);
  response = new Response('too big',{headers:{'content-length':String(51*1024*1024)}});
  await assert.rejects(readTab,/50 MB/);
  response = new Response('%PDF-1.7',{headers:{'content-type':'application/pdf'}});
  const result = await readTab();
  assert.equal(result.page,3);
  assert.equal(result.file.name,'sample.pdf');
  assert.equal(await result.file.text(),'%PDF-1.7');
  assert.equal(cookie,'omit');
  assert.throws(() => source.checkSize(50*1024*1024+1),/50 MB/);
});

test('还原 PDF 断行、英文断词、段落与中日韩文本', () => {
  const run = (str,y,x=0) => ({str,transform:[12,0,0,12,x,y],height:12,width:40,hasEOL:true});
  const items = [run('Docu-',80),run('mentation',66),run('makes reading easy.',52),run('Hello.',22)];
  assert.deepEqual([...formats.pdfParagraphs(items)],['Documentation makes reading easy.','Hello.']);
  assert.deepEqual([...formats.pdfParagraphs([run('阅读',40),run('位置不跳动。',26),run('测试',12)])],['阅读位置不跳动。','测试']);
  assert.deepEqual([...formats.pdfParagraphs([{str:'',hasEOL:true}])],[]);
});

test('识别无扩展名 PDF、UTF-16 和 GB18030，拒绝伪二进制和旧格式', async () => {
  assert.equal(formats.fileType({name:'download'},new TextEncoder().encode('%PDF-1.7')),'pdf');
  assert.equal(formats.decode(Uint8Array.of(255,254,65,0,66,0)),'AB');
  assert.equal(formats.decode(Uint8Array.of(0xd6,0xd0,0xce,0xc4)),'中文');
  assert.throws(() => formats.decode(Uint8Array.of(1,0,3)),/纯文本/);
  await assert.rejects(formats.parse(new File(['document'],'test.doc')),/旧版 Office/);
  await assert.rejects(formats.parse(new File([],'empty.txt')),/为空/);
  const vtt = await formats.parse(new File(['WEBVTT\n\nHello!\n'],'clip.vtt'));
  assert.deepEqual([...vtt.sections[0].paragraphs],['WEBVTT','Hello!']);
  assert.throws(() => formats.measure()(new Array(20001).fill('row')),/文档过长/);
});
