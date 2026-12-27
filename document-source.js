// Only tab IDs cross into reader URLs. Never put local paths, signed URLs or selections there.
const DocumentSource = (() => {
  'use strict';
  const types = {
    pdf:'pdf', docx:'office', pptx:'office', xlsx:'office', odt:'office', odp:'office', ods:'office',
    png:'image', jpg:'image', jpeg:'image', webp:'image', bmp:'image',
    html:'html', htm:'html'
  };
  for (const type of 'txt text md markdown csv tsv log json jsonl xml yaml yml srt vtt'.split(' ')) types[type] = 'text';
  const mime = {
    'application/pdf':'pdf', 'text/plain':'txt', 'text/markdown':'md', 'text/csv':'csv',
    'application/json':'json', 'text/xml':'xml', 'application/xml':'xml', 'text/html':'html',
    'image/jpeg':'jpg', 'image/png':'png','image/webp':'webp','image/bmp':'bmp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'
  };
  const accept = Object.keys(types).map(name => '.' + name).join(',');
  const ext = name => String(name).match(/\.([a-z\d]+)$/i)?.[1].toLowerCase() || '';
  const kind = extension => Object.hasOwn(types,extension) ? types[extension] : '';
  const maxSize = 50 * 1024 * 1024;
  function checkSize(bytes) {
    if (bytes > maxSize) throw new Error('文件超过 50 MB，请拆分后打开。');
  }
  function describe(tab) {
    let url;
    try { url = new URL(tab.url); } catch { /* No access to this tab. */ }
    const local = url?.protocol === 'file:';
    const remote = ['https:','http:'].includes(url?.protocol);
    let name = url?.pathname.split('/').pop() || '';
    try { name = decodeURIComponent(name); } catch { /* Keep undecodable names. */ }
    const extension = ext(name);
    const pdf = extension === 'pdf' || /\.pdf\b/i.test(tab.title || '') ||
      /[=/]([^&]*\.pdf)(?:$|&)/i.test(url?.search || '');
    const supported = (local || remote) && (pdf || (kind(extension) && (local || kind(extension) !== 'html')));
    const page = Number(url?.hash.match(/[#&]page=(\d+)/i)?.[1]) || 1;
    return { url, local, remote, name, pdf, supported, page, extension };
  }
  function open(tabId) {
    const url = chrome.runtime.getURL('reader.html') + (Number.isInteger(tabId) ? '?tab=' + tabId : '');
    return chrome.tabs.create({ url });
  }
  async function readTab(id,signal) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) throw new Error('原标签页已关闭，请选择文件。');
    const {url,local,remote,name,page,extension} = describe(tab);
    if (local && !(await chrome.extension.isAllowedFileSchemeAccess())) {
      throw new Error('Chrome 未允许直接读取本地文件。请选择或拖入刚才打开的文件。');
    }
    if ((!local && !remote) || url.username || url.password || (local && url.hostname)) {
      throw new Error('无法直接读取此标签页，请把文件保存到本机后选择或拖入。');
    }
    let response;
    try {
      response = await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
    } catch { throw new Error('无法重新读取文件，请从本机选择。需要登录的文件请先下载。'); }
    if (!response.ok || !response.body) throw new Error('无法读取此文档，请先下载再打开。');
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (remote && (type === 'text/html' || type === 'application/xhtml+xml')) {
      await response.body.cancel();
      throw new Error('这是网页或登录页面。请用网页全文翻译，或下载文档后打开。');
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      checkSize(Number(response.headers.get('content-length')));
      for (;;) {
        const { done,value } = await reader.read();
        if (done) break;
        checkSize(size += value.byteLength);
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    return { file:new File(chunks,name || ('文档.' + (mime[type] || extension || 'pdf')),{type}),page };
  }
  return { ext, kind, accept, mime, checkSize, describe, open, readTab };
})();
