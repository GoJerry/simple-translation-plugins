# 🌐 划词翻译 - Selection Translator

在网页上选中文字或从工具栏输入文本，即可翻译。支持 Chrome 本地翻译和多种在线引擎。在线服务可能限流或收费。

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-brightgreen.svg)](https://chrome.google.com/webstore)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## ✨ 功能特性

- 🎯 **划词翻译** - 选中网页任意文字即可翻译
- 🌍 **多语言支持** - 支持 20+ 种语言互译
- 💻 **本地翻译** - 使用 Chrome 内置语言包，无需 API Key
- 🌍 **免密钥在线引擎** - Google / MyMemory / LibreTranslate / Lingva
- 🤖 **自选服务** - 支持硅基流动、OpenAI、DeepL 等，需有效 Key 和相应额度
- 🖼️ **截图翻译** - 截图后免费 OCR（OCR.space，免注册即可用）识别并翻译
- 📄 **全文翻译** - 双语对照 / 仅译文 / 仅原文 三种视图
- 🔊 **语音朗读** - 支持翻译结果语音播放
- 🎨 **双主题** - 浅色/深色主题自由切换
- ⚡ **快捷键** - Ctrl+Shift+F 快速翻译（可在 `chrome://extensions/shortcuts` 自定义）
- 📋 **一键复制** - 逐引擎复制译文 / 自动复制
- 🔒 **数据处理** - 可以仅勾选本地引擎。在线引擎接收待译文本，设置和密钥可能随浏览器账号同步。详见[隐私说明](PRIVACY.md)。

## 🚀 安装方法

### 本地安装（开发者模式）

1. 下载本仓库代码并解压
2. 打开 Chrome 浏览器，访问 `chrome://extensions/`
3. 开启右上角的 "开发者模式"
4. 点击 "加载已解压的扩展程序"
5. 选择解压后的文件夹

更新时，在原目录更新代码，再到 `chrome://extensions/` 重新加载本扩展并刷新需要翻译的网页。保留原目录和扩展 ID 可继续使用已有设置。

## 📖 使用说明

### 基本使用

1. **划词翻译**：在普通网页选中文字。点击模式下再点绿色图标
2. **快捷键翻译**：选中文字后按 `Ctrl+Shift+F`（可在 `chrome://extensions/shortcuts` 修改）
3. **关闭弹窗**：按 `Esc` 键或点击关闭按钮

### 设置选项

点击浏览器工具栏的插件图标，进入设置页面：

- **目标语言**：选择翻译结果的语言
- **源语言**：选择原文语言（支持自动检测）
- **触发模式**：自动翻译或点击图标翻译
- **主题风格**：浅色或深色主题
- **自动发音**：开启后自动播放翻译结果

### 优先使用本地翻译

1. 桌面版 Chrome 打开扩展设置，选择源语言和目标语言。中英互译可设为“自动检测”和“中文”。
2. 勾选“Chrome 本地翻译”，点击“准备本地语言包”。首次下载需要网络。等到出现“语言包就绪”再保存设置。
3. 在划词浮窗或工具栏中选择“Chrome 本地翻译”作为主引擎。自动识别仅针对常见中文和英文，其他语言请指定源语言。[Chrome 支持的语言及限制](https://developer.chrome.com/docs/ai/translator-api)
4. 只想在设备上翻译文本时，只勾选本地引擎。若希望在本地失败时自动尝试在线引擎，保留所需的在线引擎并取消“同时显示多个引擎的翻译结果”。开启该选项会同时请求所有勾选的引擎。

### 排查硅基流动

在“翻译引擎”中勾选硅基流动，填入 Key 和模型，点击“测试翻译”。测试只用指定模型翻译 `apple`，不会自动切换，也不会保存输入。模型留空使用 `tencent/Hunyuan-MT-7B`，费用以[硅基流动价格表](https://www.siliconflow.cn/pricing)为准。

| 提示 | 处理方式 |
| --- | --- |
| HTTP 401 | 核对中国站 API Key 是否完整、有效，保存后重测 |
| HTTP 402 | 检查该 Key 所属账户的余额。欠费也可能影响免费模型。可先使用本地翻译 |
| HTTP 403 或模型停用 | 核对认证状态、访问权限和模型 ID |
| HTTP 429 | 该引擎触发限流，稍后再试或切换主引擎 |

可查阅[硅基流动错误码](https://docs.siliconflow.cn/docs/userguide/faqs/error-code)和[平台使用协议第 6.2 条](https://docs.siliconflow.cn/docs/legals/terms-of-service)。反馈问题时请提供扩展版本、引擎、模型、状态码和不含隐私的示例词，切勿附上密钥或设置导出文件。

## 🛠️ 技术实现

- **翻译接口**：本地使用 Chrome Translator API。在线翻译由扩展后台转发至对应服务。
- **截图OCR**：OCR.space 接口（免注册即可用，也可在设置页填入自己的免费 Key 提高配额）
- **网络层**：后台 Service Worker 校验代理请求的域名、协议、请求方式和超时上限。
- **语音合成**：Web Speech API
- **框架**：原生 JavaScript，无需依赖（MD5/SHA256 等亦为手写实现）

## 📁 文件结构

```
selection-translator/
├── manifest.json      # 插件配置文件
├── content.js         # 内容脚本（核心功能）
├── styles.css         # 样式文件
├── local-translate.js # Chrome 内置翻译和语言包准备
├── siliconflow.js     # 硅基流动请求、模型选择和错误提示
├── background.js      # 后台服务脚本
├── popup.html         # 弹出窗口
├── popup.js           # 弹出窗口脚本
├── options.html       # 设置页面
├── options.js         # 设置页面脚本
├── icons/             # 图标文件夹
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── tests/             # 无需真实 Key 的回归测试
└── README.md          # 说明文档
```

## 🔧 测试与维护

使用 Node.js 22 或更高版本，在仓库根目录运行 `node --test`。无需安装依赖、联网或提供真实密钥。发布前还需在 Chrome 重新加载扩展，验证划词、语言互换、工具栏和引擎回退。参见[更新记录](CHANGELOG.md)。

## 开发计划

- [ ] 添加生词本功能
- [x] 支持整页翻译
- [ ] 添加更多翻译引擎
- [ ] 支持 PDF 文件翻译
- [x] 添加划词历史记录

## 🤝 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建你的特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交你的修改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 打开一个 Pull Request

## 📄 许可证

本项目采用 [MIT](LICENSE) 许可证开源。

## 🙏 致谢

- 翻译服务由 Google Translate 和 MyMemory 提供
- 图标设计灵感来自 Material Design

## 📮 联系我们

如有问题或建议，欢迎通过以下方式联系：

- 提交 [GitHub Issue](../../issues)
- 发送邮件至：jerryningmm@gmail.com

---

**如果这个项目对你有帮助，请给个 ⭐ Star 支持一下！**
