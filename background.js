importScripts('catalog.js', 'vault.js', 'baidu-sign.js', 'siliconflow.js', 'providers.js');

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const config = await Catalog.load();
  createContextMenus(config.enableContextMenu);
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.enableContextMenu) createContextMenus(changes.enableContextMenu.newValue !== false);
});

function createContextMenus(enabled = true) {
  // Respect the toggle on install and whenever preferences change.
  chrome.contextMenus.removeAll(function() {
    if (!enabled) return;
    // 主菜单
    chrome.contextMenus.create({
      id: 'selection-translator',
      title: '划词翻译',
      contexts: ['selection']
    });

    // 翻译选中文本
    chrome.contextMenus.create({
      id: 'translate-selection',
      parentId: 'selection-translator',
      title: '翻译选中文本',
      contexts: ['selection']
    });

    // 分隔线
    chrome.contextMenus.create({
      id: 'separator-1',
      parentId: 'selection-translator',
      type: 'separator',
      contexts: ['selection']
    });

    // 复制翻译结果
    chrome.contextMenus.create({
      id: 'copy-translation',
      parentId: 'selection-translator',
      title: '复制翻译结果',
      contexts: ['selection']
    });

    // 朗读选中文本
    chrome.contextMenus.create({
      id: 'speak-selection',
      parentId: 'selection-translator',
      title: '朗读选中文本',
      contexts: ['selection']
    });

    // 分隔线
    chrome.contextMenus.create({
      id: 'separator-2',
      parentId: 'selection-translator',
      type: 'separator',
      contexts: ['selection']
    });

    // 打开设置
    chrome.contextMenus.create({
      id: 'open-settings',
      parentId: 'selection-translator',
      title: '打开设置',
      contexts: ['selection']
    });
  });
}

// 监听右键菜单点击
chrome.contextMenus.onClicked.addListener(function(info, tab) {
  if (!tab?.id) return;
  switch (info.menuItemId) {
    case 'translate-selection':
      chrome.tabs.sendMessage(tab.id, {
        action: 'context-translate',
        text: info.selectionText
      }).catch(() => {});
      break;

    case 'copy-translation':
      chrome.tabs.sendMessage(tab.id, {
        action: 'copy-translation',
        text: info.selectionText
      }).catch(() => {});
      break;

    case 'speak-selection':
      chrome.tabs.sendMessage(tab.id, {
        action: 'speak-selection',
        text: info.selectionText
      }).catch(() => {});
      break;

    case 'open-settings':
      chrome.runtime.openOptionsPage();
      break;
  }
});


async function online(request, sender) {
  const testing = request.testConfig != null;
  if (testing && sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('options.html')) {
    throw new Error('请从设置页测试');
  }
  if (!testing && !(await Catalog.load()).engines.includes(request.id)) throw new Error('此引擎未启用');
  const cfg = testing ? request.testConfig : await Vault.load();
  return Providers.translate(request, cfg, testing);
}

let writingHistory = Promise.resolve();
async function remember(data) {
  if (!data?.sourceText || !data.translatedText || !(await Catalog.load()).enableHistory) return;
  const { translationHistory = [] } = await chrome.storage.local.get('translationHistory');
  const { sourceText, translatedText, sourceLang, targetLang, engine } = data;
  const history = translationHistory.filter(r => r.sourceText !== sourceText || r.targetLang !== targetLang);
  history.unshift({ id: Date.now(), timestamp: new Date().toISOString(), sourceText, translatedText, sourceLang, targetLang, engine });
  await chrome.storage.local.set({ translationHistory: history.slice(0, 100) });
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  const fail = err => respond({ error: err?.message || '扩展后台异常' });
  switch (request.action) {
    case 'translate-online':
      online(request, sender).then(respond, fail);
      break;
    case 'save-to-history':
      writingHistory = writingHistory.catch(() => {}).then(() => remember(request.data));
      writingHistory.then(() => respond({ success: true }), fail);
      break;
    case 'open-settings':
      chrome.runtime.openOptionsPage().then(() => respond({ success: true }), fail);
      break;
    case 'ocr':
      handleOcr(request, respond);
      break;
    case 'capture-screenshot':
      if (!sender.tab?.active) { respond({ error: '请在当前标签页截图' }); break; }
      chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' })
        .then(screenshot => respond({ screenshot }), fail);
      break;
    default:
      return false;
  }
  return true;
});

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'translate-selection' || !(await Catalog.load()).enableShortcut) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { action: 'translate-selection' }).catch(() => {});
});

async function handleOcr(request, sendResponse) {
  try {
    const stored = await Vault.load();
    const apiKey = (stored.ocrKey && String(stored.ocrKey).trim()) || 'helloworld';

    const body = new URLSearchParams();
    body.set('apikey', apiKey);
    body.set('base64Image', request.image);
    body.set('language', (await Catalog.load()).ocrLang);
    body.set('isOverlayRequired', 'false');
    body.set('detectOrientation', 'true');
    body.set('scale', 'true');

    const res = await fetch('https://api.ocr.space/parse/image', {
      method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!res.ok) throw new Error('OCR 服务返回 HTTP ' + res.status);

    const data = await res.json();
    if (data.IsErroredOnProcessing) {
      throw new Error('识别失败，请检查截图语言、图片大小与 OCR 配额');
    }
    const results = data.ParsedResults || [];
    const text = results.map(r => (r.ParsedText || '')).join('\n').trim();
    sendResponse({ text });
  } catch (e) {
    sendResponse({ error: (e && e.message) ? e.message : 'OCR 识别失败' });
  }
}
