(async () => {
  'use strict';
  const { $, toast } = UI;
  const { engines, ids, languages } = Catalog;
  const panels = ['general','engines','display','privacy'];
  const settings = [
    ['commonToggles','autoSelection','工具栏自动带入选区','打开工具栏时直接翻译当前网页中选中的文字。'],
    ['policyToggles','showMultipleTranslations','同时显示多个引擎的翻译结果','划词时并行请求全部已启用引擎，可能产生多笔费用。'],
    ['policyToggles','allowFallback','失败时自动切换','单结果、工具栏和全文翻译可依次尝试已启用的备用引擎。'],
    ['actionToggles','enableShortcut','翻译快捷键','默认 Ctrl + Shift + F，可在 Chrome 扩展快捷键中修改。'],
    ['actionToggles','enableContextMenu','右键翻译菜单','翻译、复制译文或朗读选区。'],
    ['actionToggles','autoCopy','自动复制译文','翻译成功后复制主结果。'],
    ['actionToggles','enableTTS','朗读按钮','使用浏览器语音朗读原文或译文。'],
    ['actionToggles','autoPlay','自动朗读译文','翻译完成后朗读主结果。'],
    ['actionToggles','enableHover','按住 Alt 悬停取词','按住 Alt 并停在单词上触发翻译，避免移动鼠标时重复请求。'],
    ['extraToggles','enableFullPage','全文翻译','在网页原位置随阅读翻译，可切换原文、双语、译文，或手动译完全文。'],
    ['extraToggles','enableScreenshot','截图翻译','截取当前可见区域，确认后上传至 OCR.space。'],
    ['privacyToggles','enableHistory','保存翻译历史','仅在本设备保留最近 100 条记录，可从工具栏搜索。']
  ];
  for (const [parent,id,label,note] of settings) {
    const row = document.createElement('div');
    row.className = 'setting';
    row.innerHTML = '<div><label for="' + id + '">' + label + '</label><p>' + note + '</p></div>' +
      '<input id="' + id + '" type="checkbox">';
    $(parent).append(row);
  }
  const ocr = { chs:'简体中文', cht:'繁体中文', eng:'英语', jpn:'日语', kor:'韩语', fre:'法语',
    ger:'德语', spa:'西班牙语', rus:'俄语', ara:'阿拉伯语', ita:'意大利语', por:'葡萄牙语' };
  for (const [code,name] of Object.entries(ocr)) $('ocrLang').add(new Option(name,code));
  const pickers = { sourceLang: UI.picker('sourceLang',true), targetLang: UI.picker('targetLang'), reverseLang: UI.picker('reverseLang') };
  const inputKeys = Object.keys(Catalog.defaults).filter(key => $(key)?.matches('input,select') && key !== 'primaryEngine');
  const fieldLabels = { appid:'应用 ID', key:'API Key', type:'API 套餐', model:'模型 ID', workspace:'北京业务空间 ID', region:'资源区域' };
  const fieldHints = { appid:'填写应用 ID', key:'填写密钥', workspace:'可选，留空使用兼容域名', region:'例如 eastasia，全球资源可留空' };
  const monograms = { local:'', glm:'智', microsoft:'M', baidu:'百', silicon:'硅', gemini:'G', openrouter:'OR',
    groq:'g', qwen:'千', deepseek:'D', openai:'AI', deepl:'DL', google:'G', mymemory:'M', libre:'L', lingva:'Li', youdao:'有' };
  const cards = new Map();
  let baseline, savedFields, enabled, primary, filter = 'all', dirty = false, saving = false;
  $('version').textContent = 'v' + chrome.runtime.getManifest().version;

  function addProvider(id) {
    const spec = engines[id];
    const card = document.createElement('article');
    card.className = 'provider';
    card.dataset.group = spec.group;
    const tier = spec.plan.startsWith('免费') || id === 'local' ? 'free' : spec.plan === '按量计费' ? 'paid' : '';
    card.innerHTML = '<div class="provider-header"><button type="button" class="provider-toggle" aria-expanded="false" aria-controls="fields-' + id + '">' +
      '<span class="monogram">' + (monograms[id] || Icons.svg('laptop',21)) + '</span>' +
      '<span class="provider-copy"><span><strong>' + spec.name + '</strong><span class="pill ' + tier + '">' + spec.plan +
      '</span><span class="pill main" hidden>主引擎</span></span><span class="description"></span></span>' + Icons.svg('down',16) +
      '</button><button class="primary-choice" hidden>设为主引擎</button>' +
      '<input name="engine" aria-label="启用' + spec.name + '" type="checkbox" value="' + id + '"></div>' +
      '<div class="provider-body" id="fields-' + id + '" hidden><p></p><div class="fields"></div>' +
      '<div class="row"><button class="secondary test">测试翻译</button></div><p class="status" role="status"></p></div>';
    const head = card.querySelector('.provider-toggle');
    const body = card.querySelector('.provider-body');
    const check = card.querySelector('input');
    const status = card.querySelector('.status');
    const test = card.querySelector('.test');
    const promote = card.querySelector('.primary-choice');
    const section = card.querySelector('.fields');
    const row = body.querySelector('.row');
    body.querySelector('p').textContent = spec.note;
    const expand = open => {
      head.setAttribute('aria-expanded',String(open));
      body.hidden = !open;
      card.classList.toggle('open',open);
    };
    head.onclick = () => expand(body.hidden);
    for (const name of spec.fields) {
      const key = id + '-' + name;
      const field = document.createElement('div');
      field.className = 'field';
      const label = document.createElement('label');
      label.textContent = fieldLabels[name];
      label.htmlFor = key;
      const control = document.createElement(name === 'type' ? 'select' : 'input');
      control.id = key;
      control.dataset.key = key;
      if (name === 'type') {
        control.add(new Option('API Free','free'));
        control.add(new Option('付费 API','pro'));
      } else {
        control.type = name === 'key' ? 'password' : 'text';
        control.autocomplete = 'off';
        control.spellcheck = false;
        control.maxLength = name === 'key' ? 1800 : 160;
        control.placeholder = name === 'model' ? spec.model : fieldHints[name];
      }
      field.append(label,control);
      section.append(field);
    }
    section.hidden = !spec.fields.length;
    if (spec.model) {
      const reset = document.createElement('button');
      reset.className = 'secondary';
      reset.textContent = '使用默认模型';
      reset.onclick = () => {
        const control = $(id + '-model');
        control.value = '';
        control.dispatchEvent(new Event('input',{ bubbles: true }));
        status.textContent = '将使用 ' + spec.model;
      };
      row.append(reset);
    }
    if (spec.url || id === 'local') {
      const link = document.createElement('a');
      link.href = spec.url || '#general';
      if (spec.url) { link.target = '_blank'; link.rel = 'noreferrer'; }
      link.textContent = id === 'local' ? '准备语言包' : '申请与说明';
      link.insertAdjacentHTML('beforeend',Icons.svg('link',13));
      row.append(link);
    }
    const state = { card, check, head, expand, status, promote, test, ticket: 0 };
    cards.set(id, state);
    section.oninput = () => {
      state.ticket++;
      status.textContent = '';
      status.className = 'status';
      renderCard(id);
    };
    test.onclick = () => testProvider(id);
    check.onchange = () => {
      enabled = check.checked ? [...enabled, id] : enabled.filter(key => key !== id);
      if (!enabled.includes(primary)) primary = enabled[0] || '';
      if (check.checked && !configured(id)) expand(true);
      updateEngines();
      mark();
    };
    promote.onclick = () => {
      primary = id;
      updateEngines();
      mark();
    };
    $('engineList').append(card);
  }

  const configured = id => engines[id].required.every(key => Boolean($(key).value.trim()));
  const modelName = id => $(id + '-model')?.value.trim() || engines[id].model;
  function renderCard(id) {
    const { card, check, promote } = cards.get(id);
    const spec = engines[id];
    check.checked = enabled.includes(id);
    promote.hidden = !check.checked || primary === id;
    card.querySelector('.main').hidden = primary !== id;
    const label = !configured(id) ? '待配置' : spec.required.length ? '已填写' : '';
    card.querySelector('.description').textContent = spec.model
      ? modelName(id) + ' · ' + label : (label ? label + ' · ' : '') + spec.note;
    const badge = card.querySelector('.pill');
    const custom = spec.model && modelName(id) !== spec.model;
    badge.textContent = custom ? '自选模型' : spec.plan;
    badge.classList.toggle('free', !custom && (spec.plan.startsWith('免费') || id === 'local'));
  }

  function updateEngines() {
    $('enabledCount').textContent = enabled.length;
    for (const name of ['primaryEngine','enginePrimary']) {
      const select = $(name);
      select.replaceChildren();
      for (const id of enabled) select.add(new Option(engines[id].name,id));
      if (!enabled.length) select.add(new Option('请先启用引擎',''));
      select.value = primary;
      select.disabled = !enabled.length;
    }
    ids.forEach(renderCard);
    const fallbacks = enabled.filter(id => id !== primary).map(id => engines[id].name);
    const rule = !primary ? '至少启用一个引擎。' : !fallbacks.length ? '仅使用当前引擎。'
      : $('showMultipleTranslations').checked ? '划词时会发送给全部 ' + enabled.length + ' 个引擎。'
      : $('allowFallback').checked ? '失败后依次尝试 ' + fallbacks.join(' → ') : '只向主引擎发送原文。';
    $('engineHint').textContent = $('policyText').textContent = rule;
    $('showMultipleTranslations').disabled = $('allowFallback').disabled = !fallbacks.length;
    applyFilter();
  }

  function applyFilter() {
    const query = $('searchEngine').value.trim().toLowerCase();
    let count = 0;
    for (const id of ids) {
      const spec = engines[id];
      const model = modelName(id);
      const plan = model === spec.model ? spec.plan : '自选模型';
      const matches = filter === 'all' || filter === spec.group ||
        (filter === 'free' && plan === '免费模型') ||
        (filter === 'enabled' && enabled.includes(id)) || (filter === 'keyless' && !spec.required.length);
      const search = [spec.name, id, model, plan].join(' ').toLowerCase();
      const { card } = cards.get(id);
      card.hidden = !matches || !search.includes(query);
      if (!card.hidden) count++;
    }
    $('noMatch').hidden = count !== 0;
  }

  async function testProvider(id) {
    const item = cards.get(id);
    const ticket = ++item.ticket;
    const { status, test } = item;
    const cfg = Object.fromEntries(engines[id].fields.map(name => {
      const key = id + '-' + name;
      return [key, $(key).value.trim()];
    }));
    status.textContent = '正在测试…';
    status.className = 'status busy';
    test.disabled = true;
    try {
      const result = await Translation.one(id,'apple','en','zh',cfg);
      if (ticket !== item.ticket) return;
      status.textContent = '测试成功 · apple → ' + result.translatedText;
      status.className = 'status';
    } catch (e) {
      if (ticket !== item.ticket) return;
      status.className = 'status fail';
      status.textContent = e.message;
    } finally { test.disabled = false; }
  }

  ids.forEach(addProvider);
  $('searchEngine').oninput = applyFilter;
  $('categories').onclick = event => {
    if (!event.target.dataset.category) return;
    filter = event.target.dataset.category;
    for (const btn of $('categories').children) btn.setAttribute('aria-pressed', String(btn === event.target));
    applyFilter();
  };
  for (const name of ['primaryEngine','enginePrimary']) $(name).onchange = e => {
    primary = e.target.value;
    updateEngines();
  };

  function mark(value = true) {
    dirty = value;
    $('saveBtn').disabled = !dirty || saving;
    $('cancelBtn').hidden = !dirty;
    $('saveState').textContent = dirty ? '未保存' : '';
  }
  function read() {
    const cfg = { primaryEngine: primary, engines: enabled };
    for (const key of inputKeys) {
      const field = $(key);
      cfg[key] = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
    }
    return Catalog.prefs(cfg);
  }
  function preview() {
    UI.theme($('theme').value);
    document.querySelector('.mini').style.fontSize = ({ small:15, medium:17, large:20 })[$('fontSize').value] + 'px';
    $('autoPlay').disabled = !$('enableTTS').checked;
    $('hoverDelay').disabled = !$('enableHover').checked;
    $('ocrLang').disabled = $('ocrKey').disabled = !$('enableScreenshot').checked;
    $('reverseLang').nextElementSibling.disabled = !$('smartReverse').checked;
    const { from, to } = localPair();
    $('localPair').textContent = languages[from] + ' → ' + languages[to];
  }
  function localPair() {
    const to = $('targetLang').value;
    const src = $('sourceLang').value;
    return { from: src === 'auto' ? (to === 'en' ? 'zh' : 'en') : src, to };
  }
  function apply(cfg, withFields = false) {
    for (const key of inputKeys) {
      if (pickers[key]) pickers[key](cfg[key]);
      else if ($(key).type === 'checkbox') $(key).checked = cfg[key];
      else $(key).value = cfg[key];
    }
    if (withFields) {
      for (const key of Vault.fields) $(key).value = savedFields[key] || (key === 'deepl-type' ? 'free' : '');
      for (const item of cards.values()) { item.ticket++; item.status.className = 'status'; item.status.textContent = ''; }
    }
    enabled = [...cfg.engines];
    primary = cfg.primaryEngine;
    $('localStatus').textContent = '';
    preview();
    updateEngines();
  }
  function showSection() {
    const name = panels.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'general';
    for (const id of panels) {
      $(id).hidden = name !== id;
      const link = document.querySelector('nav a[href="#' + id + '"]');
      if (name === id) {
        link.setAttribute('aria-current','page');
        $('title').textContent = link.childNodes[1].textContent;
      } else link.removeAttribute('aria-current');
    }
    window.scrollTo(0,0);
    if (name === 'privacy') historyCount();
  }
  function edit(event) {
    const field = event.target;
    if (!field.matches('input:not([type=search]):not([type=file]),select')) return;
    mark();
    if (['allowFallback','showMultipleTranslations'].includes(field.id)) updateEngines();
    if (['sourceLang','targetLang'].includes(field.id)) $('localStatus').textContent = '';
    preview();
  }
  document.querySelector('main').addEventListener('input',edit);
  document.querySelector('main').addEventListener('change',edit);
  window.addEventListener('hashchange',showSection);
  $('swapBtn').onclick = () => {
    const { from, to } = localPair();
    pickers.sourceLang(to);
    pickers.targetLang(from);
    $('localStatus').textContent = '';
    preview();
    mark();
  };
  $('prepareLocal').onclick = async () => {
    const { from, to } = localPair();
    const el = $('localStatus');
    el.className = 'status';
    el.textContent = '正在检查语言包…';
    $('prepareLocal').disabled = true;
    try {
      const sample = ({ zh:'苹果', 'zh-TW':'蘋果', en:'apple', fr:'pomme', ja:'りんご', de:'Apfel', es:'manzana', ko:'사과' })[from];
      const r = await LocalTranslate.translate(sample || '1', from, to, n => { el.textContent = '正在准备语言包 ' + n + '%'; });
      el.textContent = languages[from] + ' → ' + languages[to] + ' 语言包就绪' +
        (sample ? ' · ' + sample + ' → ' + r.translatedText : '') + '。选择“仅用本地”可关闭在线翻译。';
    } catch (e) {
      el.textContent = e.message;
      el.className = 'status fail';
    } finally { $('prepareLocal').disabled = false; }
  };
  $('localOnly').onclick = () => {
    enabled = ['local'];
    primary = 'local';
    $('allowFallback').checked = $('showMultipleTranslations').checked = false;
    updateEngines();
    mark();
    toast('已选仅用本地，保存后生效');
  };

  function jump(id) {
    if (location.hash !== '#' + id) location.hash = id;
    showSection();
  }
  async function save() {
    if (!dirty || saving) return;
    if (!enabled.length) { jump('engines'); toast('请至少启用一个引擎'); return; }
    if ($('sourceLang').value === $('targetLang').value) {
      jump('general'); toast('请选择不同的源语言和目标语言'); return;
    }
    for (const key of ['maxTranslations','hoverDelay']) {
      const field = $(key);
      if (field.disabled || (field.value && field.checkValidity())) continue;
      jump('display'); field.focus(); toast('请输入 ' + field.min + ' 到 ' + field.max + ' 之间的整数'); return;
    }
    const missing = enabled.find(id => !configured(id));
    if (missing) {
      jump('engines');
      $('searchEngine').value = '';
      $('categories').firstElementChild.click();
      cards.get(missing).expand(true);
      cards.get(missing).card.scrollIntoView({ block:'center' });
      toast('请补充 ' + engines[missing].name + ' 的凭据，或关闭此引擎');
      return;
    }
    const prefs = read();
    const changes = {};
    for (const key of Vault.fields) {
      const value = $(key).value.trim();
      if (value !== (savedFields[key] || (key === 'deepl-type' ? 'free' : ''))) changes[key] = value;
    }
    saving = true;
    $('saveBtn').disabled = true;
    document.querySelector('main').inert = true;
    try {
      if (Object.keys(changes).length) await Vault.save(changes);
      await chrome.storage.sync.set(prefs);
      savedFields = { ...savedFields, ...changes };
      baseline = prefs;
      enabled = [...prefs.engines];
      updateEngines();
      mark(false);
      toast('设置已保存');
    } catch {
      toast('保存未完成，请检查扩展存储空间后重试');
    } finally {
      saving = false;
      document.querySelector('main').inert = false;
      $('saveBtn').disabled = !dirty;
    }
  }
  $('saveBtn').onclick = save;
  $('cancelBtn').onclick = () => { apply(baseline,true); mark(false); };
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  });

  async function historyCount() {
    const { translationHistory = [] } = await chrome.storage.local.get('translationHistory');
    $('historyCount').textContent = '本机已保存 ' + translationHistory.length + ' 条记录';
    $('clearHistoryBtn').disabled = !translationHistory.length;
  }
  $('clearHistoryBtn').onclick = async () => {
    if (!confirm('确定清空本机翻译历史？此操作无法撤销。')) return;
    await chrome.storage.local.remove('translationHistory');
    await historyCount();
    toast('历史已清空');
  };
  $('resetSettingsBtn').onclick = () => {
    apply(Catalog.prefs(Catalog.defaults));
    mark();
    toast('已恢复默认偏好，密钥和历史保留。保存后生效');
  };
  $('exportSettingsBtn').onclick = () => {
    const file = new Blob([JSON.stringify(read(),null,2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'selection-translator-settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),1000);
    toast('已导出偏好，不含凭据和历史');
  };
  $('importSettingsBtn').onclick = () => $('importFile').click();
  $('importFile').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 100000) throw new Error();
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.engines) || !data.engines.some(id => ids.includes(id))) throw new Error();
      apply(Catalog.prefs(data));
      mark();
      jump('engines');
      toast('已载入偏好，未导入密钥。请核对引擎后保存');
    } catch { toast('文件无效，请选择本插件导出的 JSON 设置'); }
    event.target.value = '';
  };

  [baseline, savedFields] = await Promise.all([Catalog.load(),Vault.load()]);
  apply(baseline,true);
  showSection();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || saving || !Object.keys(changes).some(k => k in Catalog.defaults)) return;
    if (dirty) { toast('其他窗口更新了设置，保存前请核对主引擎'); return; }
    Catalog.load().then(cfg => { if (!dirty) { baseline = cfg; apply(cfg); } });
  });
})();
