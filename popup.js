(async () => {
  'use strict';
  const { $, copy, toast } = UI;
  const cfg = await Catalog.load();
  UI.theme(cfg.theme);
  const input = $('inputText');
  const resultBox = $('resultBox');
  const engine = $('engineSelect');
  const setFrom = UI.picker('sourceLang', true);
  const setTo = UI.picker('targetLang');
  const { engines, languages } = Catalog;
  let last = null;
  let revision = 0;

  setFrom(cfg.sourceLang);
  setTo(cfg.targetLang);
  for (const id of cfg.engines) engine.add(new Option(engines[id].name, id));
  engine.value = cfg.primaryEngine;
  $('pageBtn').hidden = !cfg.enableFullPage;
  $('captureBtn').hidden = !cfg.enableScreenshot;
  $('speakBtn').hidden = !cfg.enableTTS;
  $('settingsBtn').onclick = () => chrome.runtime.openOptionsPage();
  $('engineBtn').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#engines') });

  $('documentBtn').onclick = () => DocumentSource.open();

  function count() {
    $('charCount').textContent = input.value.length + ' / ' + cfg.maxTranslations;
    $('charCount').classList.toggle('error', input.value.length > cfg.maxTranslations);
    $('clearBtn').hidden = !input.value;
  }

  function invalidate() {
    revision++;
    last = null;
    $('copyBtn').disabled = $('speakBtn').disabled = true;
    $('translateBtn').disabled = false;
    $('reasons').hidden = $('retry').hidden = true;
    $('reasons').open = false;
    $('detectedChip').textContent = '译文';
    resultBox.textContent = resultBox.className = '';
    count();
  }

  function display(text, result, to) {
    last = { text, result, to };
    resultBox.className = '';
    resultBox.lang = to;
    resultBox.textContent = result.translatedText;
    const name = result.engine || '历史记录';
    $('detectedChip').textContent = (languages[result.detectedLang] || '自动检测') + ' → ' +
      languages[to] + ' · ' + name;
    $('copyBtn').disabled = $('speakBtn').disabled = false;
    if (result.errors?.length || result.fallback) {
      $('reasons').hidden = false;
      $('reasons').querySelector('summary').textContent = '已切换到 ' + (result.fallback ? result.model : name) + ' · 查看原因';
      $('reasons').querySelector('div').textContent = result.errors.join('\n') || '原模型已停用';
    }
  }
  function speak() {
    if (!last || !cfg.enableTTS || !window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(last.result.translatedText);
    speech.lang = last.to === 'zh' ? 'zh-CN' : last.to;
    speechSynthesis.cancel();
    speechSynthesis.speak(speech);
  }
  async function translate() {
    if ($('translateBtn').disabled) return;
    const text = input.value.trim();
    if (!text) { input.focus(); toast('请先输入原文'); return; }
    invalidate();
    const ticket = revision;
    const active = () => revision === ticket;
    const { from, to } = Catalog.direction(text, {
      ...cfg, sourceLang: $('sourceLang').value, targetLang: $('targetLang').value
    });
    $('translateBtn').disabled = true;
    resultBox.className = 'busy';
    resultBox.textContent = '正在翻译…';
    try {
      const result = await Translation.translate(cfg, text, from, to, { engine: engine.value, active });
      if (!active()) return;
      display(text, result, to);
      Translation.history(cfg, text, result, to);
      if (cfg.autoCopy) copy(result.translatedText);
      if (cfg.autoPlay) speak();
    } catch (e) {
      if (!active()) return;
      resultBox.className = 'error';
      resultBox.textContent = e.message;
      $('retry').hidden = false;
    } finally {
      if (active()) $('translateBtn').disabled = false;
    }
  }

  input.oninput = invalidate;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      translate();
    }
  };
  $('clearBtn').onclick = () => { input.value = ''; invalidate(); input.focus(); };
  $('translateBtn').onclick = $('retry').onclick = translate;
  $('copyBtn').onclick = () => copy(last?.result.translatedText);
  $('speakBtn').onclick = speak;
  $('swapBtn').onclick = () => {
    const from = last?.result.detectedLang || $('sourceLang').value;
    const to = last?.to || $('targetLang').value;
    if (from === 'auto' && last) { toast('无法确定原文语言，请手动选择'); return; }
    setFrom(to);
    setTo(from === 'auto' ? (to === 'en' ? 'zh' : 'en') : from);
    const prev = last;
    invalidate();
    if (prev) { input.value = prev.result.translatedText; translate(); }
  };
  for (const key of ['sourceLang','targetLang']) {
    $(key).addEventListener('change', () => {
      const rerun = Boolean(last);
      invalidate();
      if (rerun) translate();
    });
  }
  engine.onchange = async () => {
    const id = engine.value;
    cfg.primaryEngine = id;
    invalidate();
    try { await chrome.storage.sync.set({ primaryEngine: id }); }
    catch { toast('本次切换未能保存'); }
    if (input.value.trim() && engine.value === id) translate();
  };

  for (const [button, action] of [['captureBtn','capture'], ['pageBtn','full-page']]) {
    $(button).onclick = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const response = await chrome.tabs.sendMessage(tab.id, { action });
        if (!response?.success) throw new Error();
        window.close();
      } catch { toast('无法操作此页。文件请用「文档翻译」，网页请先刷新。'); }
    };
  }

  let history = [];
  function renderHistory() {
    const list = $('historyList');
    list.replaceChildren();
    const query = $('historyQuery').value.trim().toLowerCase();
    for (const item of history) {
      const { sourceText, translatedText, sourceLang, targetLang } = item;
      if (!(sourceText + '\n' + translatedText).toLowerCase().includes(query)) continue;
      const row = document.createElement('article');
      row.innerHTML = '<button class="reuse" title="查看这条翻译"><span dir="auto"></span><span dir="auto"></span></button>' +
        '<button class="icon" aria-label="复制译文" title="复制译文">' + Icons.svg('copy',16) + '</button>';
      const reuse = row.firstElementChild;
      reuse.firstElementChild.textContent = sourceText;
      reuse.lastElementChild.textContent = translatedText;
      row.lastElementChild.onclick = () => copy(translatedText);
      reuse.onclick = () => {
        showTranslator();
        setFrom(Catalog.normalize(sourceLang));
        const to = Catalog.normalize(targetLang) === 'auto' ? 'zh' : Catalog.normalize(targetLang);
        setTo(to);
        input.value = sourceText;
        invalidate();
        display(sourceText, { translatedText, detectedLang: Catalog.normalize(sourceLang), engine: item.engine }, to);
      };
      list.append(row);
    }
    if (!list.childElementCount) {
      const empty = document.createElement('p');
      empty.textContent = query ? '没有找到匹配的记录' : '暂无翻译记录';
      list.append(empty);
    }
  }
  function showTranslator() {
    $('historyView').hidden = true;
    $('translateView').hidden = false;
    input.focus();
  }
  $('back').onclick = showTranslator;
  $('historyQuery').oninput = renderHistory;
  $('historyBtn').onclick = async () => {
    if (!$('historyView').hidden) return showTranslator();
    history = (await chrome.storage.local.get('translationHistory')).translationHistory || [];
    $('translateView').hidden = true;
    $('historyView').hidden = false;
    $('historyQuery').value = '';
    renderHistory();
    $('historyQuery').focus();
  };

  count();
  input.focus();
  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  if (!tab?.id) return;
  const info = DocumentSource.describe(tab);
  const pending = await chrome.runtime.sendMessage({ action:'take-selection', tabId:tab.id }).catch(() => null);
  if (pending?.text && !revision) { input.value = pending.text; translate(); }
  let probe;
  if (!info.pdf && (info.remote || info.local)) {
    try {
      [probe] = await chrome.scripting.executeScript({
        target:{ tabId:tab.id }, args:[cfg.autoSelection && !pending?.text],
        func:read => ({
          pdf:document.contentType === 'application/pdf' || !!document.querySelector('body > embed:only-child[type="application/pdf"]'),
          type:document.contentType,
          text:read ? window.getSelection()?.toString().trim() : ''
        })
      });
    } catch { /* Restricted tabs still support manual import. */ }
  }
  const pdf = info.pdf || probe?.result?.pdf;
  const type = DocumentSource.mime[probe?.result?.type];
  const file = info.local || info.supported || pdf || (type && type !== 'html');
  if (file || !tab.url || (info.remote && !probe)) {
    const denied = info.local && !(await chrome.extension.isAllowedFileSchemeAccess());
    $('docTitle').textContent = pdf ? '翻译当前 PDF' : file ? '翻译当前文件' : '打开文档翻译';
    $('docHint').textContent = !tab.url || denied ? '选择本机文件，无需更改 Chrome 权限' : '保留原标签页 · 划词与双语对照';
    $('currentDoc').hidden = false;
    $('currentDoc').onclick = () => DocumentSource.open(tab.url ? tab.id : undefined);
    if (file) {
      if (pdf || !probe || type !== 'html') $('pageBtn').hidden = true;
      if (pdf || !probe) $('captureBtn').hidden = true;
      $('documentBtn').lastChild.textContent = '打开其他文件';
    }
  }
  if (probe?.result?.text && !revision && $('historyView').hidden) {
    input.value = probe.result.text;
    translate();
  }
})();
