// Optional offline browser tests. Run with playwright-core and its Chromium installed.
// Isolated profile, synthetic text, fake network responses. No account or real credentials.
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const root = process.env.TEST_EXTENSION || path.resolve(__dirname,'..');

async function run() {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium',
    ...(process.env.TEST_CHROMIUM ? { executablePath: process.env.TEST_CHROMIUM } : {}),
    args: ['--disable-extensions-except=' + root,'--load-extension=' + root],
    viewport: { width: 1240, height: 900 }
  });
  const errors = [];
  const network = [];
  ctx.setDefaultTimeout(6500);
  const shot = async (page, file, selector) => {
    if (!process.env.TEST_SHOTS) return;
    const target = selector ? page.locator(selector) : page;
    await target.screenshot({animations:'disabled',path:path.join(process.env.TEST_SHOTS, file + '.png')});
  };

  try {
    ctx.on('weberror', e => errors.push(e.error().message));
    await ctx.route('**/*', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.protocol === 'chrome-extension:') return route.continue();
      if (url.hostname === 'selection.test') {
        return route.fulfill({contentType:'text/html', body:
          '<!doctype html><meta charset="utf-8"><style>body{font:23px system-ui;margin:95px;background:#f6f5ee}' +
          'button{color:red;padding:30px}select{font-size:36px}</style><p>documentation</p><p>computer</p><p hidden>hidden draft</p><p contenteditable>unsaved draft</p>'});
      }
      network.push(url.hostname);
      if (url.hostname === 'api.siliconflow.cn') return route.fulfill({status:402, json:{message:'Insufficient balance'}});
      if (url.hostname === 'open.bigmodel.cn') {
        const body = req.postDataJSON();
        const word = body.messages.at(-1).content;
        const content = { documentation:'文档', '文档':'document', document:'文档', apple:'苹果' }[word] || '译文';
        return route.fulfill({json:{ choices:[{message:{content}}] }});
      }
      return route.abort();
    });
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    const base = new URL(worker.url()).origin;
    const ext = base === 'null' ? worker.url().replace(/\/background\.js$/,'') : base;
    const opts = await ctx.newPage();
    // Use a deterministic translator even when Chromium has no installed language packs.
    await ctx.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:') return;
      Object.defineProperty(globalThis,'Translator',{value: {
        availability:async () => 'available',
        create:async pair => ({
          translate:async text => [pair.sourceLanguage, pair.targetLanguage, text].join('-'),
          destroy() {}
        })
      }});
    });
    await opts.goto(ext + '/options.html');
    await opts.locator('#primaryEngine option').first().waitFor({state:'attached'});
    assert.equal(await opts.locator('#targetLang option').count(),110);
    assert.equal(await opts.locator('#smartReverse').isChecked(),true);
    await shot(opts,'general');
    await opts.locator('#targetLang + button').click();
    await opts.locator('.language-menu input').fill('Japanese');
    await opts.locator('.language-menu [role=option]').click();
    assert.equal(await opts.locator('#targetLang').inputValue(),'ja');
    await opts.locator('#cancelBtn').click();
    await opts.locator('nav [href="#engines"]').click();
    await opts.locator('[data-category="free"]').click();
    const visibleEngines = () => opts.locator('.provider:visible input[name=engine]').evaluateAll(els => els.map(e=>e.value));
    assert.deepEqual(await visibleEngines(),['glm','openrouter','silicon']);
    await opts.locator('[data-category="all"]').click();
    await opts.locator('input[value=glm]').check();
    await opts.locator('#glm-key').fill('mock-token');
    await opts.locator('#fields-glm .test').click();
    await opts.locator('#fields-glm .status').filter({hasText:'苹果'}).waitFor();
    await opts.locator('input[value=silicon]').check();
    await opts.locator('#silicon-key').fill('mock-token-2');
    await opts.locator('#silicon-model').fill('custom-model');
    await opts.locator('[data-category="free"]').click();
    assert.deepEqual(await visibleEngines(),['glm','openrouter']);
    await opts.locator('[data-category="all"]').click();
    await opts.locator('#fields-silicon').getByText('使用默认模型').click();
    await opts.locator('input[value=google]').uncheck();
    await opts.locator('#enginePrimary').selectOption('silicon');
    await opts.locator('#saveBtn').click();
    await opts.getByText('设置已保存',{exact:true}).waitFor();
    await opts.reload();
    await opts.locator('#enginePrimary option').first().waitFor({state:'attached'});
    assert.equal(await opts.locator('#enginePrimary').inputValue(),'silicon');
    await opts.locator('#fields-glm').locator('..').locator('.provider-toggle').click();
    await opts.evaluate(()=>window.scrollTo(0,0));
    await shot(opts,'engines');
    await opts.locator('nav [href="#display"]').click();
    await opts.locator('#theme').selectOption('dark');
    await shot(opts,'appearance');
    await opts.setViewportSize({width:420,height:840});
    assert(await opts.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await opts.locator('nav [href="#engines"]').click();
    assert(await opts.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log('PASS settings, provider isolation, draft test, permissions, mobile layout and saved preferences');

    const popup = await ctx.newPage();
    await popup.setViewportSize({width:402,height:590});
    await popup.goto(ext + '/popup.html');
    await popup.locator('#engineSelect option').first().waitFor({state:'attached'});
    await popup.locator('#inputText').fill('documentation');
    await popup.locator('#translateBtn').click();
    await popup.locator('#resultBox').filter({hasText:'文档'}).waitFor();
    assert.match(await popup.locator('#detectedChip').innerText(),/智谱/);
    await popup.locator('summary').click();
    assert.match(await popup.locator('#reasons').innerText(),/402/);
    await shot(popup,'popup','body');
    assert(await popup.evaluate(() => document.body.scrollHeight <= 600));
    await popup.locator('#swapBtn').click();
    await popup.locator('#resultBox').filter({hasText:'document'}).waitFor();
    assert.equal(await popup.locator('#targetLang').inputValue(),'en');
    await popup.locator('#historyBtn').click();
    await popup.locator('.reuse').first().waitFor();
    await popup.locator('#historyQuery').fill('documentation');
    await popup.locator('.reuse').first().click();
    assert.equal(await popup.locator('#inputText').inputValue(),'documentation');
    console.log('PASS popup, fallback status, swap and history');

    const page = await ctx.newPage();
    await page.goto('https://selection.test/');
    await page.getByText('documentation',{exact:true}).dblclick({position:{x:54,y:14}});
    assert.equal((await page.evaluate(() => getSelection().toString())).trim(),'documentation');
    await page.locator('#st-translate-icon').click();
    const result = page.locator('.st-primary-result .st-translated-content');
    await result.filter({hasText:'文档'}).waitFor();
    await shot(page,'bubble','#st-translate-popup');
    await page.locator('.st-btn-swap').click();
    await result.filter({hasText:'document'}).waitFor();
    assert.equal(await page.locator('.st-from').inputValue(),'zh');
    await page.locator('.st-btn-swap').click();
    await result.filter({hasText:'文档'}).waitFor();
    await page.locator('.st-btn-pin').click();
    await page.locator('.st-btn-pin').click();
    const beforeCapture = network.length;
    await page.locator('.st-btn-screenshot').click();
    await page.locator('#st-screenshot-preview').waitFor();
    assert.doesNotMatch(await page.locator('#st-screenshot-preview').innerHTML(),/data:image/);
    await page.locator('.st-screenshot-confirm').evaluate(node => node.click());
    assert.equal(await page.locator('.st-screenshot-confirm').isEnabled(),true);
    await page.locator('.st-screenshot-cancel').click();
    assert.equal(network.length,beforeCapture);
    console.log('PASS screenshot preview, reject scripted confirmation and cancel without upload');
    const beforePage = network.length;
    await page.locator('.st-btn-fullpage').click();
    await page.locator('.st-fullpage-stats').filter({hasText:'已完成 2 段，失败 0 段'}).waitFor();
    assert.deepEqual(network.slice(beforePage),['api.siliconflow.cn','open.bigmodel.cn','open.bigmodel.cn']);
    await page.locator('.st-btn-translated').click();
    assert.equal(await page.locator('.st-fullpage-source').first().isVisible(),false);
    await page.locator('.st-fullpage-close').click();
    console.log('PASS full page retains working fallback for subsequent paragraphs');

    await opts.setViewportSize({width:1240,height:900});
    await opts.locator('nav [href="#privacy"]').click();
    const downloaded = opts.waitForEvent('download');
    await opts.locator('#exportSettingsBtn').click();
    const file = await downloaded;
    const backup = require('node:fs').readFileSync(await file.path(),'utf8');
    assert.doesNotMatch(backup,/mock-token|documentation|providerOptions|engineConfigs|ocrKey|glm-model|translationHistory/);
    assert.equal(JSON.parse(backup).primaryEngine,'silicon');
    const draft = {...JSON.parse(backup), engines:['local'], primaryEngine:'local', ocrKey:'ignored',
      engineConfigs:{'glm-key':'ignored'}, providerOptions:{'glm-key':'ignored'}};
    await opts.locator('#importFile').setInputFiles({name:'settings.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(draft))});
    await opts.waitForURL('**/options.html#engines');
    assert.equal(await opts.locator('#enginePrimary').inputValue(),'local');
    assert.equal(await opts.locator('#glm-key').inputValue(),'mock-token');
    assert.equal(await opts.locator('#ocrKey').inputValue(),'');
    await opts.locator('#cancelBtn').click();
    assert.equal(await opts.locator('#enginePrimary').inputValue(),'silicon');
    console.log('PASS privacy-safe preferences export and staged import with cancel');

    await opts.locator('nav [href="#general"]').click();
    await opts.locator('#localOnly').click();
    await opts.locator('#saveBtn').click();
    await opts.getByText('设置已保存',{exact:true}).waitFor();
    const beforeLocal = network.length;
    await popup.reload();
    await popup.locator('#engineSelect option').first().waitFor({state:'attached'});
    assert.equal(await popup.locator('#engineSelect option').count(),1);
    assert.equal(await popup.locator('#engineSelect').inputValue(),'local');
    await popup.locator('#inputText').fill('苹果');
    await popup.locator('#inputText').press('Enter');
    await popup.locator('#resultBox').filter({hasText:'zh-en-苹果'}).waitFor();
    await popup.locator('#swapBtn').click();
    await popup.locator('#resultBox').filter({hasText:'en-zh-zh-en-苹果'}).waitFor();
    assert.equal(network.length,beforeLocal);
    console.log('PASS local-only mode, automatic Chinese direction and swap without online requests');
    assert.equal(await page.locator('#st-translate-popup').count(),0);
    assert.deepEqual(errors, []);
    assert(network.length > 3 && network.every(host => ['open.bigmodel.cn','api.siliconflow.cn'].includes(host)));
    console.log('PASS unpacked MV3 extension, background, selection icon, repeated swaps and pin');
  } catch (err) {
    console.error('Page exceptions',errors,'Requested hosts',network);
    throw err;
  } finally { await ctx.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
