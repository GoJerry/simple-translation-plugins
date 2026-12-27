const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const read = f => readFileSync(join(__dirname, '..', f), 'utf8');
const worker = read('background.js');
const loaded = [...worker.split('\n')[0].matchAll(/'([^']+\.js)'/g)].map(m => read(m[1])).join('\n');
const success = { choices: [{ message: { content: '苹果' } }] };
const plain = x => JSON.parse(JSON.stringify(x));
function make(data = success, status = 200, timer = setTimeout) {
  const calls = [];
  const sync = { primaryEngine: 'glm', engines: ['glm'], engineConfigs: { 'glm-key': 'old-secret', 'groq-key': 'private' } };
  const local = {};
  const store = data => ({
    get: async keys => Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, data[k] ?? v])),
    set: async value => Object.assign(data,value)
  });
  const stub = { addListener() {} };
  const chrome = {
    storage: { sync:store(sync), local:store(local), onChanged:stub },
    runtime: { onInstalled:stub, onMessage:stub, getURL:path => 'chrome-extension://id/' + path },
    contextMenus: { onClicked:stub }, commands: { onCommand:stub }
  };
  const run = vm.runInNewContext(loaded + '\n' + worker + read('translation.js') +
    '\n({ Catalog, Vault, Providers, ProviderHTTP, Translation, online })', {
    chrome, importScripts() {}, URL, URLSearchParams, AbortController, TextEncoder,
    crypto:require('node:crypto').webcrypto, setTimeout:timer, clearTimeout,
    fetch:async (url, options) => {
      calls.push({url, options});
      return { ok:status===200, status, json:async () => data };
    }
  });
  function translate(id, cfg={}, to='zh', from='auto') {
    return run.Providers.translate({id, from, to, text:'apple'}, { [id + '-key']:'test-only', ...cfg });
  }
  return { ...run, calls, translate, chrome, sync, local };
}

test('可选语言、中文反向、混合日文与地区码统一处理', async () => {
  const { Catalog:c } = make();
  assert.ok(c.codes.length >= 100);
  assert.equal(c.ids.length,17);
  for (const [name, id] of Object.entries({ 'zh-CN':'zh', 'ZH-HANT':'zh-TW', 'EN-US':'en', 'fil':'tl', 'iw':'he' })) {
    assert.equal(c.normalize(name),id);
  }
  const cfg = c.prefs({ reverseLang:'fr' });
  assert.deepEqual(plain(c.direction('资料',cfg)),{from:'zh',to:'fr'});
  assert.deepEqual(plain(c.direction('東京の朝',cfg)),{from:'auto',to:'zh'});
  assert.equal(await c.detect('こんにちは'),'ja');
  assert.equal(await c.detect('안녕하세요'),'ko');
  assert.equal(c.prefs({engines:['retired']}).primaryEngine,'local');
  assert.equal(c.prefs({engines:['local','glm'],primaryEngine:'bad'}).primaryEngine,'local');
});

test('各模型使用独立官方地址和密钥，错误正文不在界面回显', async () => {
  for (const [id,host] of Object.entries({
    glm:'open.bigmodel.cn', gemini:'generativelanguage.googleapis.com', openrouter:'openrouter.ai',
    groq:'api.groq.com', deepseek:'api.deepseek.com', openai:'api.openai.com', silicon:'api.siliconflow.cn'
  })) {
    const {translate,calls,Catalog} = make();
    const result = await translate(id);
    assert.equal(result.translatedText,'苹果');
    assert.equal(calls.length,1);
    const {url,options} = calls[0];
    assert.equal(new URL(url).hostname,host);
    assert.equal(options.headers.Authorization,'Bearer test-only');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.ok(!options.body.includes('test-only'));
    const body = JSON.parse(options.body);
    assert.equal(body.model,Catalog.engines[id].model);
    assert.match(body.messages.at(-1).content,/apple/);
    assert.match(body.messages[0].content,/简体中文/);
  }
  const { translate } = make({error:{ message:'test-only' }},429);
  await assert.rejects(translate('glm'),e=>/429/.test(e.message)&&!e.message.includes('test-only'));
});

test('专用翻译服务按各自语言代码、格式和地区发送请求',async () => {
  const ms = make([{translations:[{text:'蘋果'}],detectedLanguage:{language:'en'}}]);
  assert.equal((await ms.translate('microsoft',{},'zh-TW')).detectedLang,'en');
  const first = new URL(ms.calls[0].url);
  assert.equal(first.searchParams.get('to'),'zh-Hant');
  assert.equal(first.searchParams.has('from'),false);
  assert.ok(!('Ocp-Apim-Subscription-Region' in ms.calls[0].options.headers));
  await ms.translate('microsoft',{'microsoft-region':'eastasia'},'zh','ja');
  assert.equal(new URL(ms.calls[1].url).searchParams.get('from'),'ja');
  assert.equal(ms.calls[1].options.headers['Ocp-Apim-Subscription-Region'],'eastasia');
  const deepl = make({translations:[{text:'苹果',detected_source_language:'EN'}]});
  await deepl.translate('deepl');
  assert.equal(new URL(deepl.calls[0].url).hostname,'api-free.deepl.com');
  assert.equal(deepl.calls[0].options.headers.Authorization,'DeepL-Auth-Key test-only');
  assert.deepEqual(JSON.parse(deepl.calls[0].options.body),{text:['apple'],target_lang:'ZH-HANS'});
  const qwen = make();
  await qwen.translate('qwen',{'qwen-workspace':'ws-example'},'zh-TW');
  const qBody = JSON.parse(qwen.calls[0].options.body);
  assert.equal(qBody.messages.length,1);
  assert.deepEqual(qBody.translation_options,{source_lang:'auto',target_lang:'zh_tw'});
  assert.equal(new URL(qwen.calls[0].url).hostname,'ws-example.cn-beijing.maas.aliyuncs.com');
  await assert.rejects(qwen.translate('qwen',{'qwen-workspace':'bad.domain/example'}),/空间 ID/);
  assert.equal(qwen.calls.length,1);
});

test('百度与有道翻译按服务要求传参，MyMemory 不再发空的源语言',async () => {
  const bd = make({trans_result:[{dst:'りんご'}],from:'en'});
  await bd.translate('baidu',{'baidu-appid':'test'},'ja');
  const form = new URLSearchParams(bd.calls[0].options.body);
  assert.equal(form.get('to'),'jp');
  assert.equal(form.get('from'),'auto');
  assert.ok(form.get('sign'));
  assert.ok(!bd.calls[0].url.includes('apple'));
  const yd = make({errorCode:'0',translation:['苹果'],l:'en2zh-CHS'});
  assert.equal((await yd.translate('youdao',{'youdao-appid':'test'})).detectedLang,'en');
  assert.equal(new URLSearchParams(yd.calls[0].options.body).get('to'),'zh-CHS');
  const mm = make({responseStatus:200,responseData:{translatedText:'苹果'}});
  await mm.translate('mymemory');
  assert.equal(new URL(mm.calls[0].url).searchParams.get('langpair'),'en|zh-CN');
});

test('设置页测试不串用其他密钥，正文不直接访问密钥，拒绝未启用服务',async () => {
  const sys = make();
  const msg = {id:'glm',from:'auto',to:'zh',text:'apple'};
  const page = {url:'https://example.org'};
  assert.equal((await sys.online(msg,page)).translatedText,'苹果');
  assert.equal(sys.calls[0].options.headers.Authorization,'Bearer old-secret');
  await sys.Vault.save({'glm-key':'local-key'});
  assert.equal(sys.sync.engineConfigs['glm-key'],'old-secret');
  await sys.online(msg,page);
  assert.equal(sys.calls[1].options.headers.Authorization,'Bearer local-key');
  const draft = {...msg,id:'groq',testConfig:{'groq-key':'unsaved'}};
  await assert.rejects(sys.online(draft,page),/设置页/);
  await assert.rejects(sys.online({...msg,id:'groq'},page),/未启用/);
  await sys.online(draft,{url:'chrome-extension://id/options.html#engines'});
  assert.equal(sys.calls[2].options.headers.Authorization,'Bearer unsaved');
  assert.equal((await sys.Vault.load())['groq-key'],'private');
  assert.equal(sys.calls.length,3);
  for (const script of ['content.js','popup.js','translation.js']) assert.doesNotMatch(read(script),/engineConfigs|providerOptions|proxyFetch/);
  await assert.rejects(sys.ProviderHTTP.send('https://other.invalid'),/未获允许/);
  await assert.rejects(sys.ProviderHTTP.send('http://api.openai.com'),/未获允许/);
});

test('回退开关和已取消请求阻止多余调用，错误会保留在成功结果中', async () => {
  const {Catalog, Translation, chrome} = make();
  const attempts = [];
  chrome.runtime.sendMessage = async msg => {
    attempts.push(msg.id);
    return msg.id === 'glm' ? {error:'HTTP 402'} : {translatedText:'苹果'};
  };
  const cfg = Catalog.prefs({engines:['glm','groq']});
  const result = await Translation.translate(cfg,'apple','auto','zh');
  assert.deepEqual(attempts,['glm','groq']);
  assert.match(result.errors[0],/402/);
  assert.equal(result.id,'groq');
  await assert.rejects(Translation.translate({...cfg,allowFallback:false},'apple','auto','zh'),/402/);
  await assert.rejects(Translation.translate(cfg,'apple','auto','zh',{active:()=>false}),/取消/);
  await assert.rejects(Translation.translate(cfg,'x'.repeat(5001),'en','zh'),/上限/);
  assert.deepEqual(attempts,['glm','groq','glm']);
});

test('有本地后备的短查询缩短模型等待时间，单独测试和长文仍保留完整时限',async () => {
  const timeouts = [];
  const sys = make(success,200,(fn,delay) => { timeouts.push(delay); return setTimeout(fn,delay); });
  for (const id of ['silicon','glm']) {
    const req = { id,text:'apple',from:'en',to:'zh',localReady:true };
    const cfg = { [id+'-key']:'test' };
    await sys.Providers.translate(req,cfg);
    await sys.Providers.translate({...req,text:'a'.repeat(160)},cfg);
    await sys.Providers.translate({...req,text:'a'.repeat(1200)},cfg);
    await sys.Providers.translate({...req,localReady:false},cfg);
    await sys.Providers.translate(req,cfg,true);
  }
  assert.deepEqual(timeouts,[3500,7000,30000,30000,30000,3500,7000,30000,30000,30000]);
});
