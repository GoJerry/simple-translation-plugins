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
  const requests = [];
  const scans = [];
  let delayNextParagraph;
  ctx.setDefaultTimeout(15000);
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
      if (url.protocol === 'chrome-extension:' || (url.protocol === 'chrome:' && url.hostname === 'resources')) return route.continue();
      if (url.hostname === 'selection.test' && url.pathname === '/sample.pdf') {
        return route.fulfill({contentType:'application/pdf',body:require('./document-smoke.cjs').pdfFixture()});
      }
      if (url.hostname === 'selection.test' && url.pathname === '/long') {
        const scrollStyle = url.search ? 'height:580px;overflow-y:auto' : '';
        const paragraphs = Array.from({length:32},(_, i) =>
          '<p id="p' + i + '">Chapter ' + i + '. The <a href="#trail">trail</a> through the valley follows the river bank. After the rain stopped, we took a break by the bridge and listened to the birds in the distance.</p>');
        return route.fulfill({contentType:'text/html',body:
          '<!doctype html><meta charset="utf-8"><style>body{margin:0;color:#243238;background:#fcfcfa;font:20px/1.7 Georgia,serif}' +
          'main{max-width:720px;margin:auto;padding:0 40px;overflow-anchor:none;' + scrollStyle + '}' +
          'header{position:sticky;top:0;padding:20px 64px;background:#fcfcfa;border-bottom:1px solid #ddd;color:#344a42;font:600 17px system-ui}' +
          'p{margin:0 0 20px;padding:7px 0;scroll-margin-top:98px}a{color:#086454}</style>' +
          '<header>Field notes &nbsp; / &nbsp; A walk along the river</header><main>' + paragraphs.join('') +
          '<img alt="Sample" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main>'});
      }
      if (url.hostname === 'selection.test') {
        return route.fulfill({contentType:'text/html', body:
          '<!doctype html><meta charset="utf-8"><style>body{font:23px system-ui;margin:95px;background:#f6f5ee}' +
          'button{color:red;padding:30px}select{font-size:36px}</style><p>documentation</p><p>computer</p><p hidden>hidden draft</p><p contenteditable>unsaved draft</p>'});
      }
      if (url.hostname === 'api.ocr.space') {
        const image = new URLSearchParams(req.postData()).get('base64Image');
        scans.push(image?.startsWith('data:image/jpeg;base64,'));
        return route.fulfill({json:{ParsedResults:[{ParsedText:'Recognized text'}]}});
      }
      network.push(url.hostname);
      if (url.hostname === 'api.siliconflow.cn') return route.fulfill({status:402, json:{message:'Insufficient balance'}});
      if (url.hostname === 'open.bigmodel.cn') {
        const body = req.postDataJSON();
        const word = body.messages.at(-1).content;
        requests.push(word);
        if (delayNextParagraph && /^Chapter /.test(word)) {
          const delay = delayNextParagraph;
          delayNextParagraph = null;
          delay.started();
          await delay.wait;
        }
        const content = /^Chapter /.test(word) ? '穿过山谷的步道沿着河岸延伸。雨停后，我们在桥边歇了一会儿，听远处的鸟鸣。' : {
          documentation:'文档', Documentation:'文档', '文档':'document', document:'文档', apple:'苹果',
          Translation:'翻译', 'We took a walk along the river after lunch.':'午饭后，我们沿着河边散步。',
          'A quiet reading room is on the first floor.':'一楼有一间安静的阅览室。',
          'The library opens at nine every morning.':'图书馆每天早上九点开门。'
        }[word] || '译文';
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
    await page.locator('.st-reader-status').filter({hasText:'已完成 2/2'}).waitFor();
    assert.equal(await page.locator('.st-inline-output').count(),2);
    assert.match(await page.locator('.st-reader-status').innerText(),/智谱/);
    assert.equal(await page.locator('#st-fullpage-overlay').count(),0);
    await shot(page,'inline');
    assert.deepEqual(network.slice(beforePage),['api.siliconflow.cn','open.bigmodel.cn','open.bigmodel.cn']);
    await page.locator('.st-reader-original').click();
    assert.equal(await page.locator('.st-inline-output').first().isVisible(),false);
    await page.locator('.st-reader-translated').click();
    assert.equal(await page.locator('.st-inline-output').first().isVisible(),true);
    await page.locator('.st-reader-close').click();
    assert.equal(await page.locator('[data-st-reading], .st-inline-output').count(),0);
    console.log('PASS full page retains working fallback for subsequent paragraphs');

    for (const nested of [false, true]) {
      const doc = page.locator('#p16');
      await page.goto('https://selection.test/long' + (nested ? '?pane=yes' : ''));
      await doc.evaluate(el => {
        window.savedLink = el.querySelector('a');
        el.scrollIntoView({block:'start'});
      });
      const top = async () => Math.round((await doc.boundingBox()).y);
      const startY = await top();
      const countBefore = requests.length;
      await doc.dblclick({position:{x:31,y:19}});
      await page.locator('#st-translate-icon').click();
      await page.locator('.st-translated-content').first().waitFor();
      await page.locator('.st-btn-fullpage').click();
      const expectStable = async step => {
        const y = await top();
        assert.ok(Math.abs(y - startY) <= 1,step + ' at y=' + y + ' expected ' + startY + ' nested=' + nested);
      };
      await doc.locator('.st-inline-output').waitFor();
      await expectStable('activation');
      assert(!requests.slice(countBefore).some(text=>text.startsWith('Chapter 1. ')));
      await page.locator('.st-reader-fold').click();
      assert.equal(await page.locator('.st-reader-close').isVisible(),false);
      await page.locator('.st-reader-fold').click();
      await page.locator('.st-reader-pause').click();
      await page.locator('.st-reader-more').click();
      await page.locator('.st-reader-all').click();
      await page.locator('.st-reader-status').filter({hasText:'已完成 32/32'}).waitFor({timeout:25000});
      await expectStable('translate above reading position');
      assert.equal(await page.locator('.st-inline-output').count(),32);
      assert.equal(await page.locator('main img').count(),1);
      await page.locator('.st-reader-original').click();
      await expectStable('original');
      await page.locator('.st-reader-translated').click();
      await expectStable('translation');
      await page.locator('.st-reader-both').click();
      await expectStable('bilingual');
      if (!nested) await shot(page,'reading');
      await page.locator('#p16').evaluate(el=>{
        const item = document.createElement('p');
        item.id = 'moreText';
        item.textContent = 'A paragraph that the site adds when you keep scrolling.';
        el.after(item);
      });
      await page.locator('#moreText .st-inline-output').waitFor();
      await page.locator('#moreText').evaluate(el=>{el.textContent='Updated as you read.';});
      await page.locator('#moreText .st-inline-output').waitFor();
      assert.equal(await page.locator('#moreText .st-inline-output').count(),1);
      await page.keyboard.press('Escape');
      await page.locator('#st-page-tools').waitFor({state:'detached'});
      assert.equal(await page.locator('.st-inline-output,[data-st-reading]').count(),0);
      assert(await doc.evaluate(el=>el.querySelector('a')===window.savedLink));
      await expectStable('exit');
      const rootName = nested ? 'scrolling pane' : 'document';
      console.log('PASS ' + rootName + ' viewport priority, scroll anchoring, mode switches, original links, live paragraphs and exit (' + startY + 'px -> ' + await top() + 'px)');
    }

    await page.goto('https://selection.test/long');
    const appParagraph = page.locator('#p16');
    await appParagraph.evaluate(el=>el.scrollIntoView());
    await appParagraph.dblclick({position:{x:31,y:19}});
    await page.locator('#st-translate-icon').click();
    await page.locator('.st-translated-content').first().waitFor();
    let started, release;
    const start = new Promise(resolve=>{started=resolve;});
    delayNextParagraph = {started,wait:new Promise(resolve=>{release=resolve;})};
    await page.locator('.st-btn-fullpage').click();
    await start;
    const next = page.locator('#p25');
    await next.evaluate(el=>el.scrollIntoView());
    const y = (await next.boundingBox()).y;
    release();
    await next.locator('.st-inline-output').waitFor();
    assert.ok(Math.abs((await next.boundingBox()).y - y) < 2);
    await page.locator('.st-reader-close').click();
    assert.ok(Math.abs((await next.boundingBox()).y - y) < 2);
    console.log('PASS late response above the viewport keeps the newly scrolled paragraph in place');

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

    await require('./document-smoke.cjs').documents({ctx,ext,network,shot,scans});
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
    console.error('Page exceptions',errors,'Requested hosts',[...new Set(network)],'mock completions',requests.length);
    for (const p of ctx.pages()) {
      if (p.url().startsWith('https://selection.test/')) {
        console.error('Selection UI',await p.locator('#st-translate-popup,#st-page-tools').allInnerTexts());
      }
    }
    throw err;
  } finally { await ctx.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
