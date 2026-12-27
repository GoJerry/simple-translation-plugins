// Extract text only. Never mount document markup, run macros or resolve external relationships.
const DocumentFormats = (() => {
  'use strict';
  const { ext,kind,mime,checkSize } = DocumentSource;
  const limit = 2000000;
  const maxRows = 20000;
  const maxPages = 1000;
  const tooLarge = () => new Error('文档过长，请拆分到 1000 页、2 万段、200 万字以内。');
  function measure() {
    let pages = 0, rows = 0, chars = 0;
    return paragraphs => {
      if (++pages > maxPages || (rows += paragraphs.length) > maxRows) throw tooLarge();
      for (const line of paragraphs) if ((chars += line.length) > limit) throw tooLarge();
    };
  }
  function decode(data) {
    const [a,b] = data;
    if (a === 255 && b === 254) return new TextDecoder('utf-16le').decode(data);
    if (a === 254 && b === 255) return new TextDecoder('utf-16be').decode(data);
    if (data.subarray(0,1024).includes(0)) throw new Error('无法按纯文本打开这个文件。');
    try { return new TextDecoder('utf-8',{fatal:true}).decode(data); }
    catch { return new TextDecoder('gb18030').decode(data); }
  }
  function fileType(file, data) {
    const extension = ext(file.name);
    if (new TextDecoder().decode(data.subarray(0,1024)).includes('%PDF-')) return 'pdf';
    const type = kind(extension) ? extension : mime[file.type];
    if (!type || (['doc','xls','ppt'].includes(extension))) {
      throw new Error('暂不支持此格式。旧版 Office 文件请先另存为 DOCX、PPTX、XLSX 或 PDF。');
    }
    return type;
  }
  function lines(text) {
    if (text.length > limit) throw tooLarge();
    const out = [];
    for (const match of text.matchAll(/[^\r\n]+/gu)) {
      const line = match[0].trim();
      if (line) out.push(line);
      if (out.length > maxRows) throw tooLarge();
    }
    return out;
  }
  function htmlText(text) {
    // Template contents are inert even for img/iframe. Keep only plain text.
    const template = document.createElement('template');
    template.innerHTML = text;
    const body = template.content;
    body.querySelectorAll('script,style,link,meta,iframe,object,embed,svg,noscript,template,form,head,title').forEach(n => n.remove());
    body.querySelectorAll('br,p,li,div,tr,h1,h2,h3,h4,h5,h6,blockquote,section').forEach(n => n.after('\n'));
    return body.textContent;
  }
  const elements = (node,tag) => Array.from(node.getElementsByTagNameNS('*',tag));
  const field = (node,tag) => elements(node,tag).map(t => t.textContent).join('');
  function xml(bytes) {
    const text = decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('不支持带外部声明的文档。');
    const doc = new DOMParser().parseFromString(text,'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('文档结构损坏，请尝试另存为 PDF。');
    return doc;
  }
  async function office(data, type) {
    const { unzipSync } = await import('./vendor/fflate.mjs');
    const patterns = {
      docx:/^word\/document\.xml$/, pptx:/^ppt\/slides\/slide\d+\.xml$/,
      xlsx:/^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/
    };
    const pattern = patterns[type] || /^content\.xml$/;
    let total = 0, count = 0, selected = 0;
    const files = unzipSync(data,{ filter:entry => {
      if (++count > 20000) throw tooLarge();
      if (!pattern.test(entry.name)) return false;
      const size = entry.originalSize;
      if (++selected > maxPages + 1 || !Number.isSafeInteger(size) || size < 0 ||
          size > 16 * 1024 * 1024 || (total += Math.max(size,entry.size)) > 32 * 1024 * 1024) throw tooLarge();
      return true;
    } });
    const strings = files['xl/sharedStrings.xml'];
    const shared = strings ? elements(xml(strings),'si').map(si => field(si,'t')) : [];
    delete files['xl/sharedStrings.xml'];
    const sections = [];
    const check = measure();
    function section(label,paragraphs) {
      check(paragraphs);
      sections.push({label,paragraphs});
    }
    const names = Object.keys(files).sort((a,b) => a.localeCompare(b,'en',{numeric:true}));
    for (const name of names) {
      const doc = xml(files[name]);
      const num = name.match(/\d+/)?.[0];
      if (type === 'xlsx') {
        const rows = [];
        let length = 0;
        for (const row of elements(doc,'row')) {
          const cells = [];
          for (const c of elements(row,'c')) {
            const t = c.getAttribute('t'), v = field(c,'v');
            const text = t === 's' ? shared[v] || '' : t === 'inlineStr' ? field(c,'t') : v;
            if ((length += text.length + 3) > limit) throw tooLarge();
            if (text) cells.push(text);
          }
          if (cells.length) rows.push(cells.join('  ·  '));
        }
        section('工作表 ' + num,rows);
      } else if (type === 'pptx' || type === 'docx') {
        const paragraphs = elements(doc,'p').map(p => field(p,'t').trim()).filter(Boolean);
        section(type === 'pptx' ? '幻灯片 ' + num : '文档正文',paragraphs);
      } else {
        const tag = {odp:'page',ods:'table'}[type];
        const parts = tag ? elements(doc,tag) : [doc];
        parts.forEach((part,index) => {
          const paragraphs = elements(part,'*').filter(n => ['p','h'].includes(n.localName))
            .map(n => n.textContent.trim()).filter(Boolean);
          section(tag ? (type === 'odp' ? '幻灯片 ' : '工作表 ') + (index + 1) : '文档正文',paragraphs);
        });
      }
    }
    return sections;
  }

  // PDF text runs can be fragments of a word, full lines, or a new column.
  function pdfParagraphs(items) {
    const output = [];
    let paragraph = '', previous, end = false;
    for (const item of items) {
      if (!item.str?.trim()) {
        if (item.hasEOL) end = true;
        else if (item.str && paragraph) paragraph += ' ';
        continue;
      }
      const [, , , , x,y] = item.transform;
      const h = Math.max(item.height || Math.abs(item.transform[3]),1);
      const lineBreak = previous && (end || Math.abs(y - previous.y) > h * .6);
      const split = previous && lineBreak && (
        Math.abs(y - previous.y) > Math.max(h,previous.h) * 1.7 || y > previous.y + h ||
        Math.abs(h - previous.h) > h * .17 || /[。！？.!?…:：]\s*$/u.test(paragraph) || paragraph.length > 800);
      if (split) { output.push(paragraph.trim()); paragraph = ''; }
      const run = item.str;
      if (paragraph && lineBreak && /[A-Za-z]-$/.test(paragraph) && /^[a-z]/.test(run)) {
        paragraph = paragraph.slice(0,-1);
      } else if (paragraph && (lineBreak || x - previous.right > h * .18) &&
        !/[\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(paragraph) && !/^\s/.test(run)) {
        paragraph += ' ';
      }
      paragraph += run;
      previous = { right:x + item.width,y,h };
      end = item.hasEOL;
    }
    if (paragraph.trim()) output.push(paragraph.trim());
    return output;
  }
  async function parse(file) {
    checkSize(file.size);
    if (!file.size) throw new Error('文件内容为空。');
    const data = new Uint8Array(await file.arrayBuffer());
    const type = fileType(file,data);
    switch (kind(type)) {
      case 'pdf': return {type,data};
      case 'image': return {type,image:file};
      case 'office': return {type,sections:await office(data,type)};
      default: {
        if (data.byteLength > limit * 4) throw tooLarge();
        const text = decode(data);
        const paragraphs = lines(kind(type) === 'html' ? htmlText(text) : text);
        return {type,sections:[{label:'文档正文',paragraphs}]};
      }
    }
  }
  return { parse, measure, lines, fileType, decode, pdfParagraphs, maxPages, tooLarge };
})();
