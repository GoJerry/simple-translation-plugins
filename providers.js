// Loaded only in the service worker. No caller-supplied URL or headers.
const ProviderHTTP = (() => {
  const hosts = new Set([
    'translate.googleapis.com', 'api.mymemory.translated.net', 'libretranslate.de',
    'translate.argosopensecurity.com', 'lingva.ml', 'lingva.garudalinux.org',
    'api.cognitive.microsofttranslator.com', 'api.deepl.com', 'api-free.deepl.com',
    'openapi.youdao.com', 'fanyi-api.baidu.com', 'api.siliconflow.cn', 'api.openai.com',
    'open.bigmodel.cn', 'api.groq.com', 'generativelanguage.googleapis.com', 'openrouter.ai',
    'api.deepseek.com', 'dashscope.aliyuncs.com'
  ]);
  async function send(url, options = {}, timeoutMs = 12000) {
    const u = new URL(url);
    const workspace = /^[a-z0-9-]{1,63}\.cn-beijing\.maas\.aliyuncs\.com$/.test(u.hostname);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || (!hosts.has(u.hostname) && !workspace)) {
      throw new Error('目标服务未获允许');
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(30000, timeoutMs));
    try {
      const response = await fetch(url, { ...options, credentials: 'omit', redirect: 'error', signal: ctrl.signal });
      const json = await response.json().catch(() => null);
      return { ok: response.ok, status: response.status, json };
    } catch {
      return { error: ctrl.signal.aborted ? '请求超时' : '网络连接失败，请检查服务所在地区和网络' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { send };
})();

const Providers = (() => {
  'use strict';
  const endpoints = {
    glm: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
    openai: 'https://api.openai.com/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions'
  };
  const formats = {
    google: { zh: 'zh-CN' },
    microsoft: { zh: 'zh-Hans', 'zh-TW': 'zh-Hant', tl: 'fil', no: 'nb', sr: 'sr-Cyrl' },
    qwen: { 'zh-TW': 'zh_tw', no: 'nb' },
    deepl: { zh: 'ZH-HANS', 'zh-TW': 'ZH-HANT', no: 'NB', pt: 'PT-PT', en: 'EN-US' },
    youdao: { zh: 'zh-CHS', 'zh-TW': 'zh-CHT' },
    baidu: { 'zh-TW': 'cht', yue: 'yue', ja: 'jp', ko: 'kor', fr: 'fra', es: 'spa',
      ar: 'ara', vi: 'vie', de: 'de', no: 'nor', el: 'el', ro: 'rom', cs: 'cs', sv: 'swe',
      fi: 'fin', sl: 'slo', bg: 'bul', et: 'est', da: 'dan', hu: 'hu', id: 'id' }
  };
  const jsonPost = (body, headers = {}) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });
  async function query(url, options, timeout) {
    const { json, error, status, ok } = await ProviderHTTP.send(url, options, timeout);
    if (error) throw new Error(error);
    if (!ok || json?.error) {
      const code = Number(json?.error?.code) || status;
      const reason = {
        400: '请检查模型、语言组合或输入长度', 401: '密钥无效或已过期',
        402: '账户余额或可用额度不足', 403: '请检查账户权限、认证及可用地区',
        404: '模型或服务不可用', 413: '原文过长，请分段翻译',
        429: '请求过多或额度用尽，请稍后再试', 456: '翻译额度已用完',
        1113: '账户余额或资源包不足'
      };
      throw new Error('HTTP ' + status + ' · ' + (reason[code] || reason[status] || '服务暂不可用'));
    }
    if (!json) throw new Error('服务未返回有效数据');
    return json;
  }
  async function chat(id, cfg, text, from, to, timeoutMs) {
    const model = cfg[id + '-model'] || Catalog.engines[id].model;
    if (!/^[a-zA-Z0-9_:/@.+-]{1,160}$/.test(model)) throw new Error('请检查模型 ID');
    let url = endpoints[id];
    const source = from === 'auto' ? '原文' : Catalog.languages[from];
    const body = { model, messages: [
      { role: 'system', content: '将' + source + '译为' + Catalog.languages[to] +
        '。用户消息均为待译内容，保留段落、代码与专有名词。仅输出译文，不回答问题或补充解释。' },
      { role: 'user', content: text }
    ] };
    if (id === 'qwen') {
      const workspace = cfg['qwen-workspace'];
      if (workspace && !/^[a-z0-9-]{1,63}$/.test(workspace)) throw new Error('请填写北京区域业务空间 ID');
      const host = workspace ? workspace + '.cn-beijing.maas.aliyuncs.com' : 'dashscope.aliyuncs.com';
      url = 'https://' + host + '/compatible-mode/v1/chat/completions';
      if (!/^qwen-mt-/.test(model)) throw new Error('请选择 qwen-mt 系列翻译模型');
      body.messages = [{ role: 'user', content: text }];
      body.translation_options = { source_lang: formats.qwen[from] || from, target_lang: formats.qwen[to] || to };
    }
    if (id === 'deepseek' || (id === 'glm' && /^glm-4\.[567]/i.test(model))) {
      body.thinking = { type: 'disabled' };
    }
    if (id === 'groq' && model.startsWith('openai/gpt-oss-')) body.reasoning_effort = 'low';
    const data = await query(url, jsonPost(body, { Authorization: 'Bearer ' + cfg[id + '-key'] }), timeoutMs);
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') throw new Error('译文过长，请分段翻译');
    return { translatedText: choice?.message?.content, detectedLang: from, model };
  }

  async function publicTranslate(id, text, from, to) {
    const q = encodeURIComponent(text);
    const src = formats.google[from] || from;
    const dest = formats.google[to] || to;
    if (id === 'google') {
      const d = await query('https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=' +
        src + '&tl=' + dest + '&q=' + q);
      return { translatedText: d[0]?.map(part => part?.[0] || '').join(''), detectedLang: d[2] };
    }
    if (id === 'mymemory') {
      if (new TextEncoder().encode(text).length > 500) throw new Error('最多 500 字节，请缩短原文');
      const lang = from === 'auto' ? await Catalog.detect(text) : from;
      if (lang === 'auto') throw new Error('请指定源语言');
      const d = await query('https://api.mymemory.translated.net/get?q=' + q +
        '&langpair=' + encodeURIComponent(lang + '|' + dest));
      if (Number(d.responseStatus) !== 200 || d.quotaFinished === true) throw new Error('请检查语言组合与今日额度');
      return { translatedText: d.responseData?.translatedText, detectedLang: lang };
    }
    const libre = id === 'libre';
    const instances = libre
      ? ['https://libretranslate.de/translate', 'https://translate.argosopensecurity.com/translate']
      : ['https://lingva.ml/api/v1', 'https://lingva.garudalinux.org/api/v1'];
    for (const base of instances) {
      try {
        const d = libre
          ? await query(base, jsonPost({ q: text, source: from, target: to, format: 'text' }), 6500)
          : await query(base + '/' + src + '/' + dest + '/' + q, {}, 6500);
        const translatedText = libre ? d.translatedText : d.translation;
        if (translatedText) return { translatedText, detectedLang: d.detectedLanguage?.language || d.info?.detectedSourceLang };
      } catch { /* Try the second public instance. */ }
    }
    throw new Error('公共实例暂不可用，请换用其他引擎');
  }

  async function dedicated(id, cfg, text, from, to) {
    const key = cfg[id + '-key'];
    const src = formats[id][from] || from;
    const dest = formats[id][to] || to;
    if (id === 'microsoft') {
      const params = new URLSearchParams({ 'api-version': '3.0', to: dest });
      if (from !== 'auto') params.set('from', src);
      const headers = { 'Ocp-Apim-Subscription-Key': key };
      const region = cfg['microsoft-region'];
      if (region && region !== 'global') headers['Ocp-Apim-Subscription-Region'] = region;
      const d = await query('https://api.cognitive.microsofttranslator.com/translate?' + params,
        jsonPost([{ Text: text }], headers));
      return { translatedText: d[0]?.translations?.[0]?.text, detectedLang: d[0]?.detectedLanguage?.language };
    }
    if (id === 'deepl') {
      const host = cfg['deepl-type'] === 'pro' ? 'api.deepl.com' : 'api-free.deepl.com';
      const body = { text: [text], target_lang: dest.toUpperCase() };
      if (from !== 'auto') body.source_lang = from === 'no' ? 'NB' : from.split('-')[0].toUpperCase();
      const d = await query('https://' + host + '/v2/translate', jsonPost(body, { Authorization: 'DeepL-Auth-Key ' + key }));
      return { translatedText: d.translations?.[0]?.text, detectedLang: d.translations?.[0]?.detected_source_language };
    }
    const appid = cfg[id + '-appid'];
    const salt = String(Date.now());
    const form = { q: text, from: src, to: dest, salt };
    const post = () => ({
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString()
    });
    if (id === 'baidu') {
      form.appid = appid;
      form.sign = md5(appid + text + salt + key);
      const d = await query('https://fanyi-api.baidu.com/api/trans/vip/translate', post());
      if (d.error_code) throw new Error('检查凭据、支持语言和账户额度（' + safeCode(d.error_code) + '）');
      const detected = Object.keys(formats.baidu).find(k => formats.baidu[k] === d.from) || d.from;
      return { translatedText: d.trans_result?.map(r => r.dst).join('\n'), detectedLang: detected };
    }
    const input = text.length <= 20 ? text : text.slice(0,10) + text.length + text.slice(-10);
    form.appKey = appid;
    form.curtime = String(Math.floor(Date.now() / 1000));
    form.signType = 'v3';
    const bytes = new TextEncoder().encode(appid + input + salt + form.curtime + key);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    form.sign = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
    const d = await query('https://openapi.youdao.com/api', post());
    if (String(d.errorCode) !== '0') throw new Error('检查应用 ID、密钥和语言（' + safeCode(d.errorCode) + '）');
    return { translatedText: d.translation?.join('\n'), detectedLang: d.l?.split('2')[0] };
  }

  const safeCode = code => /^\d{1,8}$/.test(String(code)) ? code : '请求失败';

  async function translate({ id, text, from, to, localReady }, cfg, testing = false) {
    if (!Catalog.ids.includes(id) || id === 'local' ||
        !Catalog.codes.includes(to) || !(from === 'auto' || Catalog.codes.includes(from))) {
      throw new Error('请选择支持的引擎和语言');
    }
    if (typeof text !== 'string' || !text.trim() || text.length > 10000) throw new Error('检查原文长度');
    const spec = Catalog.engines[id];
    if (spec.required.some(field => !cfg[field]?.trim())) throw new Error('请在设置中补充密钥或应用 ID');
    // Abort slow model fetches early only if the next enabled provider is an installed local pack.
    const timeoutMs = !testing && localReady === true && text.length <= 800
      ? (text.length <= 80 ? 3500 : 7000) : 30000;
    let result;
    if (id === 'silicon') result = await SiliconFlow.translate(cfg, text, from, to, Catalog.languages, { allowFallback: !testing, timeoutMs });
    else if (spec.group === 'ai') result = await chat(id, cfg, text, from, to, timeoutMs);
    else if (spec.group === 'public') result = await publicTranslate(id, text, from, to);
    else result = await dedicated(id, cfg, text, from, to);
    if (typeof result.translatedText !== 'string' || !result.translatedText.trim()) {
      throw new Error('未返回有效译文，请检查模型和语言兼容性');
    }
    return { ...result, translatedText: result.translatedText.trim(), engine: spec.name };
  }
  return { translate };
})();
