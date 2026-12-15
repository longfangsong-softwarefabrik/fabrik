# 0003 — Clarify on Ambiguous Issues

## Problem Statement

现在的 Triage 只有 Take / Leave 两路,而 Leave 是终态:一条 issue 只要信息不够清楚,就被静默判 Leave、Work 进 done,人类既不知道 Factory 看过它,也不知道它为什么没被接。像"给镜像加点工具"这类**大方向成立、但细节没写清**的 issue 就这样烂在原地——本来只要问作者一句就能做,现在既没人问、也没人做。

反过来,如果判 Leave 就一律去评论,又会在"太大 / 设计讨论 / 不需要代码"的 issue 下制造噪音,而且容易退化成让人类替 Factory 确认一堆实现细节,违背"大方向清楚就该自己动手"的初衷。

## Solution

Triage 的结论从两路扩成三路:Take / need-clarify / Leave。

- **Take**:大方向(做什么、范围、验收标准)清楚,实现细节由 Factory 自行决定,直接开工。
- **need-clarify**:没有立即排除,但缺的信息只有人类能给、给了就能做。Work 进入 **need-clarify** 状态,Factory 在 issue 下向作者发一条 **Clarification request**:只问大方向、不问实现细节,每个问题附上建议的默认答案,并 @ 作者、带 Disclosure。作者给出的补充或回答就是 **Clarification**。
- **Leave**:其余(难度大、设计讨论、question 类、看起来已处理等),静默进 done,不评论。

作者给出 Clarification 后 Factory 自动重新 Triage,可继续发 Clarification request,最多三轮澄清。澄清触底仍不清楚时,Factory 留下一条 **Too-big reminder**(「Maybe too big to do by Fabrik」+ 一句具体原因),Work 转 done,不再自动追问。need-clarify 不占 Slot,期间 issue 若被关闭、被指派或出现引用它的 PR,直接转 done。

## User Stories

### Triage 的三路结论

1. 作为 Operator,我想让 Triage 的结论区分 Take、need-clarify、Leave 三路,这样"能做"、"问一句就能做"、"不做"不会混为一谈。
2. 作为 Operator,我想让 Triage 判断 Take 时只看大方向(做什么、范围、验收标准)是否清楚,这样它不会因为实现细节没写而把可做的 issue 推给人。
3. 作为 Operator,我想让实现细节(工具/依赖选型、文件结构、命名、具体写法)默认由 Factory 自行决定,这样人类不用替它确认实现细节。
4. 作为 Operator,我想让 Triage 只在"缺的信息只有人类能给、给了就能做"时才判 need-clarify,这样澄清不是偷懒的出口。
5. 作为 Operator,我想让 Leave 仍然静默进 done、不评论,这样"太大 / 设计讨论 / question 类 / 已处理"的 issue 不产生噪音。
6. 作为 Operator,我想让 Triage 的结论和理由继续进日志,这样我能校准它的判断。

### need-clarify 状态

7. 作为 Operator,我想让 need-clarify 成为 Work 的一个状态标记,表示"没有立即排除、可能经作者进一步澄清变得可做",这样它既不丢也不占执行资源。
8. 作为 Operator,我想让处于 need-clarify 的 Work 不占 Slot(不计入 `maxGlobal` / `maxPerRepo`),这样等人类回复不会吃掉并行度。
9. 作为 Operator,我想让 need-clarify 的 Work 在 issue 被关闭、被指派、或出现引用它的 PR 时直接转 done,这样外部世界变了它不会继续挂着。
10. 作为 Operator,我想让 Work 上留有"曾请求澄清"的内部标记,这样我一眼能看出哪些 issue 在等人回复。

### Clarification request 评论

11. 作为 issue 作者,我想在 issue 下收到 Factory 的 Clarification request,这样我知道它看过这条 issue、卡在哪里。
12. 作为 issue 作者,我想让每个问题都附上 Factory 建议的默认答案,这样我可以只回"同意"或纠正方向,不必从头写需求。
13. 作为 issue 作者,我想让 Clarification request 只问大方向、不问实现细节,这样对话保持短、不消耗我的耐心。
14. 作为 issue 作者,我想让一条 Clarification request 最多包含 3 个问题,这样它不至于变成问卷。
15. 作为 issue 作者,我想让 Clarification request @ 我,这样我能收到通知。
17. 作为 issue 作者,我想让 Clarification request 使用 issue 的语言,这样读起来自然。
18. 作为 Operator,我想让同一 issue 的 Clarification request 最多 3 轮,这样不会无限追问。
19. 作为 Operator,我想让下一轮 Clarification request 只在作者给出 Clarification 后才发生,这样没人理的时候 Factory 不会自说自话。
20. 作为 Operator,我想让作者给出的补充或回答被记为 Clarification,并据此自动重新 Triage,这样"请求澄清 → Clarification → 可做"能闭环,不需要我介入。
21. 作为 Operator,我想让评论发送失败时只记日志、不改变 Triage 结论、不重试,这样网络或权限问题不会卡住队列。

### 触底与收尾

22. 作为 Operator,我想让第 3 条 Clarification request 发出后仍等作者给出 Clarification、再重判一次仍不清楚时,Factory 发一条 Too-big reminder,这样人类知道"这个 issue 可能太大或太含糊"。
23. 作为 issue 作者,我想让 Too-big reminder 带一句具体原因,这样我知道该往哪个方向拆或补充。
24. 作为 issue 作者,我想让 Too-big reminder 也带 Disclosure 并 @ 我,这样我知道它从哪来、该看哪条。
25. 作为 Operator,我想让触底后 Work 直接转 done,这样它不再留在 need-clarify 里。
26. 作为 Operator,我想让 done 之后作者再给出 Clarification 也不再自动 Triage,这样终态就是终态;需要恢复时由我显式唤醒。
27. 作为 Operator,我想让澄清失败/触底不影响其他 Work 的出队与执行,这样单条 issue 的问题不会扩散。

## Testing Plans

- **三路判定**:面对"大方向清楚但细节没写"的 issue,Triage 判 Take 而不是 need-clarify;面对"缺的关键信息只有人类能给"的 issue,判 need-clarify;面对"太大/设计讨论/question 类"的 issue,判 Leave 且不产生评论。
- **Clarification request 内容质量**:只问大方向、问题数不超过 3、每个问题带建议默认答案;实现细节类问题不出现。
- **评论格式**:带 Disclosure、@ 作者、语言跟随 issue。
- **状态语义**:need-clarify 不占 Slot;期间 issue 关闭/被指派/出现引用 PR 时转 done。
- **触发与轮次**:无 Clarification 不发下一轮 Clarification request;作者给出 Clarification 后自动重新 Triage;最多 3 轮 Clarification request;发送失败不改结论、不重试。
- **触底路径**:第 3 轮 Clarification request 后仍不清楚 → 等作者给出 Clarification 并再重判一次 → 仍不清楚则发 Too-big reminder 并转 done;提醒带具体原因、Disclosure、@ 作者。
- **终态**:done 后作者再给出 Clarification 不触发自动 Triage。
- **回归**:既有 Take 直接开工、Leave 静默、question 标签过滤、已指派/已有引用 PR 过滤等行为不变。

## Out of Scope

- 多轮澄清超过 3 轮或"无限对话"。
- done 之后自动重新 Triage 或自动重开 issue(显式唤醒的具体形态另开需求)。
- 澄清上限、问题数上限做成配置项。
- 澄清模板/措辞可配置或本地化到除"跟随 issue 语言"以外的规则。
- 对非 CodeRepo 的 issue、已关闭 issue 或已被前置过滤的 issue 做澄清。
- 把澄清历史作为执行体输入的一部分做特殊处理。

## Further Notes

- 与 PRD 0001 的薄点并列:是否"值得澄清"仍由 LLM 自己判断;Clarification request 是公开评论,措辞与判断错误会被社区看到,第一印象风险仍在。
- need-clarify 是新的 Work 状态,加入后需要与既有状态机(queued / editing_pr / waiting_for_ci / waiting_for_review / done)协调,但本规格只定义需求,不规定状态转移的实现形态。
- 触发重新 Triage 的 Clarification 指 issue 作者本人给出的补充或回答;其他人评论是否触发不在本次需求内,默认不触发。
- 触底提醒的固定语义("Maybe too big to do by Fabrik")只规定意思,不规定逐字文案。
