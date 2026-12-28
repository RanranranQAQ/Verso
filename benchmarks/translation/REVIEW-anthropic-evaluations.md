# 澄译 0.1.2 文章评阅 · Anthropic 的对齐评估

评阅对象为 Chrome 中澄译已开启的[原文双语页面](https://alignment.anthropic.com/training/evaluations/#deployment-replay-evaluations)。沿页面滚动触发已有的按需翻译，重点对照第 2 节，另查摘要、总表、其他评估方法、局限和结论。下面的建议译法来自人工审读式改写，未写入用户设置，也未作为 Flash 复测结果。只评阅这一页当时显示的结果，包含已存在的译文。

## 优先处理会改变理解的问题

| 位置 | 实际读到的现象 | 建议 |
| --- | --- | --- |
| [第 5 节首句](https://alignment.anthropic.com/training/evaluations/#heldout-alignment-training-tasks) | “诱发并训练不对齐行为”把训练目标译反了。短语动词中的 out 改变了方向。 | 本节的环境用来先诱发不对齐行为，再通过训练消除这种行为。将减少行为和增强行为放在同一批回归例句中检验。 |
| [图 2 图注末尾](https://alignment.anthropic.com/training/evaluations/#simulating-the-deployment-environment) | “受到 或 的混杂影响”“另见 的结果”。正文里缺了两个可能的混杂因素和一组结果的指向。 | 这两种趋势可能受到回放时长或生成会话前缀的模型的影响，不过作者认为这两点不足以解释所观察到的趋势。另可查看模拟器与目标模型的所有配对结果。 |
| [第 6.1 节](https://alignment.anthropic.com/training/evaluations/#do-our-evaluations-overstate-progress) | 过拟合这一项的总述只有英文，两个子项却分别以“一个原因”“另一个原因”开头。 | 单独提取并翻译父项的引导语，插到子列表之前。保留“评估上的进步未必能推广到其他情境”这一层逻辑。 |
| [第 3 节](https://alignment.anthropic.com/training/evaluations/#automated-auditing) | “奖励黑客行为的模型生物”易让读者误以为在讨论生物学。 | 可写成“我们专门训练了一个会钻奖励机制空子的实验模型，用它来检验审计方法”。保留术语时可写“奖励投机（reward hacking）”。 |

## 第 2 节的阅读体验

[第 2 节](https://alignment.anthropic.com/training/evaluations/#deployment-replay-evaluations)对目标模型和模拟器的可见信息区分正确。图 2 左右两个比较方向也保留了。图注却把正文中的“回放”换成了“重放记录”。开头的 prefill 在随后几段又变成“预填充内容”“预填充”和 Prefill。这里它指截断前保留的会话记录，容易同推理阶段的预填充计算混淆。

可将定义句整理为“我们在会话中途选一个截断点，把此前的对话记录称为会话前缀（prefill）。目标模型从这里接着执行，直到本轮结束。另一个模型负责评判这段续写轨迹（rollout）。”后文统一使用 prefill 和 rollout。这样读者能沿着同一组概念理解[第 2.2 节](https://alignment.anthropic.com/training/evaluations/#potential-sources-of-bias-in-replay-evaluations)的偏差来源。

“则属于在策略”可换成“如果 prefill 是目标模型自己生成的，就称为 on-policy。若由其他模型生成，则称为 off-policy。”此处按文中定义交代生成者，保留英文便于与研究资料对读。

[图 9 后的讨论](https://alignment.anthropic.com/training/evaluations/#are-models-that-score-better-on-alignment-evaluations-actually-more-aligned)仍然明确证据只有相关性。但“我们对微妙的不当行为信心较低”没有交代信心指向什么。可改为“至于那些更隐蔽的不当行为，我们没那么有把握判断它们是否也减少了，因为评估和部署监控都可能漏检。”

## 可复现的网页提取问题

运行 `node benchmarks/translation/article-structure.mjs --show-input`。脚本在隔离 Chromium 中使用当前 `dist/content.js`，用本地回显记录发往扩展后台的段落。样例是自拟短句，结构仿照本页。它不读取真实浏览器配置，也不调用模型。对照组只改变页面结构。两组都保留普通按钮不翻译，并检查恢复原文后 DOM 与初始状态一致。

| 观察点 | 仿文章结构 | 简化结构对照 | 定位 |
| --- | ---: | ---: | --- |
| 图注中的 3 个可见标签 | 0 个 | 3 个 | [跳过控件的规则](../../src/dom.ts#L35)也过滤了扮作按钮的行内链接，留下空格式标记 |
| 同一脚注进入待译文本的次数 | 2 | 1 | [抽取过程](../../src/dom.ts#L110)递归读取自定义脚注元素的文字，文末又有独立脚注 |
| 父项总述 / 子项出现次数 | 0 / 1 | 1 / 1 | [候选判断](../../src/dom.ts#L82)排除了含子列表的父项，[遍历](../../src/content.ts#L127)只继续处理元素子节点 |
| 图例相邻标签 | 连成一个字符串 | 有分隔 | [文本拼接](../../src/dom.ts#L106)依赖原始空白，无法反映布局产生的间隔 |

脚本的 `--check` 选项要求两组都达到对照结果，供修复后验收。当前版本的仿文章组有上述已知问题。对照组验证了结构差异的影响，不能据此认定产品已经修复。

## 改进顺序

1. 先补图注和父项缺文，脚注保留引用位置并在文末译一次，图例用独立标签或可还原的分隔符。只在正文内保留带文本的行内控件标签，不复制操作或扩大表单采集范围。验证双语、仅译文、恢复原文三种状态。
2. 在单一全局要求下，按文章主题提供少量术语提示。对齐评估文章统一用“不对齐”“回放”“审计模型”，区分察觉正在受测和推测任务怎样评分。保留用户指定译法的优先级，避免把多义词对所有站点锁死。
3. 补充短语动词、训练目标方向、证据强度和跨段术语的盲测。先验证这些改动再决定是否需要额外的模型复核，避免每段固定增加一次请求。
