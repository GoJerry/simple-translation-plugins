const UI = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { languages, codes } = Catalog;
  const popular = ['zh','en','ja','ko','zh-TW','fr','de','es','ru','yue','pt','ar'];
  const names = locale => new Intl.DisplayNames([locale], { type: 'language', fallback: 'code' });
  const english = names('en');
  const ordered = [...codes].sort((a,b) => languages[a].localeCompare(languages[b], 'zh'));
  const labels = Object.fromEntries(codes.map(code => {
    const native = names(code).of(code);
    return [code, { native, terms: [languages[code], code, native, english.of(code)].join(' ').toLowerCase() }];
  }));
  let timer;
  const toast = text => {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { el.hidden = true; }, 2400);
  };

  function icons(root = document) {
    for (const el of root.querySelectorAll('[data-icon]')) {
      el.innerHTML = Icons.svg(el.dataset.icon, el.dataset.size || 18);
    }
  }

  // Native select stays the source of truth for forms. A single searchable list serves every field.
  let active;
  const menu = document.createElement('div');
  menu.className = 'language-menu';
  menu.hidden = true;
  menu.innerHTML = '<div class="search">' + Icons.svg('search') +
    '<input type="search" aria-label="搜索语言" placeholder="语言、英文名或代码" autocomplete="off"></div>' +
    '<div role="listbox" id="language-list" aria-label="可选语言"></div>';
  document.body.append(menu);
  const input = menu.querySelector('input');
  const list = menu.lastElementChild;
  function close(focus = true) {
    if (!active) return;
    active.button.setAttribute('aria-expanded', 'false');
    if (focus) active.button.focus();
    active = null;
    menu.hidden = true;
  }
  function position() {
    if (!active) return;
    const rect = active.button.getBoundingClientRect();
    const width = Math.min(322, innerWidth - 24);
    const above = rect.bottom + 320 > innerHeight && rect.top > innerHeight - rect.bottom;
    const room = (above ? rect.top : innerHeight - rect.bottom) - 16;
    menu.style.width = width + 'px';
    menu.style.left = Math.max(12,Math.min(rect.left,innerWidth - width - 12)) + 'px';
    menu.style.maxHeight = Math.max(145,Math.min(335,room)) + 'px';
    menu.style.top = above ? 'auto' : (rect.bottom + 6) + 'px';
    menu.style.bottom = above ? (innerHeight - rect.top + 6) + 'px' : 'auto';
  }
  function render() {
    list.replaceChildren();
    const query = input.value.toLowerCase().trim();
    const current = active.select.value;
    const section = (title, keys) => {
      if (!keys.length) return;
      const header = document.createElement('div');
      header.className = 'menu-caption';
      header.textContent = title;
      list.append(header);
      for (const code of keys) {
        const row = document.createElement('button');
        row.type = 'button';
        row.setAttribute('role','option');
        row.setAttribute('aria-selected', String(code === current));
        row.textContent = languages[code];
        const other = document.createElement('span');
        other.textContent = labels[code]?.native || '';
        row.append(other);
        if (current === code) row.insertAdjacentHTML('beforeend',Icons.svg('check',16));
        row.onclick = () => {
          const { select } = active;
          select.value = code;
          close();
          select.dispatchEvent(new Event('change', { bubbles: true }));
        };
        list.append(row);
      }
    };
    const all = active.auto ? ['auto', ...ordered] : ordered;
    if (query) {
      const results = all.filter(code => (labels[code]?.terms || '自动检测 auto').includes(query));
      results.sort((a,b) => Number(b === query) - Number(a === query));
      section('搜索结果', results);
      if (!results.length) list.textContent = '没有匹配的语言';
    } else {
      const top = [...new Set([current, ...(active.auto ? ['auto'] : []), ...popular])];
      section('常用语言', top);
      section('其他语言', ordered.filter(code => !top.includes(code)));
    }
    list.scrollTop = 0;
  }
  document.addEventListener('pointerdown', event => {
    if (active && !menu.contains(event.target) && !active.button.contains(event.target)) close(false);
  });
  document.addEventListener('focusin', event => {
    if (active && !menu.contains(event.target) && !active.button.contains(event.target)) close(false);
  });
  menu.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Enter' && e.target === input) { e.preventDefault(); list.querySelector('button')?.click(); }
    if (['ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const items = [input,...list.querySelectorAll('button')];
      items[(items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  };
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position);
  input.oninput = render;

  function picker(id, auto = false) {
    const select = $(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'language-trigger';
    button.setAttribute('aria-controls','language-list');
    button.setAttribute('aria-haspopup','listbox');
    button.setAttribute('aria-expanded','false');
    select.hidden = true;
    for (const code of (auto ? ['auto', ...codes] : codes)) select.add(new Option(languages[code], code));
    select.after(button);
    const sync = () => {
      button.innerHTML = '<span></span>' + Icons.svg('down',15);
      button.firstChild.textContent = languages[select.value];
      button.setAttribute('aria-label', select.getAttribute('aria-label') + ' ' + languages[select.value]);
    };
    select.addEventListener('change',sync);
    button.onclick = () => {
      if (active?.button === button) return close();
      close(false);
      active = { select, button, auto };
      input.value = '';
      menu.hidden = false;
      render();
      position();
      button.setAttribute('aria-expanded', 'true');
      input.focus();
    };
    sync();
    return value => { select.value = value; sync(); };
  }
  async function copy(text) {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); toast('已复制译文'); }
    catch { toast('复制失败，请手动选择译文'); }
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  function theme(value) {
    preference = value;
    document.documentElement.dataset.theme = value === 'system' ? (media.matches ? 'dark' : 'light') : value;
  }
  media.addEventListener('change', () => theme(preference));
  icons();
  return { $, picker, icons, copy, toast, theme };
})();
