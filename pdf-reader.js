// PDF.js renders a selectable text layer over each local canvas. Reserve its height
// before rendering so discarding a distant canvas never moves the reading position.
const PdfReader = (() => {
  'use strict';
  async function render(data, signal, append) {
    const pdf = await import('./vendor/build/pdf.min.mjs');
    signal.throwIfAborted();
    const asset = path => chrome.runtime.getURL('vendor/' + path);
    pdf.GlobalWorkerOptions.workerSrc = asset('build/pdf.worker.min.mjs');
    const task = pdf.getDocument({
      data, isEvalSupported:false, useWasm:false, enableXfa:false, useWorkerFetch:true,
      cMapUrl:asset('cmaps/'), cMapPacked:true, standardFontDataUrl:asset('standard_fonts/'),
      wasmUrl:asset('wasm/'), maxImageSize:32000000, canvasMaxAreaInBytes:32000000
    });
    const active = new Map();
    const near = new Set();
    const remove = figure => {
      const job = active.get(figure);
      if (!job) return;
      active.delete(figure);
      job.render?.cancel();
      job.layer?.cancel();
      figure.replaceChildren();
      job.page?.cleanup();
    };
    const watch = new IntersectionObserver(entries => {
      for (const {target,isIntersecting} of entries) {
        if (isIntersecting && !signal.aborted) {
          near.add(target);
          paint(target);
        } else {
          near.delete(target);
          remove(target);
        }
      }
    },{ rootMargin:'650px 0px' });
    const resize = new ResizeObserver(entries => {
      for (const {target} of entries) if (near.has(target)) paint(target);
    });
    signal.addEventListener('abort',() => {
      watch.disconnect();
      resize.disconnect();
      near.clear();
      active.forEach((_,figure) => remove(figure));
      task.destroy().catch(() => {});
    },{once:true});

    const doc = await task.promise;
    if (doc.numPages > DocumentFormats.maxPages) throw DocumentFormats.tooLarge();
    async function paint(figure) {
      const width = figure.clientWidth;
      if (!width || active.get(figure)?.width === width) return;
      remove(figure);
      const job = {width};
      const valid = () => !signal.aborted && active.get(figure) === job;
      active.set(figure,job);
      try {
        const page = job.page = await doc.getPage(Number(figure.dataset.page));
        if (!valid()) return;
        const viewport = page.getViewport({scale:width / page.getViewport({scale:1}).width});
        const factor = Math.min(2.5,Math.max(1.6,devicePixelRatio),
          3500 / Math.max(width,viewport.height),Math.sqrt(5000000 / (width * viewport.height)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(width * factor);
        canvas.height = Math.ceil(viewport.height * factor);
        const layer = document.createElement('div');
        layer.className = 'textLayer';
        layer.style.setProperty('--total-scale-factor',viewport.scale * viewport.userUnit);
        figure.replaceChildren(canvas,layer);
        job.render = page.render({ canvas, viewport,transform:[factor,0,0,factor,0,0] });
        job.layer = new pdf.TextLayer({ textContentSource:page.streamTextContent(),container:layer,viewport });
        const [picture, text] = await Promise.allSettled([job.render.promise,job.layer.render()]);
        if (!valid()) return;
        if (picture.status === 'rejected') throw picture.reason;
        if (text.status === 'rejected') layer.remove();
        canvas.dataset.ready = 'true';
      } catch {
        if (valid()) figure.textContent = '这页无法预览，可在原标签页查看。';
      }
    }
    for (let n = 1; n <= doc.numPages; n++) {
      signal.throwIfAborted();
      const page = await doc.getPage(n);
      const box = page.getViewport({scale:1});
      const content = await page.getTextContent().catch(() => ({items:[]}));
      const paragraphs = DocumentFormats.pdfParagraphs(content.items);
      signal.throwIfAborted();
      const figure = append({label:'第 ' + n + ' 页', paragraphs, preview:true},doc.numPages);
      figure.dataset.page = n;
      figure.style.aspectRatio = box.width + '/' + box.height;
      watch.observe(figure);
      resize.observe(figure);
      page.cleanup();
    }
  }
  return { render };
})();
