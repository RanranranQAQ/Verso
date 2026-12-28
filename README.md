# Verso 双语阅读

Chrome Manifest V3 扩展，按阅读位置将网页逐段译成简体中文，默认双语对照。手动翻译和网站自动翻译共用「模型连接」中的配置、全局翻译要求和术语表。

## 安装与首次使用

收到 Mac 试用包时，参阅[免终端配置指引](快速开始.txt)。使用 API 只需 Chrome 扩展。以下步骤适用于从源代码安装。

1. 在项目目录运行 `npm ci` 和 `npm run build`。打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择本项目的 **dist** 目录，安装后保留该目录。[Chrome 官方安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
2. 在工具栏固定「Verso」。打开设置中的「模型连接」，在顶部下拉框选择 **ChatGPT 订阅** 或 **API**，按下文完成配置。
3. 打开英文网页，点击「翻译此页」。macOS 默认快捷键为 **Control + Shift + T**，Windows / Linux 为 **Alt + Shift + T**。再次触发恢复原文。如果快捷键有冲突，在 `chrome://extensions/shortcuts` 中设置。
4. 在工具栏的「此网站」选择手动、自动或禁止翻译。自动翻译会请求该网站的权限，且在后续访问时产生模型用量。规则匹配同协议、同主机名的所有路径和端口。可从设置移除规则。

### 悬浮对照

在「阅读偏好」中打开「悬浮对照」，在上方示例中试读后点击「保存偏好」。此功能默认关闭，仅在双语模式生效。鼠标移到原文或译文时，两边的对应句子会同时高亮。移开、滚动或开始选择文字时高亮消失。

分句和匹配都在浏览器内完成，开关可即时应用到正在阅读的页面，无须重新翻译。遇到拆句、合句或可能存在歧义的内容时，Verso 会尝试把相邻句子一起高亮。大幅度改写、调序时可能无法准确对应。

### ChatGPT 订阅（默认）

在 macOS 或 Linux 的项目目录运行 `npm run setup:astra` 安装连接助手。点击 **Continue with ChatGPT**，在 OpenAI 页面选择账号并允许 Verso 使用 ChatGPT 套餐。成功后，Verso 读取[该账号的可见模型列表](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)，按服务端返回的顺序显示。可以刷新列表，切换账号时会重新获取。每批翻译复用已获取的目录。

默认使用 **GPT-6.3-Astra** 和 **Medium**。没有 Astra 时请手动选用列表中的模型。模型和推理强度分别设置，选择后自动保存。优先使用模型目录中的强度选项。Astra 6.3 缺少强度信息时按[官方模型说明](https://developers.openai.com/api/docs/models/gpt-6.3-astra)提供选项，其他缺少强度信息的模型使用服务端默认值。

助手由 [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 按需启动。安装命令只为当前用户注册 `local.chengyi.astra`，仅允许指定扩展 ID 连接。移动扩展、更新本机助手或变更 Node.js 路径后重新运行安装命令。默认按 `dist` 的实际路径计算 ID，其他目录可用 `npm run setup:astra -- <扩展ID>`。

### 保持登录

日常更新请在原位置覆盖扩展文件，在同一 Chrome 配置中重新加载 Verso。更新连接助手时也选择原扩展目录。助手会保留账号注册和登录凭据。将新版解压到不同路径后作为新扩展加载，可能改变扩展 ID。不同 ID 的授权相互隔离。

按 [OpenAI 的会话有效期说明](https://developers.openai.com/siwc/token-sharing-open-source/token-reference)，访问凭据有效 1 小时，每次成功续期会换发有效期为 30 天的续期凭据，连续续期没有固定次数限制。Verso 在访问凭据即将过期或过期后，下次需要向 OpenAI 请求模型列表或翻译时续期，没有后台保活任务。只读缓存不会续期。距上次授权或成功续期超过 30 天、主动退出或撤销授权后，需要重新登录。

### API

填写兼容 OpenAI 的基础地址（例如 `https://api.openai.com/v1` 或 `https://api.deepseek.com`）和 API Key。点击「获取模型」并允许访问该服务，选择支持文本聊天和 JSON 输出的模型，再点「保存并使用」。列表来自该密钥的 `GET /models`，翻译使用 `POST /chat/completions`。列出模型不会自动试译，服务商可能列出不支持聊天的模型。支持 HTTPS 和本机 HTTP（localhost、127.0.0.1）。变更地址后需重新输入密钥。

切换连接、模型或推理强度后，请重新开启网页翻译。订阅与 API 分别保留选项。译文缓存按账号、地址、密钥实例、模型和推理强度区分，失败时不会切换到其他服务。

**升级至 0.5** 时，在原目录重新安装依赖、构建并重载扩展。订阅用户还需更新连接助手。原 CLI 用户请登录 ChatGPT，旧版已登录的订阅账号可继续使用。原 Flash 用户进入通用 API 模式，已记住的密钥仅适用于原地址，重新获取模型并保存后恢复翻译。术语、网站规则和阅读偏好继续保留。

自动网站仍可用快捷键临时恢复原文。重新载入页面会重新执行自动规则。禁止翻译的网站也会拦截快捷键。切换双语或仅译文复用已有结果。工具栏切换显示方式会更新当前页和新开启翻译时的默认值，其他正在翻译的标签页保留原选择。

## 翻译质量与术语

点击弹窗右上角的设置按钮，再选择「风格与术语」，在「全局翻译要求」中直接编辑每批翻译都要遵循的约束。默认要求兼顾自然中文、技术术语一致性和学术论证的严谨性。点击「恢复默认要求」只重置文本框，点击「保存全局设置」后生效。模型输出格式、段落对应关系和标记校验由扩展统一处理。

默认要求按语境处理多义词。强化学习里的 `actor`、`critic`、`advantage`、`rollout` 保留英文，影评和产品公告里的普通含义用中文。同段中的不同用法可以分别处理。仅在使用原封不动的默认要求时，插件还会结合标题、章节或正文中的强化学习线索，在本地保护明确的搭配，例如 `negative advantage` 和 `normalized advantages` 中的术语。其他情况由模型判断。内置要求中的术语示例按批次选取，编辑过的全局要求会完整发送。

术语表在所有网站生效，优先于自然语言要求。默认保留 `prompt`、`worker`、`run`、`microbatch`、`detach`、`trainer`、`learner`、`LLM`、`token`、`tokenizer`、`reward hacking`、`logit`、`logprob` 和 `KV cache`，并将 `Group Relative Policy Optimization` 固定译为「组相对策略优化」。需要按语境判断的词适合写进全局要求。比如将 `advantage` 加到术语表并留空译法，连「坐火车的好处」中的原词也会保留。

| 原词 | 指定译法 | 效果 |
| --- | --- | --- |
| advantage | 留空 | 按原文大小写保留 |
| policy gradient | 策略梯度 | 固定译为「策略梯度」 |
| ablation study | 消融实验 | 固定译为「消融实验」 |

英文完整词匹配忽略大小写，更长的短语优先。默认英文技术词在译法留空时支持常见变体，例如 `tokens`、`reward-hacking`、`log-probs` 和 `KV-cache`。指定单独的词形或更长短语时优先采用你的译法。跨 HTML 标记的短语可能无法命中。保存全局要求、术语或密钥会停止正在运行的翻译，重新开启后使用新配置。

从 0.1.1 升级时，仅当旧版全局要求及四个默认术语完全未修改时，才按新默认值读取。自定义规则、阅读偏好、网站权限和已保存的密钥保持不变。旧版译文不会命中新版本的缓存键。已打开的网页需刷新后再翻译。

从 0.1.0 升级时，在原目录重载扩展并刷新网页。扩展会自动合并旧版自定义要求，删除重复的整段内容，并合并所有术语。重复原词优先采用原先选中的风格对应译法，其次是原来的全局规则，最后是其他规则中最早的一条。旧设置会备份到扩展本地存储的 `legacySettingsV010`。如果以前为不同场景写过相互冲突的要求，升级后可以在同一个文本框内整理。

正文按段落打包，携带页面标题和可提取的章节标题。同批段落提供上下文。术语、代码和公式在发送前用标记保护，术语含义作为参考传给模型。扩展按段落 ID 校验返回的 JSON，并检查标记数量、配对、父节点与空标签。包住单个代码片段或固定术语的格式在本地还原。模型结果以文本和本地创建的节点渲染。默认每批请求一次，不额外审校。

如果模型把单个保留术语的占位符展开成英文，且能在原格式层级唯一定位，Verso 会在本地还原标记。若链接内的术语标记在正文中又出现一次，只有在原文正文中也能找到对应动词等条件都满足时，才会把额外的标记还原为普通英文。所有修复均需重新通过结构校验。遇到错位链接、缺失代码、编号异常或有歧义的术语时，Verso 不猜测对应关系。

两种连接方式都只将未通过校验的段落合并补译一次。补译会消耗所选模型的额度。即使补译失败，已经成功的段落也会保留，开启缓存时可复用。仍未完成的段落保留原文，可从工具栏重试。结构校验不能保证语义正确，阅读重要论证时请保留双语对照。

发生修复或补译时，在弹窗中展开「本页性能与用量」可查看段数。调试时在扩展的 Service Worker 控制台查找 `[Verso]`，可看到引擎、段落 ID、尝试次数、校验原因和处理方式。诊断不记录页面地址、标题、正文、译文或密钥。

查看 [0.1.2 真实翻译对照及局限](benchmarks/translation/RESULTS-v0.1.2.md) 和[离线复核方法](benchmarks/translation/README.md)。

## 数据与权限

- 手动翻译依靠 [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)，自动翻译使用[单独授权的站点](https://developer.chrome.com/docs/extensions/reference/api/permissions)。未启用的网站不常驻网页脚本。
- ChatGPT 订阅通过 Chrome 的 `nativeMessaging` 权限与本机连接助手通信。两种连接方式独立，失败时不会自动切换。
- 使用 [ChatGPT 登录](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)时，助手通过 PKCE 完成授权，只在登录期间临时监听 `127.0.0.1` 的随机端口，最多等待 10 分钟。翻译由助手直接请求 `https://api.openai.com/v1/responses`，使用流式响应和 `store: false`。可以在 [ChatGPT 设置](https://chatgpt.com/settings/usage) 查看用量。
- 访问和刷新凭据保存在助手的 `chatgpt.json` 中，文件权限为 `0600`，未额外加密。macOS 路径为 `~/Library/Application Support/Chengyi/<扩展 ID>/`，Linux 路径为 `~/.local/share/Chengyi/<扩展 ID>/`。扩展只保存选中的本地账号标识。退出登录会尝试撤销授权并清除该账号的本机凭据。卸载扩展或移动扩展目录前，请先在设置里逐个退出已登录的账号。
- 使用 API 时，扩展按需申请[指定服务的访问权限](https://developer.chrome.com/docs/extensions/reference/api/permissions)。密钥与保存时的基础地址、端口和路径绑定。获取模型和翻译均不携带浏览器 Cookie，不跟随重定向。网页脚本不接收密钥。
- API 密钥默认仅保存到浏览器会话，重启 Chrome 或重载扩展后需要重新填写。可勾选「在这台电脑上记住密钥」。本机持久存储未加密，不同步到账号。请勿将密钥写入源码、截图或聊天。
- 发送内容包括附近的正文、标题、匹配术语以及全局翻译要求。扩展会跳过常见编辑器、表单和代码块，无法自动判断所有敏感内容。内网、邮箱、私有仓库等页面请谨慎开启，尤其注意站点规则也覆盖同域下的私有页面。
- 本地 IndexedDB 最多保存 5,000 条译文和对应的摘要键。键随模型、提示词版本、标题、段落、全局翻译要求和术语表变化。可在「阅读偏好」中关闭缓存或清除已有译文。恢复原文会停止后续处理，已经发送的请求仍可能计费。

## 当前边界

第一版支持普通 HTTP(S) 网页的主文档，重点适配 GitHub README、arXiv 摘要及 HTML 论文。GitHub 仓库首页可能需要滚到 README 才出现译文。按可见区域逐步翻译，页面搜索只能命中已生成的译文。

不处理 PDF、浏览器内部页面、跨框架内容、封闭 Shadow DOM、图片和视频。超长单段超过 8,000 个 UTF-16 代码单元会跳过。复杂的富文本、虚拟滚动列表和自定义页面样式可能导致漏译或排版变化。「仅译文」通过视觉隐藏原文实现，网页复制、搜索和辅助技术仍可能读取原文。

## 开发与验证

使用 Node.js 22.18+ 和 npm，推荐 Node.js 24。ChatGPT 连接助手也需要 Node.js。

```sh
npm ci
npm run build
npx playwright install chromium --no-shell
npm run check
npm run benchmark
```

- `npm run build` 运行类型检查并生成 dist。开发时重新构建，随后在扩展管理页重载扩展并刷新目标网页。
- `npm run package:mac` 在 Mac 上构建试用包，需要 Xcode 命令行工具和 Python 3。安装助手支持 macOS 13 及以上的 Apple 芯片和 Intel Mac。试用包使用本地临时签名，尚未经过 Apple 公证，分发时系统可能阻止安装。
- `npm run check` 运行单元测试、Chrome 浏览器端到端测试和文章结构检查。测试在临时扩展副本中预授予回环地址权限，模拟 ChatGPT 登录、模型权限和流式响应，通过本地 HTTP 服务验证 API 模型发现和翻译，无需真实密钥或模型额度。系统授权弹窗和实际模型质量需单独验证。
- `npm run benchmark` 运行 5,000 段长页基准，输出到 `test-results/benchmark.json`。对比方法见[性能基线](PERFORMANCE.md)。
- 可执行 `node benchmarks/translation/astra-browser.mjs --live` 在临时浏览器中登录 ChatGPT，使用 Astra Medium 翻译 10 段文章，再验证热缓存。该测试需要本地快照 `test-results/samples/alignment.html`。追加 `--terms` 可单独运行 4 段术语测试，无需文章快照。两种测试均会消耗 ChatGPT 套餐额度，结果和截图保存在 `test-results` 中。
- 如需复查真实页面结构，可将公开页面的 HTML 存入 `test-results/samples`，再运行 `node tests/samples.mjs`。样本脚本会禁用页面脚本和外部资源，检查正文范围与排除区域。网页结构会随时间变化。

```sh
mkdir -p test-results/samples
curl --fail --location --compressed https://github.com/huggingface/trl -o test-results/samples/github.html
curl --fail --location --compressed https://arxiv.org/abs/2402.03300 -o test-results/samples/abstract.html
curl --fail --location --compressed https://arxiv.org/html/2402.03300v3 -o test-results/samples/paper.html
node tests/samples.mjs
```
