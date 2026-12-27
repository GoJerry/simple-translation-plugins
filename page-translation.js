// Inline reading mode. Keep the site's original nodes, scrolling container and navigation intact.
const PageTranslation = (() => {
  'use strict';

  const blocks = 'p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,figcaption,[role="paragraph"]';
  const ignored = [
    'nav','footer','aside','form','script','style','pre','code','noscript','svg','[role=navigation]',
    '[aria-hidden=true]','[hidden]','[translate=no]','[inert]','[contenteditable]:not([contenteditable=false])',
    'button','[role=button]','[role=toolbar]','[role=dialog]','[role=menu]','[role=search]',
    '.sidebar','.advertisement','.ads','#st-translate-popup','#st-translate-icon','#st-page-tools',
    '#st-screenshot-preview','.st-toast','.st-inline-output'
  ].join(',');
  const sensitive = 'input,textarea,select,button,[contenteditable],iframe,video,audio,canvas';
  const own = '#st-page-tools,.st-inline-output,#st-translate-popup,#st-translate-icon,#st-screenshot-preview,.st-toast';
  const inView = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  let current;

  function eligible(el) {
    return el.isConnected && !el.isContentEditable && !el.closest(ignored) &&
      !el.querySelector(blocks + ',' + sensitive) && el.getClientRects().length &&
      getComputedStyle(el).visibility === 'visible' && /\p{L}/u.test(el.innerText);
  }

  function scroller(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight && /auto|scroll|overlay/.test(getComputedStyle(p).overflowY)) return p;
    }
    return document.scrollingElement;
  }

  // Chrome rounds scrolling to physical pixels. Carry only the fraction left from
  // our own previous edit. Discard it as soon as the user scrolls or layout changes.
  const positions = new WeakMap();
  // Measure at the instant we insert/remove a translation, never at request start.
  // Chrome may have anchored the page already. Only compensate the remaining difference.
  function keepPosition(near, edit) {
    let anchor;
    let best = Infinity;
    for (const el of near) {
      const rect = el.getBoundingClientRect();
      if (!inView(rect)) continue;
      const container = scroller(el);
      const pane = container && container !== document.scrollingElement ? container.getBoundingClientRect() : null;
      const top = Math.max(0, pane?.top || 0);
      const bottom = Math.min(innerHeight,pane?.bottom ?? innerHeight);
      if (rect.bottom <= top || rect.top >= bottom) continue;
      const score = Math.abs(rect.top - top - Math.min(105,(bottom - top) * .16));
      if (score < best) { best = score; anchor = el; }
    }
    if (!anchor) return edit();
    const root = scroller(anchor);
    const y = anchor.getBoundingClientRect().top;
    const preserve = root && root.scrollTop > 1;
    const previous = positions.get(anchor);
    const target = preserve && previous?.root === root && previous.scroll === root.scrollTop &&
      Math.abs(previous.actual - y) < 0.01 ? previous.target : y;
    edit();
    positions.delete(anchor);
    if (preserve && anchor.isConnected) {
      const delta = anchor.getBoundingClientRect().top - target;
      if (Math.abs(delta) < 0.01) return;
      root.scrollBy({ top:delta, behavior:'instant' });
      const actual = anchor.getBoundingClientRect().top;
      if (Math.abs(actual - target) < 1) positions.set(anchor,{ root,scroll:root.scrollTop,actual,target });
    }
  }

  function pieces(text, limit) {
    if (!Number.isInteger(limit) || limit < 2) throw new Error('无效的单次字数上限');
    const result = [];
    while (text.length > limit) {
      let end = limit;
      for (let i = limit; i > limit * .55; i--) {
        if (/[\s。！？.!?；]/u.test(text[i-1])) { end = i; break; }
      }
      if (/[\uD800-\uDBFF]/.test(text[end-1])) end--;
      result.push(text.slice(0,end).trim());
      text = text.slice(end).trimStart();
    }
    if (text) result.push(text);
    return result;
  }

  function toolbar(dark) {
    const bar = document.createElement('section');
    bar.id = 'st-page-tools';
    bar.setAttribute('translate','no');
    bar.setAttribute('aria-label','全文翻译');
    bar.classList.toggle('st-dark-theme',dark);
    const button = (id,label,icon,caption = '') => '<button type="button" class="st-reader-' + id +
      '" title="' + label + '" aria-label="' + label + '">' +
      (icon ? Icons.svg(icon,15) : '') + caption + '</button>';
    bar.innerHTML = '<div class="st-reader-main">' +
      button('fold','收起翻译工具栏','mark') +
      '<div class="st-reader-modes" role="group" aria-label="阅读方式">' +
      button('original','查看原文',null,'原文') + button('both','双语对照',null,'双语') +
      button('translated','查看译文',null,'译文') + '</div>' +
      button('more','更多翻译操作','panel') + button('close','退出全文翻译','close') + '</div>' +
      '<div class="st-reader-info"><span class="st-reader-status"></span>' +
      button('pause','暂停翻译',null,'暂停') + '</div>' +
      '<div class="st-reader-menu" hidden>' + button('all','翻译剩余段落','page','译完全文') +
      button('copy','复制已完成的译文','copy','复制译文') +
      button('retry','重试失败段落','refresh','重试失败段落') + '</div>';
    document.body.append(bar);
    return bar;
  }

  function start(cfg, dark, toast) {
    if (current) { current.expand(); return; }
    const scope = document.querySelector('.markdown-body,.article-content,.post-content,.entry-content') ||
      document.querySelector('main,[role=main]') ||
      (document.querySelectorAll('article').length === 1 && document.querySelector('article')) || document.body;
    const rows = new Map();
    const near = new Set();
    const cache = new Map();
    const session = { ...cfg, engines: [...cfg.engines] };
    const bar = toolbar(dark);
    const ui = name => bar.querySelector('.st-reader-' + name);
    const modes = ['original','both','translated'];
    const address = location.origin + location.pathname + location.search;
    let stopped = false, paused = false, busy = false, all = false, mode = 'both';
    let streak = 0, lastError = '', fallback = '', scheduled = 0;
    const active = () => !stopped && bar.isConnected && scope.isConnected &&
      address === location.origin + location.pathname + location.search;
    const watch = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && rows.has(entry.target)) near.add(entry.target);
        else near.delete(entry.target);
      }
      schedule();
    }, {rootMargin:'0px 0px 320px 0px'});

    function add(el) {
      if (rows.has(el) || !eligible(el)) return;
      rows.set(el,{state:'pending'});
      watch.observe(el);
    }
    function removeOutput(el,row) {
      row.output?.remove();
      if (row.output) el.removeAttribute('data-st-reading');
    }
    function forget(el,row) {
      watch.unobserve(el);
      near.delete(el);
      rows.delete(el);
      removeOutput(el,row);
    }
    function updateMode(el,row) {
      if (!row.output) return;
      el.setAttribute('data-st-reading',mode);
      row.output.hidden = mode === 'original';
    }
    function setMode(next) {
      mode = next;
      for (const name of modes) ui(name).setAttribute('aria-pressed',String(mode === name));
      keepPosition(near,() => rows.forEach((row,el) => updateMode(el,row)));
    }
    function render(el,row,result) {
      const output = document.createElement('span');
      output.className = 'st-inline-output';
      output.setAttribute('translate','no');
      output.lang = result.to;
      output.dir = 'auto';
      output.title = result.engine + ' · ' + Catalog.languages[result.to];
      output.textContent = result.text;
      output.style.setProperty('--st-original-size',getComputedStyle(el).fontSize);
      row.output = output;
      row.result = result;
      row.state = 'done';
      keepPosition(near,() => {
        el.append(output);
        updateMode(el,row);
      });
    }
    function status() {
      let done = 0, failed = 0;
      for (const row of rows.values()) {
        if (row.state === 'done') done++;
        if (row.state === 'failed') failed++;
      }
      const end = done + failed === rows.size;
      if (end) all = false;
      const info = paused ? '已暂停' : end ? '已完成' : all ? '全文翻译' : '随阅读翻译';
      const engine = Catalog.engines[session.primaryEngine].name;
      ui('status').textContent = info + ' ' + done + '/' + rows.size + (failed ? ' · 失败 ' + failed : '') +
        ' · ' + engine;
      ui('status').title = [engine, fallback, lastError].filter(Boolean).join('\n');
      ui('pause').hidden = end;
      ui('pause').textContent = paused ? '继续' : '暂停';
      ui('pause').setAttribute('aria-label',paused ? '继续翻译' : '暂停翻译');
      ui('pause').title = ui('pause').getAttribute('aria-label');
      ui('retry').hidden = !failed;
      ui('all').hidden = end || all;
      ui('copy').disabled = !done;
    }

    function nextBlock() {
      let closest, min = Infinity;
      for (const el of near) {
        if (rows.get(el)?.state !== 'pending') continue;
        const r = el.getBoundingClientRect();
        // Recheck geometry in case an earlier translation moved this block offscreen.
        if (r.bottom <= 0 || r.top >= innerHeight + 320) continue;
        const distance = inView(r) ? Math.max(r.top,0) : innerHeight + Math.abs(r.top);
        if (distance < min) { min = distance; closest = el; }
      }
      if (closest || !all) return closest;
      for (const [el,row] of rows) if (row.state === 'pending') return el;
    }
    async function translate(row, valid) {
      const { from,to } = Catalog.direction(row.source,cfg);
      const key = [from,to,row.source].join('\n');
      if (cache.has(key)) return cache.get(key);
      const parts = row.parts ||= [];
      let engine;
      const chunks = pieces(row.source,cfg.maxTranslations);
      for (const part of chunks.slice(parts.length)) {
        const result = await Translation.translate(session,part,from,to,{ active:() => valid() && !paused && !document.hidden });
        if (!valid()) return;
        if (result.errors.length) {
          session.engines = session.engines.slice(session.engines.indexOf(result.id));
          session.primaryEngine = result.id;
          fallback = result.errors.join('\n');
        }
        engine = result.engine;
        parts.push(result.translatedText);
      }
      const result = { engine,to,text:parts.join('\n') };
      if (cache.size >= 300) cache.delete(cache.keys().next().value);
      cache.set(key,result);
      return result;
    }
    function schedule() {
      if (busy || scheduled || stopped || paused || document.hidden) return;
      scheduled = requestAnimationFrame(() => { scheduled = 0; pump(); });
    }
    async function pump() {
      if (!active()) { close(); return; }
      if (busy || paused || document.hidden) return;
      const el = nextBlock();
      if (!el) return;
      const row = rows.get(el);
      if (!eligible(el)) {
        forget(el,row);
        status();
        schedule();
        return;
      }
      const source = el.innerText.trim();
      if (source !== row.source) row.parts = [];
      row.source = source;
      const valid = () => active() && rows.get(el) === row && el.isConnected;
      busy = true;
      try {
        const result = await translate(row,valid);
        if (valid() && result && el.innerText.trim() === row.source) {
          render(el,row,result);
          streak = 0;
        }
      } catch (e) {
        if (valid() && !paused && !document.hidden) {
          lastError = e.message;
          row.state = 'failed';
          if (++streak >= 3) paused = true;
          if (streak === 1 || streak === 3) toast((paused ? '连续失败，已暂停 · ' : '') + lastError);
        }
      } finally {
        busy = false;
        if (active()) { status(); schedule(); }
      }
    }

    // Only process changed subtrees. Never queue our own translated text as new input.
    const changes = new MutationObserver(records => {
      if (!active()) { close(); return; }
      const added = new Set(), changed = new Set();
      let removed = false;
      for (const record of records) {
        const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        if (!target || target.closest(own)) continue;
        if (record.type === 'childList') {
          const nodes = [...record.addedNodes,...record.removedNodes];
          if (nodes.length && nodes.every(n => n.nodeType === Node.ELEMENT_NODE && n.matches(own))) continue;
          if (record.removedNodes.length) removed = true;
          for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) added.add(node);
        }
        const parent = target.closest(blocks);
        if (parent && scope.contains(parent)) changed.add(parent);
      }
      if (!removed && !changed.size && !added.size) return;
      if (removed) {
        for (const [el,row] of rows) if (!scope.contains(el)) forget(el,row);
      }
      for (const el of changed) {
        const row = rows.get(el);
        if (row) keepPosition(near,() => forget(el,row));
        add(el);
      }
      for (const el of added) {
        if (!scope.contains(el) || el.closest(ignored)) continue;
        if (el.matches(blocks)) add(el);
        el.querySelectorAll(blocks).forEach(add);
      }
      status();
      schedule();
    });

    function fold(value) {
      bar.classList.toggle('st-folded',value);
      const label = value ? '展开翻译工具栏' : '收起翻译工具栏';
      ui('fold').title = label;
      ui('fold').setAttribute('aria-label',label);
      ui('fold').setAttribute('aria-expanded',String(!value));
      ui('menu').hidden = true;
      ui('more').setAttribute('aria-expanded','false');
    }
    function close() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(scheduled);
      watch.disconnect();
      changes.disconnect();
      document.removeEventListener('visibilitychange',schedule);
      window.removeEventListener('popstate',onNavigation);
      window.removeEventListener('pagehide',close);
      keepPosition(near,() => rows.forEach((row,el) => removeOutput(el,row)));
      bar.remove();
      rows.clear();
      near.clear();
      cache.clear();
      current = null;
    }
    function onNavigation() { if (!active()) close(); }
    function resume() {
      paused = false;
      streak = 0;
      status();
      schedule();
    }
    for (const name of modes) ui(name).onclick = () => setMode(name);
    ui('close').onclick = close;
    ui('fold').onclick = () => fold(!bar.classList.contains('st-folded'));
    ui('more').onclick = () => {
      ui('menu').hidden = !ui('menu').hidden;
      ui('more').setAttribute('aria-expanded',String(!ui('menu').hidden));
    };
    ui('pause').onclick = () => {
      if (paused) resume();
      else { paused = true; status(); }
    };
    ui('all').onclick = () => {
      all = true;
      fold(false);
      resume();
    };
    ui('retry').onclick = () => {
      for (const row of rows.values()) if (row.state === 'failed') row.state = 'pending';
      lastError = '';
      fold(false);
      resume();
    };
    ui('copy').onclick = async () => {
      const lines = Array.from(scope.querySelectorAll(blocks),el => rows.get(el)?.result?.text).filter(Boolean);
      try {
        await navigator.clipboard.writeText(lines.join('\n\n'));
        toast('已复制 ' + lines.length + ' 段译文');
      } catch { toast('复制失败，请手动选择译文'); }
      fold(false);
    };
    bar.addEventListener('click',e => e.stopPropagation());
    bar.addEventListener('click',e => { if (!e.isTrusted) e.stopImmediatePropagation(); },true);
    scope.querySelectorAll(blocks).forEach(add);
    if (!rows.size) {
      close();
      toast('没有找到可翻译的正文');
      return;
    }
    current = { close, expand:() => fold(false) };
    fold(false);
    setMode(mode);
    status();
    changes.observe(document.body,{ childList:true, subtree:true, characterData:true });
    document.addEventListener('visibilitychange',schedule);
    window.addEventListener('popstate',onNavigation);
    window.addEventListener('pagehide',close);
  }
  return {
    start, pieces, keepPosition,
    running:() => Boolean(current),
    close:() => current?.close()
  };
})();
