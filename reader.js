// One document per reader. Language and privacy changes apply to this tab only.
const DocumentReader = (() => {
  'use strict';
  const { $,toast } = UI;
  const main = $('document');
  const setFrom = UI.picker('sourceLang',true), setTo = UI.picker('targetLang');
  let config, controller, ready = false, current = 1;
  const readyConfig = Catalog.load().then(cfg => {
    config = cfg;
    UI.theme(cfg.theme);
    setFrom(cfg.sourceLang);
    setTo(cfg.targetLang);
    $('engine').add(new Option('跟随设置 · ' + Catalog.engines[cfg.primaryEngine].name,'settings'));
    $('engine').add(new Option('仅 Chrome 本地','local'));
    if (cfg.primaryEngine === 'local' && (!cfg.allowFallback || cfg.engines.length === 1)) $('engine').value = 'local';
    update();
  });
  async function preferences() {
    await readyConfig;
    const cfg = { ...config, sourceLang:$('sourceLang').value, targetLang:$('targetLang').value,
      enableHistory:false, enableScreenshot:false, enableFullPage:ready && config.enableFullPage };
    if ($('engine').value === 'local') {
      Object.assign(cfg,{ engines:['local'], primaryEngine:'local', allowFallback:false, showMultipleTranslations:false });
    }
    return cfg;
  }
  function update() {
    const running = PageTranslation.running();
    $('start').textContent = running ? '退出翻译' : '全文翻译';
    $('start').disabled = !ready || !main.querySelector('p');
    $('start').hidden = config?.enableFullPage === false;
    const local = $('engine').value === 'local' ||
      (config?.primaryEngine === 'local' && (!config.allowFallback || config.engines.length === 1));
    $('policy').textContent = local ? '文字仅在这台设备上翻译 · 不记录历史' :
      '在线引擎会收到待译文字 · 文档划词不记录历史';
  }
  chrome.storage.onChanged.addListener(async (_,area) => {
    if (area !== 'sync') return;
    await readyConfig;
    config = await Catalog.load();
    UI.theme(config.theme);
    $('engine').options[0].textContent = '跟随设置 · ' + Catalog.engines[config.primaryEngine].name;
    resetTranslation();
  });
  function resetTranslation() {
    PageTranslation.close();
    document.dispatchEvent(new Event('reader-reset'));
    update();
  }
  for (const id of ['sourceLang','targetLang','engine']) $(id).onchange = resetTranslation;
  $('swap').onclick = () => {
    const from = $('sourceLang').value, to = $('targetLang').value;
    setFrom(to);
    setTo(from === 'auto' ? (to === 'en' ? 'zh' : 'en') : from);
    resetTranslation();
  };
  $('start').onclick = async () => {
    if (PageTranslation.running()) return resetTranslation();
    const cfg = await preferences();
    if (cfg.sourceLang === cfg.targetLang) return toast('请选择不同的源语言和目标语言');
    PageTranslation.start(cfg,document.documentElement.dataset.theme === 'dark',toast);
  };
  new MutationObserver(update).observe(document.body,{childList:true});
  $('settings').onclick = () => chrome.runtime.openOptionsPage();
  $('permissions').onclick = () => chrome.tabs.create({url:'chrome://extensions/?id=' + chrome.runtime.id});
  new ResizeObserver(() => document.body.style.setProperty('--top',$('top').offsetHeight + 'px')).observe($('top'));

  function number(n) {
    current = n;
    if (document.activeElement !== $('number')) $('number').value = n;
    $('prev').disabled = n <= 1;
    $('next').disabled = n >= main.childElementCount;
  }
  function jump(n) {
    if (!main.childElementCount) return;
    n = Math.min(Math.max(Math.trunc(n) || 1,1),main.childElementCount);
    main.children[n-1].scrollIntoView({block:'start'});
    number(n);
    $('number').value = n;
  }
  $('prev').onclick = () => jump(current-1);
  $('next').onclick = () => jump(current+1);
  $('number').onchange = () => jump($('number').valueAsNumber);
  $('number').onkeydown = e => { if (e.key === 'Enter') $('number').blur(); };
  function onScroll() {
    if (!main.childElementCount) return;
    const top = $('top').offsetHeight + 70;
    let lo = 0, hi = main.childElementCount;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (main.children[mid].getBoundingClientRect().top <= top) lo = mid;
      else hi = mid;
    }
    number(lo+1);
  }
  window.addEventListener('scroll',onScroll,{passive:true});

  function addText(box,paragraphs) {
    for (const text of paragraphs) {
      const p = document.createElement('p');
      p.dir = 'auto';
      p.textContent = text;
      box.append(p);
    }
  }
  function offerOcr(container,figure,label,signal) {
    const box = document.createElement('div');
    box.className = 'scan';
    box.textContent = '此页没有可选文字。' + (config.enableScreenshot ?
      '可单独识别本页，再划词或全文翻译。' : '可在设置中开启截图翻译后重新打开。');
    container.append(box);
    if (!config.enableScreenshot) return;
    const button = document.createElement('button');
    button.className = 'secondary';
    button.textContent = '识别本页文字';
    box.append(button);
    button.onclick = async () => {
      const dialog = $('ocrDialog');
      $('ocrNote').textContent = '将把“' + label + '”的整张图片发送给 OCR.space 识别，可能消耗配额。请确认此页不含敏感内容。即使仅使用本地翻译，识别也需要联网。' +
        (PageTranslation.running() ? '全文翻译开启中，识别出的文字会继续翻译。' : '');
      dialog.returnValue = '';
      dialog.showModal();
      await new Promise(resolve => dialog.addEventListener('close',resolve,{once:true}));
      if (signal.aborted || dialog.returnValue !== 'confirm') return;
      const img = figure.querySelector('canvas[data-ready],img');
      if (!img) return toast('请等本页预览完成后再识别');
      button.disabled = true;
      button.textContent = '正在识别…';
      try {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        const scale = Math.min(1,1800 / Math.max(w,h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(w*scale);
        canvas.height = Math.ceil(h*scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const result = await chrome.runtime.sendMessage({action:'ocr',image:canvas.toDataURL('image/jpeg',.79)});
        if (signal.aborted) return;
        const text = result?.text?.trim();
        if (!text) throw new Error(result?.error || '没有识别到文字，请在设置中检查识别语言。');
        const paragraphs = DocumentFormats.lines(text);
        box.remove();
        addText(container,paragraphs);
        update();
      } catch (e) {
        if (!signal.aborted) toast(e.message);
      } finally { button.disabled = false; button.textContent = '重试识别'; }
    };
  }

  async function open(getSource) {
    controller?.abort();
    controller = new AbortController();
    const {signal} = controller;
    ready = false;
    resetTranslation();
    main.replaceChildren();
    window.scrollTo(0,0);
    $('empty').hidden = false;
    $('heading').textContent = '正在打开文档';
    $('message').className = 'busy';
    $('message').textContent = '正在读取文件…';
    main.hidden = $('controls').hidden = $('notice').hidden = $('fileType').hidden = true;
    $('fileName').textContent = '';
    const check = DocumentFormats.measure();
    function append({label,paragraphs,preview=false},total) {
      signal.throwIfAborted();
      check(paragraphs);
      const sheet = document.createElement('section');
      sheet.className = 'sheet';
      const figure = document.createElement('figure');
      if (preview) {
        figure.setAttribute('aria-label',label + '原图');
        sheet.append(figure);
      }
      const box = document.createElement('div');
      box.className = 'transcript';
      const heading = document.createElement('div');
      heading.className = 'label';
      heading.textContent = label;
      box.append(heading);
      if (!paragraphs.length && preview) offerOcr(box,figure,label,signal);
      else addText(box,paragraphs);
      sheet.append(box);
      main.append(sheet);
      $('empty').hidden = true;
      main.hidden = $('controls').hidden = $('notice').hidden = $('fileType').hidden = false;
      $('total').textContent = '/ ' + total;
      $('number').max = total;
      $('progress').textContent = '正在提取文字 ' + main.childElementCount + ' / ' + total;
      number(main.childElementCount === 1 ? 1 : current);
      return figure;
    }
    try {
      await readyConfig;
      const {file,page=1} = await getSource(signal);
      signal.throwIfAborted();
      const result = await DocumentFormats.parse(file);
      signal.throwIfAborted();
      $('fileName').textContent = $('fileName').title = file.name;
      $('fileType').textContent = result.type.toUpperCase();
      if (result.data) {
        await PdfReader.render(result.data,signal,append);
      } else if (result.image) {
        const img = new Image();
        img.src = URL.createObjectURL(result.image);
        signal.addEventListener('abort',() => URL.revokeObjectURL(img.src),{once:true});
        await img.decode();
        append({label:'图片',paragraphs:[],preview:true},1).append(img);
      } else {
        for (const section of result.sections) append(section,result.sections.length);
        if (!main.querySelector('p')) throw new Error('没有找到可翻译的文字，可另存为 PDF 后识别。');
      }
      signal.throwIfAborted();
      ready = true;
      $('progress').textContent = '选中文字即可划词翻译 · 全文翻译会优先处理正在阅读的段落';
      if (page > 1 && window.scrollY < 2) jump(page);
      update();
    } catch (e) {
      if (signal.aborted) return;
      controller.abort();
      main.replaceChildren();
      main.hidden = $('controls').hidden = $('notice').hidden = $('fileType').hidden = true;
      $('empty').hidden = false;
      $('heading').textContent = '请选择文档';
      $('message').className = 'error';
      $('message').textContent = e.name === 'PasswordException' ? '此 PDF 需要密码，请先在本机另存为可读取的副本。' :
        /imported module|module script|workerSrc/i.test(e.message) ? '缺少文档组件，请使用完整安装包。' :
        e.name === 'Error' && /[\u4e00-\u9fff]/.test(e.message) ? e.message : '无法解析此文件，请确认格式和内容完整后重试。';
    }
  }

  function choose(file) {
    if (!file) return;
    history.replaceState(null,'',location.pathname);
    open(() => ({file}));
  }
  $('file').accept = DocumentSource.accept;
  $('file').onchange = () => { choose($('file').files[0]); $('file').value = ''; };
  $('open').onclick = $('choose').onclick = () => $('file').click();
  document.addEventListener('dragover',event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    document.body.classList.add('drag');
  });
  document.addEventListener('dragleave',e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  document.addEventListener('drop',event => {
    event.preventDefault();
    document.body.classList.remove('drag');
    choose(event.dataTransfer.files[0]);
  });
  const tab = new URLSearchParams(location.search).get('tab');
  if (/^\d+$/.test(tab)) open(signal => DocumentSource.readTab(Number(tab),signal));
  return { preferences };
})();
