# Fabrik

一个自用的 AI Software Factory：监视若干仓库，对每个 issue 决定是自己动手还是先追问，并对它自己开出的 PR 走完整个 review 循环。

## Language

**Factory**:
监视一组仓库、对 issue 作出处置、并对自有 PR 负责到底的整体。
_Avoid_: Bot, agent（"agent" 专指真正写代码的那个执行体）

**Triage**:
对一条 issue 决定接还是不接的那一次判断；过程，不落库。只看难度与信息完备度。
_Avoid_: 评估、评级、打分

**Queue**:
已接入、尚未判定的 issue 的等待队列；仓内按 issue 号先来先做，跨仓库靠每仓一个 Slot 自然轮转。
_Avoid_: backlog、pool

**Work**:
Factory 对某条 issue 的全部记录与状态；一条 issue 至多一条 Work。
_Avoid_: task、job、attempt、issue（那是 GitHub 上的东西）

**need-clarify**:
Triage 没有立即排除、但需要 issue 作者进一步澄清才可能变得可做的 Work。
_Avoid_: ask、pending-question

**Clarification**:
issue 作者在 issue 下给出的补充或回答,让 **need-clarify** 的 Work 可能变得可做。
_Avoid_: reply、response

**Clarification request**:
Factory 在 issue 下向作者提出的大方向问题,每条附建议默认答案;只问大方向,不问实现细节,至多三轮。
_Avoid_: question、comment、ask

**Too-big reminder**:
澄清触底后 Factory 留下的提醒：这个 issue 可能太大或太含糊，Fabrik 暂时做不了。
_Avoid_: warning、give-up note

**CodeRepo**:
Factory 被允许动手的仓库。
_Avoid_: repo, project, Repository

**Upstream**:
CodeRepo 的 `upstream` 字段所指的那个远端，PR 的落点，对 Factory 只读。
_Avoid_: 仓库（那是 **CodeRepo**）

**Fork**:
Factory 账号持有的 Upstream 复制，所有工作分支只活在这里。

**Base**:
PR 的目标分支，来自 Upstream，每次开工前都要对齐到 Upstream 最新。

**Feedback**:
人类在我们自有 PR 上留下的意见，只来自三处：行内 review comment、PR conversation comment、已提交的 review。Factory 自己写的不算。
_Avoid_: reply（那是我们发出去的）、message

**PrSituation**:
一条 Work 自有 PR 此刻的外部现实全貌：生命周期状态、接手、CI、未处置的 Feedback。只有事实，没有决定。
_Avoid_: status、snapshot（那是实现词汇）

**Result**:
执行体每次开工留下的自述（改了什么），只进 PR body，不参与成败判定。

**Session**:
一条 Work 的执行体在历次轮次中延续的完整对话上下文，含工具交互与产出；随 Work 终结而不保留。
_Avoid_: 记忆、history（那是实现词汇）

## Relationships

- 一条 **Work** 属于一个 CodeRepo，坐标是 (upstream, issue number)
- 一个 **Slot** 同一时刻只承载一个 **Issue**
- Queue 中的 Work 不占 Slot
- 一条 **Feedback** 只挂在该 Work 自己的 PR 上；处置过的 id 记进 Work，不再重看
- 一个 **CodeRepo** 至多有一个 **Fork**，且二者一一对应
- 每个 PR 从 **Fork** 上的分支出发，回到该 CodeRepo 的 **Base**
- 一条 **PrSituation** 只描述一条 **Work** 自有 PR 的外部现实；对它的处置不属于它
- 一条 **Session** 只属于一条 **Work**，覆盖该 Work 的全部执行体轮次；Triage 不属于任何 Session
- 一条 **Work** 处于 **need-clarify** 时，Factory 至多留下三条 **Clarification request**；作者以 **Clarification** 回应；澄清触底仍不清楚时留下一条 **Too-big reminder** 并转入 done
