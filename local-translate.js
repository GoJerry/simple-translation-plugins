// Chrome 内置翻译。语言包只在用户点击设置页的准备按钮时下载。
const LocalTranslate = (() => {
  'use strict';

  function languagePair(text, from, to) {
    const normalize = (lang) => lang === 'zh-CN' ? 'zh' : lang;
    let sourceLanguage = normalize(from);
    let targetLanguage = normalize(to);
    if (from === 'auto') {
      if (/\p{Script=Han}/u.test(text) && !/[\u3040-\u30ff]/.test(text)) {
        sourceLanguage = 'zh';
        if (targetLanguage === 'zh') targetLanguage = 'en';
      } else if (/[a-z]/i.test(text) && !/\p{L}/u.test(text.replace(/[a-z]/gi, ''))) {
        sourceLanguage = 'en';
      } else {
        throw new Error('本地翻译无法判断原文语言，请手动选择源语言');
      }
    }
    if (sourceLanguage === targetLanguage) throw new Error('请选择不同的源语言和目标语言');
    return { sourceLanguage, targetLanguage };
  }

  async function translate(text, from, to, onProgress) {
    if (!globalThis.Translator) throw new Error('当前浏览器或页面不支持本地翻译');
    const pair = languagePair(text, from, to);
    const state = await Translator.availability(pair);
    if (state === 'unavailable') throw new Error('Chrome 暂不支持此语言组合');
    if (state !== 'available' && !onProgress) throw new Error('请先在插件设置中准备本地语言包');
    const translator = await Translator.create({
      ...pair,
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', e => onProgress?.(Math.round(e.loaded * 100)));
      }
    });
    try {
      const translatedText = (await translator.translate(text)).trim();
      if (!translatedText) throw new Error('本地翻译未返回译文');
      return { translatedText, detectedLang: pair.sourceLanguage, engine: 'Chrome 本地翻译' };
    } finally {
      translator.destroy();
    }
  }

  return { translate };
})();
