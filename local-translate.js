// Only the options page supplies a progress callback, during a user gesture.
const LocalTranslate = (() => {
  'use strict';
  const localCode = code => ({ 'zh-TW': 'zh-Hant', tl: 'fil', no: 'nb' })[code] || code;
  async function check(text, from, to) {
    if (!globalThis.Translator) throw new Error('当前浏览器或页面不支持 Chrome 本地翻译');
    if (from === 'auto') {
      from = await Catalog.detect(text);
      if (from === 'auto') throw new Error('本地识别不确定，请手动选择源语言');
    }
    if (from === to) throw new Error('请选择不同的源语言与目标语言');
    const pair = { sourceLanguage: localCode(from), targetLanguage: localCode(to) };
    return { from, pair, state: await Translator.availability(pair) };
  }
  async function ready(text, from, to) {
    try { return (await check(text,from,to)).state === 'available'; }
    catch { return false; }
  }
  async function translate(text, source, to, onProgress) {
    const { from, pair, state } = await check(text,source,to);
    if (state === 'unavailable') throw new Error('Chrome 不支持此语言组合，请换用其他引擎');
    if (state !== 'available' && !onProgress) throw new Error('请先在设置中准备本地语言包');
    const translator = await Translator.create({
      ...pair,
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', e => onProgress?.(Math.round(e.loaded * 100)));
      }
    });
    try {
      const translatedText = (await translator.translate(text)).trim();
      if (!translatedText) throw new Error('本地翻译未返回有效译文');
      return { translatedText, detectedLang: from, engine: 'Chrome 本地翻译' };
    } finally {
      translator.destroy();
    }
  }

  return { translate, ready };
})();
