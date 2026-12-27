const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const languages = { en: '英语', zh: '中文' };
const config = { 'silicon-key': ' test-key ', 'silicon-model': 'deepseek-ai/DeepSeek-V3' };
const ok = { ok: true, status: 200, json: { choices: [{ message: { content: ' 苹果 ' } }] } };

function silicon(...responses) {
  const requests = [];
  const ProviderHTTP = { send: async (url, options) => {
    requests.push({url, options});
    return responses.shift();
  } };
  const api = vm.runInNewContext(read('catalog.js') + read('siliconflow.js') + '\nSiliconFlow', { ProviderHTTP });
  const translate = (settings = config, options) => api.translate(settings, 'apple', 'auto', 'zh', languages, options);
  return { requests, translate };
}

test('插件的三个入口均先加载共用引擎，所有脚本可解析', () => {
  const entries = [manifest.content_scripts[0].js];
  for (const html of [manifest.action.default_popup, manifest.options_page]) {
    entries.push(Array.from(read(html).matchAll(/<script src="([^"]+)"/g), match => match[1]));
  }
  for (const files of entries) {
    assert.deepEqual(files.slice(0, 3), ['catalog.js', 'local-translate.js', 'translation.js']);
    new vm.Script(files.map(read).join('\n'));
  }
  const worker = read(manifest.background.service_worker);
  const modules = Array.from(worker.split('\n')[0].matchAll(/'([^']+.js)'/g), item => item[1]);
  assert.ok(modules.includes('providers.js'));
  new vm.Script([...modules.map(read), worker].join('\n'));
});

test('默认混元翻译只发送一次请求，密钥不进入 URL 或消息体', async () => {
  const { translate, requests } = silicon(ok);
  const result = await translate({ 'silicon-key': ' test-key ' });
  assert.equal(result.translatedText, '苹果');
  assert.equal(requests.length, 1);
  const { url, options } = requests[0];
  assert.equal(url, 'https://api.siliconflow.cn/v1/chat/completions');
  assert.equal(options.headers.Authorization, 'Bearer test-key');
  assert.equal(options.redirect, 'error');
  assert.ok(!options.body.includes('test-key'));
  const body = JSON.parse(options.body);
  assert.equal(body.model, 'tencent/Hunyuan-MT-7B');
  assert.deepEqual(body.messages.map(m => m.role), ['user']);
  assert.match(body.messages[0].content, /中文.*\n\napple$/);
});

test('保留可用的原模型和自定义模型', async () => {
  for (const model of [config['silicon-model'], 'custom/model']) {
    const { translate, requests } = silicon(ok);
    const result = await translate({ ...config, 'silicon-model': ' ' + model + ' ' });
    assert.equal(result.fallback, false);
    assert.equal(JSON.parse(requests[0].options.body).model, model);
  }
});

test('鉴权、欠费、权限、限流均明确提示，不回显敏感信息或切换模型重复计账', async () => {
  for (const [status, reason] of [[401, 'API Key'], [402, '余额不足'], [403, '权限'], [429, '频繁']]) {
    const { translate, requests } = silicon({ ok: false, status, json: { message: 'test-key' } }, ok);
    await assert.rejects(translate(), err => {
      assert.match(err.message, new RegExp('HTTP ' + status + '.*' + reason));
      assert.doesNotMatch(err.message, /test-key/);
      return true;
    });
    assert.equal(requests.length, 1);
  }
});

test('旧默认模型下线可切换一次，设置页测试及自定义模型只测原模型', async () => {
  const disabled = { ok: false, status: 403, json: { message: 'Model disabled' } };
  const { translate, requests } = silicon(disabled, ok);
  const result = await translate();
  assert.equal(result.fallback, true);
  assert.equal(result.model, 'tencent/Hunyuan-MT-7B');
  assert.equal(requests.length, 2);
  await assert.rejects(silicon(disabled, ok).translate(config, { allowFallback: false }), /已停用/);
  await assert.rejects(silicon(disabled, ok).translate({ ...config, 'silicon-model': 'other/id' }), /已停用/);
});

test('无密钥、后台超时或空译文不会误报成功', async () => {
  const { translate, requests } = silicon();
  await assert.rejects(translate({ 'silicon-key': '  ' }), /填写/);
  assert.equal(requests.length, 0);
  await assert.rejects(silicon({ error: '请求超时' }).translate(), /超时/);
  await assert.rejects(silicon({ ok: true, json: { choices: [] } }).translate(), /有效译文/);
});

test('本地翻译支持中英双向、用后释放，不在普通划词时自动下载', async () => {
  const events = [];
  const Translator = {
    availability: async () => 'available',
    create: async ({ sourceLanguage, targetLanguage }) => {
      events.push(sourceLanguage + '-' + targetLanguage);
      return { translate: async word => word === 'apple' ? '苹果' : 'apple', destroy: () => events.push('destroy') };
    }
  };
  const local = vm.runInNewContext(read('catalog.js') + read('local-translate.js') + '\nLocalTranslate', { Translator });
  assert.equal((await local.translate('apple', 'auto', 'zh')).translatedText, '苹果');
  assert.equal((await local.translate('苹果', 'auto', 'en')).translatedText, 'apple');
  Translator.availability = async () => 'downloadable';
  await assert.rejects(local.translate('apple', 'en', 'zh'), /语言包/);
  assert.deepEqual(events, ['en-zh', 'destroy', 'zh-en', 'destroy']);
});

test('点击翻译图标或面板时不会重新读取选区或覆盖语言方向', () => {
  const listeners = {};
  const context = vm.createContext({
    chrome: {
      storage: { sync: { get: async defaults => defaults } },
      runtime: { getManifest: () => manifest, onMessage: { addListener() {} } }
    },
    window: { addEventListener() {} },
    document: { addEventListener: (name, fn) => { listeners[name] = fn; } },
    setTimeout: () => assert.fail('弹窗操作不应启动新一轮划词')
  });
  for (const file of manifest.content_scripts[0].js) vm.runInContext(read(file), context);
  for (const id of ['#st-translate-icon', '#st-translate-popup']) {
    listeners.mouseup({ target: { closest: selector => selector.includes(id) } });
  }
});

test('主引擎为本地时不发网络请求，硅基流动 402 后只尝试已启用的本地引擎', async () => {
  const requests = [];
  const copied = [];
  let onMessage;
  const settings = { primaryEngine: 'local', engines: ['local', 'silicon'], engineConfigs: config };
  const chrome = {
    runtime: {
      onMessage: { addListener: fn => { onMessage = fn; } },
      getManifest: () => manifest,
      sendMessage: async message => { requests.push(message); return { error: '硅基流动（HTTP 402）账户余额不足' }; }
    },
    storage: { sync: { get: async defaults => Object.fromEntries(
      Object.entries(defaults).map(([key, value]) => [key, settings[key] ?? value])
    ) } }
  };
  const context = vm.createContext({
    chrome, window: { addEventListener() {} }, document: { addEventListener() {}, createElement: () => ({}), body: { appendChild() {} } },
    setTimeout() {},
    navigator: { clipboard: { writeText: value => copied.push(value) } },
    Translator: {
      availability: async () => 'available',
      create: async () => ({ translate: async () => '文档', destroy() {} })
    }
  });
  for (const file of manifest.content_scripts[0].js) vm.runInContext(read(file), context);
  for (const primaryEngine of ['local', 'silicon']) {
    settings.primaryEngine = primaryEngine;
    onMessage({ action: 'copy-translation', text: 'documentation' }, {}, () => {});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, primaryEngine === 'local' ? 0 : 1);
  }
  assert.deepEqual(copied, ['文档', '文档']);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ action:'translate-online', id:'silicon', text:'documentation', from:'auto', to:'zh', localReady:true }]);
});

test('本地回退跨划词、互换和阅读复用，超时后恢复，不覆盖设置和手动测试', async () => {
  let now = 1, changed, available = true;
  const calls = [];
  const { Translation, Catalog } = vm.runInNewContext(read('catalog.js') + read('local-translate.js') +
    read('translation.js') + '\n({ Translation, Catalog })', {
    Date: { now: () => now },
    Translator: {
      availability: async () => available ? 'available' : 'unavailable',
      create: async () => ({ translate: async word => word === '文档' ? 'document' : '文档', destroy() {} })
    },
    chrome: {
      storage: { onChanged: { addListener(fn) { changed = fn; } } },
      runtime: { sendMessage: async req => { calls.push(req); return { error:'硅基流动请求超时' }; } }
    }
  });
  const cfg = Catalog.prefs({ engines:['silicon','local','glm'] });
  const run = (from='en',to='zh',opts) => Translation.translate(cfg,from === 'en' ? 'documentation' : '文档',from,to,opts);
  assert.equal((await run()).id,'local');
  assert.equal(calls[0].localReady,true);
  changed({translationHistory:{}});
  assert.equal((await run('zh','en')).translatedText,'document');
  assert.match((await run()).errors[0],/近期失败/);
  assert.equal(calls.length,1);
  assert.equal(cfg.primaryEngine,'silicon');
  await assert.rejects(run('en','zh',{fallback:false}),/超时/);
  assert.equal(calls[1].localReady,undefined);
  now += 91000;
  await run();
  assert.equal(calls.length,3);
  changed({providerOptions:{}});
  await run();
  assert.equal(calls.length,4);
  available = false;
  await assert.rejects(run(),/超时/);
  assert.deepEqual(calls.slice(4).map(x=>x.id),['silicon','glm']);
  assert.equal(calls[4].localReady,undefined);
});
