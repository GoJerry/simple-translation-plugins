// Shared by the selection bubble, toolbar, settings tests and full-page translation.
const Translation = (() => {
  'use strict';

  async function one(id, text, from, to, testConfig) {
    if (!Catalog.ids.includes(id)) throw new Error('不支持此引擎');
    if (!text.trim()) throw new Error('请输入原文');
    if (from === to) throw new Error('请选择不同的语言');
    if (id === 'local') return LocalTranslate.translate(text, from, to);
    const message = { action: 'translate-online', id, text, from, to };
    if (testConfig) {
      // Send only the current card's fields to the worker.
      message.testConfig = Object.fromEntries(Catalog.engines[id].fields.map(field => {
        const key = id + '-' + field;
        return [key, testConfig[key] || ''];
      }));
    }
    const result = await chrome.runtime.sendMessage(message);
    if (result?.error) throw new Error(result.error);
    if (!result?.translatedText) throw new Error('未收到译文，请刷新页面重试');
    return result;
  }

  async function translate(config, text, from, to, { engine = config.primaryEngine, fallback = true, active = () => true } = {}) {
    const errors = [];
    const ids = fallback && config.allowFallback
      ? [engine, ...config.engines.filter(id => id !== engine)] : [engine];
    if (text.length > config.maxTranslations) throw new Error('原文超出设置的 ' + config.maxTranslations + ' 字上限');
    for (const id of ids) {
      if (!active()) throw new Error('已取消翻译');
      try {
        const result = await one(id, text, from, to);
        let detectedLang = Catalog.normalize(result.detectedLang);
        if (detectedLang === 'auto') detectedLang = from === 'auto' ? await Catalog.detect(text) : from;
        return { ...result, engine: Catalog.engines[id].name, id, detectedLang, errors };
      } catch (err) {
        const name = Catalog.engines[id].name;
        const msg = err.message || '翻译失败';
        errors.push(msg.startsWith(name) ? msg : name + ' · ' + msg);
      }
    }
    throw new Error(errors.join('\n'));
  }

  function history(config, sourceText, result, targetLang) {
    if (!config.enableHistory) return;
    chrome.runtime.sendMessage({ action: 'save-to-history', data: {
      sourceText, translatedText: result.translatedText, sourceLang: result.detectedLang,
      targetLang, engine: result.engine
    } }).catch(() => {});
  }

  return { one, translate, history };
})();
