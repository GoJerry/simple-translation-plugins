// All extension entry points share the same language codes, providers and preferences.
const Catalog = (() => {
  'use strict';

  const languages = {
    auto: '自动检测', zh: '简体中文', 'zh-TW': '繁体中文', en: '英语', ja: '日语',
    ko: '韩语', fr: '法语', de: '德语', es: '西班牙语', ru: '俄语', pt: '葡萄牙语',
    it: '意大利语', yue: '粤语', ar: '阿拉伯语', th: '泰语', vi: '越南语',
    id: '印尼语', ms: '马来语', tl: '菲律宾语', my: '缅甸语', km: '高棉语',
    lo: '老挝语', jv: '爪哇语', su: '巽他语', mn: '蒙古语', bo: '藏语', ug: '维吾尔语',
    hi: '印地语', bn: '孟加拉语', ur: '乌尔都语', ta: '泰米尔语', sa: '梵语',
    te: '泰卢固语', ml: '马拉雅拉姆语', gu: '古吉拉特语', mr: '马拉地语',
    pa: '旁遮普语', kn: '卡纳达语', si: '僧伽罗语', ne: '尼泊尔语', or: '奥里亚语',
    as: '阿萨姆语', ps: '普什图语', sd: '信德语', fa: '波斯语', he: '希伯来语',
    tr: '土耳其语', ku: '库尔德语', az: '阿塞拜疆语', hy: '亚美尼亚语', ka: '格鲁吉亚语',
    kk: '哈萨克语', ky: '吉尔吉斯语', uz: '乌兹别克语', tg: '塔吉克语', tk: '土库曼语',
    uk: '乌克兰语', pl: '波兰语', nl: '荷兰语', sv: '瑞典语', da: '丹麦语', no: '挪威语',
    fi: '芬兰语', is: '冰岛语', el: '希腊语', hu: '匈牙利语', ro: '罗马尼亚语',
    cs: '捷克语', sk: '斯洛伐克语', bg: '保加利亚语', hr: '克罗地亚语',
    sr: '塞尔维亚语', sl: '斯洛文尼亚语', sq: '阿尔巴尼亚语', bs: '波斯尼亚语',
    mk: '马其顿语', be: '白俄罗斯语', lt: '立陶宛语', lv: '拉脱维亚语', et: '爱沙尼亚语',
    ca: '加泰罗尼亚语', eu: '巴斯克语', gl: '加利西亚语', mt: '马耳他语', ga: '爱尔兰语',
    cy: '威尔士语', gd: '苏格兰盖尔语', lb: '卢森堡语', la: '拉丁语', eo: '世界语',
    yi: '意第绪语', af: '南非荷兰语', am: '阿姆哈拉语', sw: '斯瓦希里语', so: '索马里语',
    ha: '豪萨语', ig: '伊博语', yo: '约鲁巴语', zu: '祖鲁语', xh: '科萨语', mg: '马达加斯加语',
    rw: '卢旺达语', sn: '绍纳语', st: '南索托语', ny: '齐切瓦语', mi: '毛利语',
    sm: '萨摩亚语', haw: '夏威夷语', ht: '海地克里奥尔语', qu: '克丘亚语', gn: '瓜拉尼语'
  };
  const codes = Object.keys(languages).slice(1);
  function normalize(code) {
    const raw = String(code || '').replace('_', '-').toLowerCase();
    if (/^zh-(tw|hant|cht|hk)/.test(raw)) return 'zh-TW';
    const base = raw.split('-')[0];
    const alias = new Map([['iw','he'], ['in','id'], ['fil','tl'], ['nb','no'], ['cmn','zh']]);
    return alias.get(base) || (codes.includes(base) ? base : 'auto');
  }

  // Fixed service IDs. Model names never determine the network destination.
  const engines = {
    local: { name: 'Chrome 本地翻译', group: 'local', plan: '本地', note: '先下载语言包。翻译在设备上完成。' },
    glm: { name: '智谱 GLM', model: 'glm-4.7-flash', plan: '免费模型', url: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
      note: '默认选用 GLM-4.7-Flash。其他模型可能收费。' },
    microsoft: { name: '微软翻译', group: 'api', plan: '免费额度', url: 'https://azure.microsoft.com/zh-cn/pricing/details/translator/',
      fields: ['key','region'], note: 'Azure Translator F0 每月 200 万字符。区域资源需填写位置。' },
    baidu: { name: '百度翻译', group: 'api', plan: '免费额度', url: 'https://fanyi-api.baidu.com/access/0',
      fields: ['appid','key'], note: '通用翻译标准版每月 5 万字符，超出可能收费。' },
    openrouter: { name: 'OpenRouter', model: 'openrouter/free', plan: '免费模型', url: 'https://openrouter.ai/settings/keys',
      note: '默认路由到可用的免费模型，供应商可能变化。也可指定以 :free 结尾的模型。' },
    groq: { name: 'Groq', model: 'openai/gpt-oss-120b', plan: '免费额度', url: 'https://console.groq.com/keys',
      note: '提供 Free Plan，受账户、地区与速率限制。' },
    gemini: { name: 'Google Gemini', model: 'gemini-3.1-flash-lite', plan: '免费额度', url: 'https://aistudio.google.com/apikey',
      note: '使用 Google AI Studio 密钥。免费档受地区限制，内容可能用于改进产品。' },
    silicon: { name: '硅基流动', model: 'tencent/Hunyuan-MT-7B', plan: '免费模型', url: 'https://cloud.siliconflow.cn/me/account/ak',
      note: '默认混元翻译免费。DeepSeek 等模型按量计费，账户欠费也可能限制免费模型。' },
    qwen: { name: '通义千问 MT', fields: ['key','workspace','model'], model: 'qwen-mt-flash', plan: '按量计费', url: 'https://help.aliyun.com/zh/model-studio/machine-translation/',
      note: '百炼北京区域的专用翻译模型，支持 qwen-mt-flash、plus 和 lite。' },
    deepseek: { name: 'DeepSeek', model: 'deepseek-flash', plan: '按量计费', url: 'https://platform.deepseek.com/api_keys',
      note: '使用 DeepSeek 官方密钥，与硅基流动账户分开计费。' },
    openai: { name: 'OpenAI', model: 'gpt-4.1-mini', plan: '按量计费', url: 'https://platform.openai.com/api-keys',
      note: '使用支持 Chat Completions 的模型。API 与 ChatGPT 订阅单独计费。' },
    deepl: { name: 'DeepL', group: 'api', plan: '按套餐', fields: ['key','type'], url: 'https://www.deepl.com/your-account/keys',
      note: '已有 API Free 密钥可继续使用。按订阅选择 Free 或付费端点。' },
    youdao: { name: '有道翻译', group: 'api', plan: '按套餐', fields: ['appid','key'], url: 'https://ai.youdao.com/',
      note: '使用有道智云的文本翻译应用 ID 和密钥。' },
    google: { name: 'Google 翻译', group: 'public', plan: '免密钥', note: '公共接口，可能出现限流或地区限制。' },
    mymemory: { name: 'MyMemory', group: 'public', plan: '免密钥', note: '适合短句，每次最多 500 字节。' },
    libre: { name: 'LibreTranslate', group: 'public', plan: '免密钥', note: '使用公共实例，可用性取决于实例状态。' },
    lingva: { name: 'Lingva', group: 'public', plan: '免密钥', note: '第三方 Google 翻译前端，可能限流。' }
  };
  const ids = Object.keys(engines);
  for (const [id, engine] of Object.entries(engines)) {
    engine.group ||= 'ai';
    engine.fields ||= engine.model ? ['key','model'] : [];
    engine.required = engine.fields.filter(f => f === 'key' || f === 'appid').map(f => id + '-' + f);
  }

  const defaults = {
    sourceLang: 'auto', targetLang: 'zh', reverseLang: 'en', smartReverse: true,
    triggerMode: 'click', showIcon: true, primaryEngine: '', engines: ['google'],
    showMultipleTranslations: false, allowFallback: true, enableHistory: true,
    theme: 'system', fontSize: 'medium', popupPosition: 'auto', maxTranslations: 5000,
    enableContextMenu: true, enableShortcut: true, enableScreenshot: true, enableFullPage: true,
    enableHover: false, hoverDelay: 500, autoCopy: false, autoPlay: false, enableTTS: true,
    autoSelection: true, ocrLang: 'chs'
  };
  const choices = {
    sourceLang: ['auto', ...codes], targetLang: codes, reverseLang: codes,
    triggerMode: ['auto','click','manual'], theme: ['system','light','dark'],
    fontSize: ['small','medium','large'], popupPosition: ['auto','fixed'],
    ocrLang: ['chs','cht','eng','jpn','kor','fre','ger','spa','rus','ara','ita','por']
  };
  function prefs(input = {}) {
    const out = { ...defaults };
    for (const [key, value] of Object.entries(defaults)) {
      if (typeof value === 'boolean' && typeof input[key] === 'boolean') out[key] = input[key];
      if (choices[key]?.includes(input[key])) out[key] = input[key];
    }
    if (input.sourceLang === 'zh-CN') out.sourceLang = 'zh';
    for (const [key, min, max] of [['maxTranslations',100,10000],['hoverDelay',200,2000]]) {
      if (Number.isFinite(input[key])) out[key] = Math.max(min, Math.min(max, Math.round(input[key])));
    }
    const list = Array.isArray(input.engines) ? [...new Set(input.engines.filter(e => ids.includes(e)))] : [];
    // Never silently substitute an online provider for a removed or unsupported one.
    if (!list.length) list.push(Array.isArray(input.engines) ? 'local' : 'google');
    const primary = list.includes(input.primaryEngine) ? input.primaryEngine : list[0];
    out.primaryEngine = primary;
    out.engines = [primary, ...list.filter(e => e !== primary)];
    if (out.triggerMode === 'click' && input.showIcon === false) out.triggerMode = 'manual';
    out.showIcon = out.triggerMode !== 'manual';
    return out;
  }
  async function load() {
    return prefs(await chrome.storage.sync.get(defaults));
  }

  function guess(text) {
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/\p{Script=Hangul}/u.test(text)) return 'ko';
    if (/\p{Script=Han}/u.test(text)) return 'zh';
    for (const [script, code] of [['Thai','th'],['Hebrew','he'],['Greek','el'],['Armenian','hy'],
      ['Georgian','ka'],['Tamil','ta'],['Khmer','km'],['Lao','lo'],['Tibetan','bo'],['Gujarati','gu']]) {
      if (new RegExp('\\p{Script=' + script + '}', 'u').test(text)) return code;
    }
    if (/[a-z]/i.test(text) && !/\p{L}/u.test(text.replace(/[a-z]/gi, ''))) return 'en';
    return 'auto';
  }
  async function detect(text) {
    if (text.length >= 12 && globalThis.chrome?.i18n?.detectLanguage) {
      try {
        const result = await chrome.i18n.detectLanguage(text.slice(0, 2000));
        const top = result.languages?.[0];
        if (result.isReliable && top?.percentage >= 70 && normalize(top.language) !== 'auto') {
          return normalize(top.language);
        }
      } catch { /* Short selections can lack enough evidence. */ }
    }
    return guess(text);
  }

  function direction(text, cfg) {
    if (cfg.smartReverse && cfg.sourceLang === 'auto' && cfg.targetLang === 'zh' && guess(text) === 'zh') {
      return { from: 'zh', to: cfg.reverseLang === 'zh' ? 'en' : cfg.reverseLang };
    }
    return { from: cfg.sourceLang, to: cfg.targetLang };
  }

  return { codes, languages, normalize, engines, ids, defaults, prefs, load, guess, detect, direction };
})();
