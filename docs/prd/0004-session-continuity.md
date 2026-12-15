# 0004 — Session: 同一 Work 跨轮次的连续上下文

## Problem Statement

现在同一 Work 的每一轮执行体都是全新、无记忆的:初始执行、CI 修复、每次 Feedback 响应,都重新加载 system prompt、重新读一遍 issue 与仓库、重新交代上下文。

这带来两个问题:

- **一致性**:收到新 Feedback 时,执行体不记得自己上一轮做过什么决定、为什么这么改、之前发过什么 Reply、提交了哪些 commit,后续修复和回复可能与先前不自洽。
- **成本**:每轮都从头加载 system prompt 与相关信息,prefill 非常昂贵;轮次越多,重复开销越大。

## Solution

为每条 Work 保留一段 **Session**:该 Work 的执行体在历次轮次中延续的完整对话上下文(含工具交互、读过的文件、自己发过的 Reply 与做过的 commit)。

- 同一 Work 的全部执行体轮次(初始执行、CI 修复、Feedback 响应)都在同一段 Session 里接着做;Triage 不属于任何分支,不参与。
- Session 归属 Work:首次开工时建立,Work 终结(done、Stand-down、分支删除)时结束且不保留;Work 被重新唤起时另起一段。
- 后续轮次只给增量:本轮新增 Feedback 与本轮任务说明(结果要求仍在),不重发 issue 全文与历史 Feedback;Session 是附加的连续记忆,让执行体无需重新读取仓库即可接着改。
- Session 跨 Factory 重启(乃至容器重建)是 best-effort:至少 worktree 还在时尽量保留。
- 某轮开始时 Session 不可用(丢失、损坏、从未建立)时不阻塞 Work:按今天的方式给完整一轮(issue 原始要求、分支/PR 现状、本轮 Feedback)从头开工。
- 中途失败的轮次(超时、没产出结果)的对话仍留在 Session 里,下一轮从它继续。
- Session 是纯内部工作记忆,不新增对外可见面或人工恢复入口。

## User Stories

### 连续上下文

1. 作为 Operator,我想让同一 Work 的执行体轮次共享一段 Session,这样后续轮次能接着之前的工作做,而不是从零开始。
2. 作为 Operator,我想让 Session 保留之前轮次的工具交互与读过的文件,这样后续轮次不用重新摸一遍仓库。
3. 作为 Operator,我想让 Session 保留执行体之前做过的 commit 与发过的 Reply,这样新的修复和回复与之前自洽。
4. 作为 Reviewer,我想让 Factory 在回应新 Feedback 时记得它之前的改动理由,这样回复不会自相矛盾。
5. 作为 Operator,我想让初始执行、CI 修复、Feedback 响应都在同一段 Session 里,这样一条 Work 从头到尾是一条连续的线索。
6. 作为 Operator,我想让 Triage 不参与任何 Session,这样 Session 只属于真正在分支上动手的执行体轮次。

### 增量输入与成本

7. 作为 Operator,我想让同一 Work 的后续轮次只输入本轮新增 Feedback 与本轮任务说明,这样不必每轮重复灌入 issue 全文与历史 Feedback,省下昂贵的 prefill。
8. 作为 Operator,我想让后续轮次仍带上本轮的通用任务说明与结果要求,这样执行体仍知道这一轮要处理什么、按约定留下自述与回复。
9. 作为 Operator,我想让执行体在后续轮次无需重新读取仓库就能接着改,这样既省 prefill 也省时间。

### 归属与生命周期

10. 作为 Operator,我想让 Session 归属 Work(而不是某个分支名),这样它是这条 Work 的一部分,不随分支命名的偶然变化而漂移。
11. 作为 Operator,我想让 Session 在该 Work 第一次开工时开始,这样初始执行就进入 Session,后续轮次自然延续。
12. 作为 Operator,我想让 Session 在 Work 终结(done、Stand-down、分支删除)时随之结束且不保留,这样不会积攒无主的历史。
13. 作为 Operator,我想让终结后被重新唤起的 Work(如 PR 重开、再次开工)另起一段新 Session,这样旧的一段不会复活或混淆。

### 跨重启与退化

14. 作为 Operator,我想让 Session 跨 Factory 重启(乃至容器重建)是 best-effort 保留的,这样常规重启后还能接着同一段上下文。
15. 作为 Operator,我想让 Session 不可用(丢失、损坏、从未建立)时不阻塞 Work,而是退化为给完整一轮从头开工,这样恢复能力不成为开工的前提。
16. 作为 Operator,我想让退化轮仍拿到 issue 原始要求、分支/PR 现状与本轮 Feedback,这样即使没有 Session 执行体也能干活。
17. 作为 Operator,我想让中途失败的轮次(超时、无结果)的对话也留在 Session 里,这样下一轮能从它继续而不是丢弃。

### 可见性与验收

18. 作为 Operator,我想让 Session 是纯内部工作记忆,不新增对外可见面或人工恢复入口,这样范围保持克制。
19. 作为 Operator,我想让"同一 Work 的后续轮次输入只含本轮增量(Feedback 与任务说明),不重复灌入 issue 与历史 Feedback"成为可验收的口径,这样能判断上下文保留与省 prefill 是否做到。

## Testing Plans

- **连续性**:同一 Work 的初始执行之后,收到新 Feedback 的轮次能延续之前的决定与改动理由,回复与先前自洽;CI 修复轮次同样延续。
- **范围**:Triage 不建立、不读写任何 Session;只有分支上的执行体轮次参与。
- **增量输入**:后续轮次给执行体的输入只含本轮新增 Feedback 与本轮任务说明(含结果要求),不含 issue 全文与历史 Feedback;退化轮则拿到完整的 issue、分支/PR 现状与本轮 Feedback。
- **归属与生命周期**:首次开工建立 Session;Work 进入 done / Stand-down / 分支删除后 Session 不再保留;重新唤起的 Work 从新 Session 开始。
- **跨重启**:Factory 重启后同一 Work 的下一轮仍延续原 Session(best-effort);Session 丢失/损坏时退化为完整一轮,不阻塞 Work。
- **失败轮次**:超时或无结果的轮次对话留在 Session 里,下一轮从它继续。
- **回归**:既有的 issue 处理、PR 创建、Feedback 处置、Reply 与 CI 修复行为在 Session 可用与不可用两种情况下都不变。

## Out of Scope

- 把 Session 用于 Triage 或澄清(Clarification)阶段。
- 人工查看、导出、恢复或重置 Session 的界面与入口。
- 保证 Session 跨重启/容器重建一定存活。
- Session 的裁剪、压缩、摘要或容量上限策略。
- 多条 Work 共享同一段 Session。
- 对除"沿用 pi 既有能力"之外的具体实现形态作规定。

## Further Notes

- 需求是"上下文连续性"这一能力,pi 的 session 只是当前实现它的手段;若实现手段更换,本需求仍成立。
- 与 PRD 0002 并列:容器化部署下状态靠 `.fabrik/` 卷保留,Session 的 best-effort 存活与 worktree 同等级别,丢了就退化。
- 动机之一是省 prefill:每轮重复加载 system prompt 与仓库信息的开销随轮次累积,增量输入是这项需求的核心收益。
