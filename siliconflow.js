// 划词、工具栏、设置页共用同一套请求和错误处理。请求只发往硅基流动。
const SiliconFlow = (() => {
  'use strict';

  const DEFAULT_MODEL = Catalog.engines.silicon.model;
  const LEGACY_MODEL = 'deepseek-ai/DeepSeek-V3';

  function apiError(response) {
    const { status, json } = response;
    const message = String(json?.message || json?.error?.message || response.text || '');
    // 不回显服务端原文，防止错误信息包含认证头或用户输入。
    let reason = '服务暂时不可用，请稍后重试';
    let canFallback = false;
    if (status === 401) {
      reason = 'API Key 无效或已过期，请检查设置';
    } else if (status === 429) {
      reason = '请求过于频繁，请稍后重试';
    } else if (status === 402 || /insufficient balance|balance is insufficient|余额不足/i.test(message)) {
      reason = '账户余额不足，免费模型也可能受限。请检查账单或启用本地翻译';
    } else if (Number(json?.code) === 20012 || /model (?:is )?(?:disabled|not found|does not exist)|模型已下线/i.test(message)) {
      reason = '模型不存在或已停用，请检查模型名称';
      canFallback = true;
    } else if (status === 403) {
      reason = '无权使用该模型，请检查实名认证和访问权限';
    } else if (status === 400) {
      reason = '请求参数有误，请检查模型名称和输入长度';
    }
    const error = new Error(`硅基流动（HTTP ${status}）${reason}`);
    error.canFallback = canFallback;
    return error;
  }

  async function request(key, model, text, source, target, timeoutMs) {
    // 混元翻译使用单条 user 消息，其他对话模型继续使用独立的系统提示。
    const messages = model === DEFAULT_MODEL
      ? [{ role: 'user', content: `把下面的文本翻译成${target}，不要额外解释。\n\n${text}` }]
      : [
          { role: 'system', content: `请将${source || '用户提供的文本'}翻译成${target}。只返回译文，保留原文段落和换行。` },
          { role: 'user', content: text }
        ];
    const response = await ProviderHTTP.send('https://api.siliconflow.cn/v1/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, temperature: 0.3, max_tokens: 4096 })
    }, timeoutMs);
    if (!response) throw new Error('扩展后台无响应，请刷新页面后重试');
    if (response.error) {
      throw new Error(response.error === '请求超时' ? '硅基流动请求超时' : '无法连接硅基流动，请检查网络');
    }
    if (!response.ok || response.json?.error) throw apiError(response);
    if (response.json?.choices?.[0]?.finish_reason === 'length') throw new Error('译文过长，请分段翻译');
    const content = response.json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('硅基流动未返回有效译文');
    return content.trim();
  }

  async function translate(config, text, from, to, languages, { allowFallback = true, timeoutMs = 30000 } = {}) {
    const key = (config['silicon-key'] || '').trim();
    if (!key) throw new Error('请在设置中填写硅基流动 API Key');
    const source = from === 'auto' ? '' : (languages[from] || from);
    const target = languages[to] || to;
    const preferred = (config['silicon-model'] || '').trim() || DEFAULT_MODEL;
    // v1.4.4 曾将已下线的 V2.5 迁至 V3。不要在网页加载时改写用户配置。
    let model = allowFallback && preferred === 'deepseek-ai/DeepSeek-V2.5' ? DEFAULT_MODEL : preferred;
    let translatedText;
    try {
      translatedText = await request(key, model, text, source, target, timeoutMs);
    } catch (error) {
      // 仅旧默认 V3 明确下线时回退一次。欠费可能限制整个账户，换模型重试无益。
      if (!allowFallback || model !== LEGACY_MODEL || !error.canFallback) throw error;
      model = DEFAULT_MODEL;
      translatedText = await request(key, model, text, source, target, timeoutMs);
    }
    return { translatedText, detectedLang: from, engine: '硅基流动', model, fallback: model !== preferred };
  }

  return { DEFAULT_MODEL, translate };
})();
