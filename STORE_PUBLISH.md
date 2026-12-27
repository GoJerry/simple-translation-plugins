# 测试和发布指南

## 准备发布

1. 在 `manifest.json` 更新版本号并补充 [CHANGELOG.md](CHANGELOG.md)。引擎、权限或存储策略变化时同步更新 [README.md](README.md) 和 [PRIVACY.md](PRIVACY.md)。
2. 使用 Node.js 22.13 以上版本在仓库根目录执行 `npm ci --omit=optional` 准备锁定版本的文档库，再运行 `node --test`。回归用例通过模拟服务检查接口参数、语言映射、配置兼容、错误处理和脚本加载顺序，不依赖外部账号。
3. 执行 `git diff --check`，检查提交文件和暂存区。禁止提交真实凭据、个人账号、用户配置文件、带私人选区的截图或调试日志。
4. 使用 Python 3 标准库运行 `python scripts/package.py`。打包脚本从清单、后台导入和扩展页面收集运行文件，附带说明、隐私政策、变更记录和许可证。输出位于 `dist/`，ZIP 根目录直接包含 `manifest.json`。

## 独立浏览器回归

可选的开发依赖仅用于浏览器测试。首次安装需要网络。

```sh
npm install --no-save --no-package-lock playwright-core@1.61.0
npx playwright-core install chromium
node scripts/smoke.cjs
```

脚本以独立的临时浏览器配置加载整个扩展。默认使用仓库根目录。设置 `TEST_EXTENSION` 可改为解压后的安装包目录，`TEST_CHROMIUM` 可指定配套的 Chromium 可执行文件，`TEST_SHOTS` 可指定测试截图目录。

测试使用虚构网页、模拟模型响应和模拟的本地语言包，覆盖 PDF 入口、文字层、翻页、OCR 取消、Office 文本导入、设置保存、界面切换、划词、连续互换、全文回退、截图取消、历史和备份。不会验证服务商真实余额、密钥权限或实际译文质量。

## 桌面 Chrome 检查

- 解压 ZIP 到独立目录，在 `chrome://extensions/` 开启开发者模式并加载解压目录。已有本地安装请在原目录更新并重新加载，然后刷新网页。
- 选中英文单词，点击图标，依次检查英文到中文、中文到英文、再次互换、固定、复制和关闭。检查工具栏输入、语言搜索，以及右键和快捷键。
- 准备支持的本地语言对，保存“仅用本地”，使用公开示例词验证。需真实联网验证时，仅使用已授权的服务、账号和请求额度。不要用私人文本或带个人信息的页面测试。
- 在长文章中段启用全文翻译，边翻译边滚动，检查切换双语、原文和译文以及退出后是否仍停在同一段。另检查独立滚动区、暂停和复制。截图需确认预览、取消和上传说明。检查深浅主题、禁用历史、偏好备份与升级后旧配置的读取。
- 在本机和网页 PDF 中测试“对照翻译”、双语滚动和重新定位，检查原标签页未被替换。检查直接访问不可用时的手动导入。
- 确认 ZIP 没有测试目录、配置、缓存、其他 ZIP 或本地调试信息。

## 发布代码及商店版本

1. 提交已验证的源码、测试和文档至 [GitHub 仓库](https://github.com/GoJerry/simple-translation-plugins)，检查 [Actions](https://github.com/GoJerry/simple-translation-plugins/actions)。必要时为该提交创建版本标签，附上同一版本的 ZIP 和日志。
2. 发布至 Chrome 应用商店前，在[开发者控制台](https://chrome.google.com/webstore/devconsole/)选择对应扩展。上传经过验证的 ZIP，核对正式扩展 ID、版本、图标、截图和支持链接。商店提交和推送 GitHub 相互独立。
3. 商店描述须准确说明划词、工具栏、全文和截图翻译、服务商收费差异、语言包要求与兼容性。在隐私表单逐项说明权限和内容处理方式，提供[公开隐私政策](https://github.com/GoJerry/simple-translation-plugins/blob/main/PRIVACY.md)。截图使用示例文本，隐藏所有密钥和账号信息。
4. 审核通过后核对实际分发版本。若有回归，先修复或还原相应代码，使用更高版本号重新打包并再次验证。
