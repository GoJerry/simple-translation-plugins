/**
 * Selection, hover, OCR and page translation. Secrets remain in the service worker.
 */
(() => {
  'use strict';
  if (window.selectionTranslatorLoaded) return;
  window.selectionTranslatorLoaded = true;

  const { languages, engines, codes } = Catalog;
  const svg = Icons.svg;
  const reader = typeof DocumentReader === 'undefined' ? null : DocumentReader;
  const getConfig = reader ? reader.preferences : Catalog.load;
  let translatePopup = null;
  let currentSelection = '';
  let currentDetectedLang = '';
  let isPinned = false;
  let hoverTimer, selectionTimer, popupObserver;
  let generation = 0;
  let preferences = null;
  const nativePdf = document.contentType === 'application/pdf';
  const nativeFile = nativePdf || ['text/plain','application/json','text/markdown','text/csv',
    'image/jpeg','image/png','image/webp','image/bmp'].includes(document.contentType);
  let dismissed = false;
  function offerDocument(cfg) {
    if (!nativeFile || reader || !document.body || dismissed) return;
    const existing = document.getElementById('st-open-document');
    if (!cfg.enableFullPage) { existing?.remove(); return; }
    if (existing) return;
    const bar = document.createElement('div');
    bar.id = 'st-open-document';
    bar.setAttribute('translate','no');
    bar.innerHTML = '<button type="button" title="在新标签页对照阅读">' + svg('mark',17) +
      '对照翻译</button><button type="button" aria-label="隐藏文档入口" title="本页隐藏">' + svg('close',14) + '</button>';
    bar.firstElementChild.onclick = event => {
      if (event.isTrusted) chrome.runtime.sendMessage({action:'open-document'}).catch(() => showToast('请刷新页面后重试'));
    };
    bar.lastElementChild.onclick = () => { dismissed = true; bar.remove(); };
    document.body.append(bar);
  }
  const refreshPreferences = () => getConfig().then(cfg => { preferences = cfg; offerDocument(cfg); }).catch(() => {});
  refreshPreferences();
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'sync') refreshPreferences();
  });

  function createTranslateIcon(rect, text) {
    removeTranslateIcon();
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.id = 'st-translate-icon';
    icon.title = '翻译选中的文字';
    icon.setAttribute('aria-label',icon.title);
    icon.innerHTML = svg('mark',19);
    const left = rect.right + 42 > innerWidth ? rect.left - 39 : rect.right + 6;
    const top = rect.top < 42 ? rect.bottom + 5 : rect.top - 38;
    icon.style.left = Math.max(4,Math.min(left,innerWidth-38)) + scrollX + 'px';
    icon.style.top = Math.max(4,Math.min(top,innerHeight-38)) + scrollY + 'px';
    icon.onmousedown = e => e.preventDefault();
    icon.onclick = e => { e.stopPropagation(); removeTranslateIcon(); showPopup(rect, text); };
    document.body.append(icon);
  }
  function removeTranslateIcon() { document.getElementById('st-translate-icon')?.remove(); }

  function control(cls, title, icon, caption = '') {
    return '<button type="button" class="st-btn-' + cls + '" title="' + title + '" aria-label="' + title +
      '">' + svg(icon,16) + (caption ? '<span>' + caption + '</span>' : '') + '</button>';
  }
  function languageOptions(source) {
    const common = codes.slice(0,13);
    const other = codes.slice(13).sort((a,b) => languages[a].localeCompare(languages[b], 'zh'));
    const options = list => list.map(code => '<option value="' + code + '">' + languages[code] + '</option>').join('');
    return (source ? options(['auto']) : '') + options(common) + '<optgroup label="其他语言">' + options(other) + '</optgroup>';
  }

  function useDark(cfg) {
    return cfg.theme === 'dark' || (cfg.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function createPopup(cfg) {
    const popup = document.createElement('div');
    popup.id = 'st-translate-popup';
    popup.setAttribute('role','dialog');
    popup.setAttribute('aria-label','划词翻译');
    popup.setAttribute('translate','no');
    popup.setAttribute('dir','ltr');
    popup.classList.toggle('st-dark-theme',useDark(cfg));
    popup.style.setProperty('--st-size',({small:15,medium:17,large:20})[cfg.fontSize] + 'px');
    const speaker = (name, label) => cfg.enableTTS ? control(name,label,'audio') : '';
    const primary = cfg.primaryEngine;
    const cards = cfg.engines.map(id => `
      <div class="st-translation-result" data-engine="${id}">
        <div class="st-engine-label"><span class="st-engine-name">${engines[id].name}</span>
          <div class="st-actions">${speaker('speak','朗读译文')}${control('copy','复制译文','copy')}</div>
        </div>
        <div class="st-engine-text" aria-live="polite"></div>
      </div>`).join('');
    popup.innerHTML = `
      <div class="st-popup-header">
        <span class="st-symbol">${svg('mark',17)}</span>
        <select class="st-engine-select" title="主翻译引擎" aria-label="主翻译引擎">
          ${cfg.engines.map(id => '<option value="' + id + '">' + engines[id].name + '</option>').join('')}
        </select>
        <div class="st-actions">
          ${control('pin','固定弹窗','pin')}${control('settings','翻译设置','settings')}${control('close','关闭','close')}
        </div>
      </div>
      <div class="st-languages">
        <select class="st-from" aria-label="源语言">${languageOptions(true)}</select>
        ${control('swap','互换语言','swap')}
        <select class="st-to" aria-label="目标语言">${languageOptions(false)}</select>
      </div>
      <div class="st-popup-content">
        <div class="st-original"><div class="st-source-text" dir="auto"></div>${speaker('speak-source','朗读原文')}</div>
        <div class="st-translations-container">${cards}</div>
      </div>
      <div class="st-popup-footer"><span class="st-lang-info"></span>
        ${cfg.enableScreenshot ? control('screenshot','截图翻译','capture','截图') : ''}
        ${cfg.enableFullPage ? control('fullpage','全文翻译','page','全文') : ''}
      </div>`;
    const find = selector => popup.querySelector(selector);
    const from = find('.st-from'), to = find('.st-to');
    const engineSelect = find('.st-engine-select');
    engineSelect.value = primary;
    const on = (cls, action) => {
      const el = find('.st-btn-' + cls);
      if (el) el.onclick = action;
    };
    on('close', () => hidePopup(true));
    on('settings', () => chrome.runtime.sendMessage({ action:'open-settings' }));
    on('speak-source', () => speak(currentSelection,currentDetectedLang));
    on('screenshot', captureAndTranslate);
    on('fullpage', translateFullPage);
    on('pin', () => {
      isPinned = !isPinned;
      const btn = find('.st-btn-pin');
      btn.setAttribute('aria-pressed', String(isPinned));
      btn.title = isPinned ? '取消固定' : '固定弹窗';
      if (isPinned) {
        const rect = popup.getBoundingClientRect();
        popup.style.position = 'fixed';
        popup.style.left = rect.left + 'px';
        popup.style.top = rect.top + 'px';
      } else popup.reposition();
    });
    on('swap', () => {
      const translated = find('.st-primary-result .st-translated-content')?.textContent;
      const source = cfg.currentSourceLang === 'auto' ? currentDetectedLang : cfg.currentSourceLang;
      if (!translated) { showToast('请等待主引擎返回译文'); return; }
      if (!source || source === 'auto') { showToast('请先选择原文语言'); return; }
      cfg.currentSourceLang = cfg.currentTargetLang;
      cfg.currentTargetLang = source;
      currentSelection = translated;
      start();
    });
    const updateDirection = () => {
      cfg.currentSourceLang = from.value;
      cfg.currentTargetLang = to.value;
      start();
    };
    from.onchange = to.onchange = updateDirection;
    engineSelect.onchange = () => {
      const next = engineSelect.value;
      if (!cfg.engines.includes(next)) return;
      cfg.primaryEngine = next;
      updateCards();
      if (!cfg.showMultipleTranslations) translateCard(popup,cfg,next);
      else updateLanguageLabel(popup,cfg);
      if (!reader) chrome.storage.sync.set({ primaryEngine:next }).catch(() => showToast('已临时切换，未能保存'));
    };
    function updateCards() {
      popup.querySelectorAll('.st-translation-result').forEach(card => {
        const isPrimary = card.dataset.engine === cfg.primaryEngine;
        card.classList.toggle('st-primary-result',isPrimary);
        card.hidden = !isPrimary && !cfg.showMultipleTranslations;
      });
    }
    function start() {
      from.value = cfg.currentSourceLang;
      to.value = cfg.currentTargetLang;
      currentDetectedLang = cfg.currentSourceLang;
      find('.st-source-text').textContent = currentSelection;
      find('.st-popup-content').scrollTop = 0;
      updateCards();
      const list = cfg.showMultipleTranslations ? cfg.engines : [cfg.primaryEngine];
      list.forEach(id => translateCard(popup,cfg,id));
    }
    popup.start = start;
    popup.addEventListener('click', e => {
      e.stopPropagation();
      const card = e.target.closest('.st-translation-result');
      if (!card) return;
      const text = card.querySelector('.st-translated-content')?.textContent;
      if (e.target.closest('.st-retry')) translateCard(popup, cfg, card.dataset.engine);
      if (!text) return;
      if (e.target.closest('.st-btn-copy')) copyResult(text);
      if (e.target.closest('.st-btn-speak')) speak(text, cfg.currentTargetLang);
    });
    popup.addEventListener('mousedown', e => e.stopPropagation());
    return popup;
  }

  function updateLanguageLabel(popup,cfg) {
    const card = popup.querySelector('.st-primary-result');
    currentDetectedLang = card.dataset.detected || cfg.currentSourceLang;
    const label = languages[currentDetectedLang] || '自动检测';
    popup.querySelector('.st-lang-info').textContent = label + ' → ' + languages[cfg.currentTargetLang];
    popup.querySelector('.st-from option[value=auto]').textContent =
      cfg.currentSourceLang === 'auto' && currentDetectedLang !== 'auto' ? label + ' · 自动' : '自动检测';
  }

  async function translateCard(popup, cfg, id) {
    const card = popup.querySelector('[data-engine="' + id + '"]');
    const el = card.querySelector('.st-engine-text');
    const label = card.querySelector('.st-engine-name');
    const actions = card.querySelector('.st-actions');
    const { currentSourceLang:from, currentTargetLang:to } = cfg;
    const text = currentSelection;
    delete card.dataset.detected;
    label.textContent = engines[id].name;
    actions.hidden = true;
    el.innerHTML = '<div class="st-loading"><span class="st-spinner"></span>正在翻译…</div>';
    const spinner = el.firstElementChild;
    const active = () => popup === translatePopup && el.firstElementChild === spinner && !card.hidden;
    if (cfg.primaryEngine === id) updateLanguageLabel(popup,cfg);
    try {
      const result = await Translation.translate(cfg,text,from,to,{ engine:id, fallback:!cfg.showMultipleTranslations, active });
      if (!active()) return;
      label.textContent = result.engine;
      card.dataset.detected = result.detectedLang;
      actions.hidden = false;
      el.innerHTML = '<div class="st-translated-content" dir="auto"></div>';
      const value = el.firstElementChild;
      value.lang = to;
      value.textContent = result.translatedText;
      if (result.errors.length || result.fallback) {
        const details = document.createElement('details');
        details.innerHTML = '<summary></summary><div></div>';
        details.firstElementChild.textContent = '已切换到 ' + (result.fallback ? result.model : result.engine);
        details.lastElementChild.textContent = result.errors.join('\n') || '原模型已停用';
        el.append(details);
      }
      if (cfg.primaryEngine !== id) return;
      updateLanguageLabel(popup,cfg);
      Translation.history(cfg,text,result,to);
      if (cfg.autoPlay && cfg.enableTTS) speak(result.translatedText,to);
      if (cfg.autoCopy) copyResult(result.translatedText);
    } catch (e) {
      if (!active()) return;
      el.innerHTML = '<span class="st-error"></span><button type="button" class="st-retry">重试</button>';
      el.firstElementChild.textContent = e.message;
    }
  }

  async function showPopup(rect,text) {
    hidePopup(true);
    removeTranslateIcon();
    const ticket = ++generation;
    const cfg = await getConfig();
    if (ticket !== generation) return;
    const { from, to } = Catalog.direction(text,cfg);
    cfg.currentSourceLang = from;
    cfg.currentTargetLang = to;
    const popup = createPopup(cfg);
    const initialX = window.scrollX;
    const initialY = window.scrollY;
    popup.reposition = () => {
      if (isPinned || translatePopup !== popup) return;
      const fixed = cfg.popupPosition === 'fixed';
      popup.style.position = fixed ? 'fixed' : 'absolute';
      const width = popup.offsetWidth, height = popup.offsetHeight;
      let x = fixed ? (innerWidth - width) / 2 : rect.left;
      let y = fixed ? (innerHeight - height) / 2 : rect.bottom + 9;
      if (!fixed && y + height > innerHeight - 10 && rect.top > height + 12) y = rect.top - height - 9;
      popup.style.left = Math.max(10,Math.min(x,innerWidth-width-10)) + (fixed ? 0 : initialX) + 'px';
      popup.style.top = Math.max(10,Math.min(y,innerHeight-height-10)) + (fixed ? 0 : initialY) + 'px';
    };
    document.body.append(popup);
    translatePopup = popup;
    currentSelection = text;
    popup.start();
    popup.reposition();
    if (window.ResizeObserver) {
      popupObserver = new ResizeObserver(popup.reposition);
      popupObserver.observe(popup);
    }
  }

  // 显示提示
  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'st-toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('st-toast-show');
      setTimeout(() => {
        toast.classList.remove('st-toast-show');
        setTimeout(() => toast.remove(), 300);
      }, 1500);
    }, 10);
  }

  /**
   * 截图翻译功能
   */
  async function captureAndTranslate() {
    try {
      // 先隐藏弹窗，避免截到弹窗本身
      if (translatePopup) {
        translatePopup.style.display = 'none';
      }

      // 请求后台截取屏幕
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: 'capture-screenshot' }, resolve);
      });

      // 恢复弹窗显示
      if (translatePopup) {
        translatePopup.style.display = '';
      }

      if (response.error) {
        showToast('截图失败 · ' + response.error);
        return;
      }

      // 显示截图预览和提示
      showScreenshotPreview(response.screenshot);

    } catch (error) {
      console.error('[ST] Screenshot error:', error);
      showToast('截图失败，请重试');
      if (translatePopup) {
        translatePopup.style.display = '';
      }
    }
  }

  /**
   * 显示截图预览
   */
  function showScreenshotPreview(screenshotDataUrl) {
    // 创建截图预览层
    const preview = document.createElement('div');
    preview.id = 'st-screenshot-preview';
    preview.innerHTML = `
      <div class="st-screenshot-overlay">
        <div class="st-screenshot-container">
          <div class="st-screenshot-header">
            <span>截图翻译</span>
            <button class="st-screenshot-close">×</button>
          </div>
          <div class="st-screenshot-image-container"></div>
          <div class="st-screenshot-footer">
            <span class="st-screenshot-hint">确认后会将整张截图发送到 OCR.space 识别，点击图片可直接复制。</span>
            <button class="st-screenshot-cancel">取消</button>
            <button class="st-screenshot-confirm">识别文字</button>
          </div>
        </div>
      </div>
    `;

    // Keep the captured data URL out of the host page's DOM and its mutation observers.
    const image = new Image();
    image.alt = '当前标签页可见区域，点击复制图片';
    image.style.cssText = 'display:block;max-width:100%;cursor:copy';
    image.draggable = false;
    image.src = screenshotDataUrl;
    preview.querySelector('.st-screenshot-image-container').attachShadow({mode:'closed'}).append(image);
    document.body.appendChild(preview);

    // 绑定关闭事件
    preview.querySelector('.st-screenshot-close').addEventListener('click', () => {
      preview.remove();
    });
    preview.querySelector('.st-screenshot-cancel').addEventListener('click', () => {
      preview.remove();
    });

    // 点击预览图：复制截图到剪贴板
    image.addEventListener('click', event => {
      if (event.isTrusted) copyImageToClipboard(screenshotDataUrl);
    });

    const confirmBtn = preview.querySelector('.st-screenshot-confirm');
    confirmBtn.addEventListener('click', event => {
      if (event.isTrusted && preview.isConnected && !confirmBtn.disabled) {
        runOcrAndTranslate(screenshotDataUrl, preview);
      }
    });
  }

  /**
   * 压缩截图，避免超过 OCR 服务的体积限制（免费额度一般 1MB）
   */
  function compressImage(dataUrl, maxWidth, quality) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = function () {
        try {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.7));
        } catch (e) {
          resolve(dataUrl); // 压缩失败则用原图
        }
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  /**
   * 截图 OCR 并翻译
   */
  async function runOcrAndTranslate(dataUrl, preview) {
    const hint = preview.querySelector('.st-screenshot-hint');
    const confirmBtn = preview.querySelector('.st-screenshot-confirm');
    confirmBtn.disabled = true;
    if (hint) hint.textContent = '正在通过 OCR.space 识别文字…';
    try {
      // 压缩后再上传，降低被服务拒绝的概率
      const small = await compressImage(dataUrl, 1400, 0.7);
      if (!preview.isConnected) return;
      const resp = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: 'ocr', image: small }, resolve);
      });
      if (!preview.isConnected) return;
      if (!resp) throw new Error('未收到 OCR 结果（可重新加载扩展后重试）');
      if (resp.error) throw new Error(resp.error);
      const text = (resp.text || '').trim();
      if (!text) {
        showToast('未识别到文字，请检查设置中的截图语言');
        confirmBtn.disabled = false;
        return;
      }
      preview.remove();
      showPopupForText(text);
    } catch (e) {
      if (hint) hint.textContent = 'OCR 失败 · ' + e.message + '（可点击图片复制后手动识别）';
      confirmBtn.disabled = false;
    }
  }

  // 用一段文本直接唤起翻译弹窗（截图 OCR 结果复用划词 UI）
  function showPopupForText(text) {
    const rect = {
      left: Math.max(10, window.innerWidth / 2 - 210),
      top: 120,
      bottom: 120,
      right: Math.min(window.innerWidth - 10, window.innerWidth / 2 + 210),
      width: 420,
      height: 300
    };
    showPopup(rect, text);
  }

  /**
   * 复制图片到剪贴板
   */
  async function copyImageToClipboard(dataUrl) {
    try {
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);
      showToast('截图已复制到剪贴板');
    } catch (err) {
      console.error('[ST] Copy image failed:', err);
      showToast('复制失败，请手动保存图片');
    }
  }

  async function translateFullPage() {
    const config = await getConfig();
    if (!config.enableFullPage) return;
    if (nativeFile) { chrome.runtime.sendMessage({action:'open-document'}); return; }
    hidePopup(true);
    removeTranslateIcon();
    PageTranslation.start(config,useDark(config),showToast);
  }

  function hidePopup(force = false) {
    if (isPinned && !force) return;
    generation++;
    clearTimeout(hoverTimer);
    popupObserver?.disconnect();
    if (translatePopup) window.speechSynthesis?.cancel();
    translatePopup?.remove();
    translatePopup = null;
    isPinned = false;
  }

  function forceHidePopup() {
    hidePopup(true);
    clearTimeout(selectionTimer);
    removeTranslateIcon();
    PageTranslation.close();
    document.getElementById('st-screenshot-preview')?.remove();
  }

  function speak(text, lang) {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'zh' ? 'zh-CN' : (lang === 'ja' ? 'ja-JP' : (lang === 'ko' ? 'ko-KR' : lang));
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  }
  async function copyResult(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制译文');
    } catch { showToast('复制失败，请手动选中译文'); }
  }
  function getSelectedText() {
    return (window.getSelection().toString() || '').trim();
  }

  function getSelectionRect() {
    const selection = window.getSelection();
    if (selection.rangeCount === 0) return null;
    return selection.getRangeAt(0).getBoundingClientRect();
  }
  const surfaces = '#st-open-document, #st-translate-icon, #st-translate-popup, #st-page-tools, #st-screenshot-preview';
  function handleMouseUp(e) {
    if (reader && !e.target.closest?.('#document')) return;
    if (e.target.closest?.(surfaces + ', input, textarea, [contenteditable=true]')) return;
    clearTimeout(selectionTimer);
    clearTimeout(hoverTimer);
    selectionTimer = setTimeout(async () => {
      const text = getSelectedText();
      if (!text || /^\d+$/.test(text)) { removeTranslateIcon(); return; }
      const cfg = await getConfig();
      const rect = getSelectionRect();
      if (!rect || !rect.width || text !== getSelectedText()) return;
      if (cfg.triggerMode === 'auto') showPopup(rect,text);
      else if (cfg.triggerMode === 'click') createTranslateIcon(rect,text);
    }, 55);
  }

  function handleMouseMove(e) {
    clearTimeout(hoverTimer);
    if (!preferences?.enableHover || !e.altKey || e.buttons || isPinned || getSelectedText()) return;
    if (reader && !e.target.closest?.('#document')) return;
    if (e.target.closest?.(surfaces + ', input, textarea, [contenteditable=true]')) return;
    const x = e.clientX, y = e.clientY;
    hoverTimer = setTimeout(() => {
      const pos = document.caretPositionFromPoint?.(x,y);
      const node = pos?.offsetNode;
      if (!node || node.nodeType !== Node.TEXT_NODE || !Intl.Segmenter) return;
      const segment = new Intl.Segmenter(undefined,{ granularity:'word' }).segment(node.textContent).containing(pos.offset);
      if (!segment?.isWordLike || (translatePopup && segment.segment === currentSelection)) return;
      showPopup({left:x,top:y,bottom:y + 12},segment.segment);
    },preferences.hoverDelay);
  }

  function handleDocumentClick(e) {
    if (e.target.closest?.(surfaces)) return;
    if (translatePopup && !isPinned) hidePopup();
    removeTranslateIcon();
  }

  let readerTab;
  if (reader) chrome.tabs.getCurrent().then(tab => { readerTab = tab?.id; });
  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (reader) {
      if (!readerTab || request.action !== 'reader-action' || readerTab !== request.tabId) return false;
      request = {action:request.command};
    }
    const text = request.text || getSelectedText();
    switch (request.action) {
      case 'context-translate':
      case 'translate-selection':
        if (text) showPopup(getSelectionRect() || { left:innerWidth/2-200, top:100, bottom:100 },text);
        break;
      case 'copy-translation':
        if (text) getConfig().then(cfg => {
          const { from, to } = Catalog.direction(text,cfg);
          return Translation.translate(cfg,text,from,to);
        }).then(r => copyResult(r.translatedText)).catch(err => showToast(err.message));
        break;
      case 'speak-selection':
        if (preferences?.enableTTS !== false) speak(text,Catalog.guess(text));
        break;
      case 'capture':
        if (preferences?.enableScreenshot !== false) setTimeout(captureAndTranslate,180);
        break;
      case 'full-page':
        if (preferences?.enableFullPage !== false) translateFullPage();
        break;
      default: return false;
    }
    respond({success:true});
    return false;
  });

  if (reader) document.addEventListener('reader-reset', () => {
    clearTimeout(selectionTimer);
    clearTimeout(hoverTimer);
    removeTranslateIcon();
    forceHidePopup();
    refreshPreferences();
  });
  document.addEventListener('mouseup', handleMouseUp);
  document.addEventListener('mousemove', handleMouseMove);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (translatePopup || document.getElementById('st-translate-icon') || document.getElementById('st-screenshot-preview')) {
      hidePopup(true);
      clearTimeout(selectionTimer);
      removeTranslateIcon();
      document.getElementById('st-screenshot-preview')?.remove();
    } else if (PageTranslation.running()) PageTranslation.close();
  });
  document.addEventListener('keyup', e => { if (e.key === 'Alt') clearTimeout(hoverTimer); });
  window.addEventListener('beforeunload',forceHidePopup);
})();
