# 划词翻译 · Selection Translator

Chrome Manifest V3 扩展，支持网页划词、工具栏输入、全文双语对照和截图识别。可选 110 种目标语言和 17 个引擎。不同引擎支持的语言、地区与输入长度各有差异。

## 安装和升级

1. [下载源码](https://github.com/GoJerry/simple-translation-plugins/archive/refs/heads/main.zip)并解压，也可以克隆本仓库。选择一个能长期保留的位置。
2. 打开 `chrome://extensions/`，开启开发者模式，选择“加载已解压的扩展程序”，选中直接包含 `manifest.json` 的目录。
3. 在普通网页上选中一个单词，点击浮动图标。浏览器内部页面可以使用工具栏手动输入。
4. 已经加载过本仓库的用户可以在原目录更新代码，再点击该扩展的重新加载按钮并刷新已有网页。无需先卸载。

首次安装默认使用 Google 公共翻译接口。升级时沿用已有的引擎选择和兼容的配置。新版不会自动启用新增的模型服务。

## 怎样减少翻译费用

**只用本地**。在「设置 → 翻译偏好」选好语言，点击“准备语言包”。看到就绪后点击“仅用本地”并保存。文本翻译不需要 API Key。自动检测模式下，准备按钮旁会显示本次准备的语言对。其他语言对可手动选好后再准备。可用性请参阅 [Chrome Translator API](https://developer.chrome.com/docs/ai/translator-api)。截图识别使用独立的在线服务。

**添加在线引擎**。打开「设置 → 翻译引擎」，选择“免费模型”或搜索服务，展开后填写其官方凭据。先点击“测试翻译”，再启用、设为主引擎并保存。测试只发送示例词 `apple` 给该服务，付费模型可能产生费用。只想用指定服务时，关闭其他引擎。需要备用时，启用额外的引擎并打开“失败时自动切换”。

| 可选服务 | 建议配置 | 免费范围与限制 |
| --- | --- | --- |
| [智谱 GLM 密钥](https://bigmodel.cn/usercenter/proj-mgmt/apikeys) | `glm-4.7-flash` | [免费模型](https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash)，注意模型名称中的 Flash |
| [OpenRouter 密钥](https://openrouter.ai/settings/keys) | `openrouter/free` | [自动选择免费模型](https://openrouter.ai/collections/free-models)，实际处理请求的供应商可能变化，有请求次数限制 |
| [Groq 密钥](https://console.groq.com/keys) | `openai/gpt-oss-120b` | [Free Plan](https://console.groq.com/docs/rate-limits) 按模型和账号限流 |
| [Gemini 密钥](https://aistudio.google.com/apikey) | `gemini-3.1-flash-lite` | [免费档](https://ai.google.dev/gemini-api/docs/pricing)受[地区](https://ai.google.dev/gemini-api/docs/available-regions)和项目限制，免费档内容可能用于改进产品 |
| [微软翻译](https://azure.microsoft.com/zh-cn/pricing/details/translator/) | Azure Translator F0 密钥，区域资源还要填写区域 | 标准翻译每月 200 万字符免费，需选 F0 |
| [百度通用翻译](https://fanyi-api.baidu.com/access/0) | 标准版应用 ID 和密钥 | 标准版每月 5 万字符免费，超额可能收费 |
| [硅基流动密钥](https://cloud.siliconflow.cn/me/account/ak) | `tencent/Hunyuan-MT-7B` | [免费翻译模型](https://www.siliconflow.cn/pricing)，账户欠费可能限制服务 |

密钥用于识别账号。费用取决于模型、计费档位、使用量和账号状态。表中的信息按 2026 年 12 月查阅，开通前请确认服务商的最新规则。更换自选模型后请重新核对价格。

还可接入[通义千问 MT](https://help.aliyun.com/zh/model-studio/machine-translation/)（百炼北京区域）、[DeepSeek 官方 API](https://api-docs.deepseek.com/quick_start/pricing)、OpenAI、DeepL 和有道。按各自账户套餐或用量计费。Google 翻译、MyMemory、LibreTranslate 和 Lingva 的公共接口免填密钥，可能限流或临时不可用。

## 常用操作

- **划词**可选点击图标、立即翻译或手动触发。手动模式支持右键菜单和快捷键，默认 Windows 为 `Ctrl+Shift+F`，macOS 为 `Command+Shift+F`。如有冲突，可在 `chrome://extensions/shortcuts` 修改。启用悬停取词后按住 Alt 指向单词。
- **互换语言**会把当前译文作为新的原文并反向翻译。在“自动检测 → 简体中文”下，可以让中文自动译为指定语言，默认英语。短词或汉字的语言识别可能有误，可手动选择源语言。
- **工具栏**支持按中文名、英文名、本地名称或代码搜索语言。按 Enter 翻译，Shift+Enter 换行。切换主引擎会保存，临时更换语言仅影响当前窗口。
- **引擎回退**会显示实际提供译文的引擎，展开提示可查看出错原因。如果下一顺位是已就绪的本地语言包，短词查询的大模型等待上限会缩短至 3.5 秒。主引擎超时、网络故障、限流或额度不足并成功切到本地后，同一页 90 秒内可优先复用本地，设置不变。划词多结果模式会并行请求全部已启用的引擎，可能消耗多份额度。
- **全文翻译**直接在原网页里阅读。点击工具栏的“全文翻译”或划词浮窗的“全文”，默认将译文显示在原段落下方，保留文章的图片、链接、导航和原本的滚动区域。
  - **随阅读翻译**先处理当前屏幕及下方附近的段落。往下阅读时继续翻译，也能识别正文里新加载的段落。译文到达、切换视图或退出时会尽量保持当前段落的位置。
  - **右下角工具栏**可切换原文、双语、译文，暂停或继续翻译。点击绿色图标可收起，点开可恢复。打开“更多翻译操作”可选择“译完全文”、复制已完成的译文或重试失败段落。在线翻译整篇长文可能消耗较多额度。
  - **退出**可点击工具栏的关闭按钮或按 Esc。有划词浮窗时，第一次 Esc 只关闭浮窗。退出后会移除译文并停止发起新请求，已发出的请求无法撤回。
  - 仅处理可识别的网页正文。PDF、图片文字、部分虚拟列表、跨域框架及没有正文标签的页面可能不适用。
- **截图翻译**先预览当前标签页的可见区域，确认后把整张预览图发送到 OCR.space。可单独设置识别语言。请避开包含敏感信息的页面。
- **历史与备份**可在工具栏检索、复用或复制最近 100 条本机记录。在「数据与隐私」可关闭或清空历史，导入、导出翻译偏好。备份不含凭据、模型配置或历史。

## 常见问题

| 现象 | 建议 |
| --- | --- |
| HTTP 401 / 403 | 检查密钥是否属于当前平台、账号认证、模型权限和地区 |
| HTTP 402 | 查看账户余额和额度。更换同一账户的密钥通常无法解决欠费。可改用本地翻译 |
| HTTP 429 | 停止反复重试，检查速率和每日额度，关闭多结果或切换引擎 |
| 本地语言包不可用 | 在受支持的桌面 Chrome 中先选定源语言和目标语言，进入设置准备对应语言包 |
| 更新后旧网页没有反应 | 重新加载扩展后刷新网页。Chrome 内部页和扩展商店等受限页面请使用工具栏输入 |

## 隐私与维护

新填或修改的密钥只写入本机扩展存储，未额外加密。旧版已同步的配置仍可读取。请阅读[隐私说明](PRIVACY.md)了解数据流向和清理方法。

使用 Node.js 22 或更高版本运行 `node --test`，无需网络或真实凭据。执行 `python scripts/package.py` 在 `dist/` 生成扩展 ZIP。浏览器回归和发布步骤见[发布指南](STORE_PUBLISH.md)，代码结构见[项目功能总结](项目功能总结.md)。

欢迎通过 [Issues](https://github.com/GoJerry/simple-translation-plugins/issues) 和 Pull Request 反馈或贡献。请附上浏览器版本、引擎、语言方向和已脱敏的报错，避免上传密钥或私人原文。

[更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
