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

**Dry-run**:
全程只落本地、不 push 不评论的运行模式。

## Relationships

- 一条 **Work** 属于一个 CodeRepo，坐标是 (upstream, issue number)
- 一个 **Slot** 同一时刻只承载一个 **Issue**
- Queue 中的 Work 不占 Slot
- 一条 **Feedback** 只挂在该 Work 自己的 PR 上；处置过的 id 记进 Work，不再重看
- 一个 **CodeRepo** 至多有一个 **Fork**，且二者一一对应
- 每个 PR 从 **Fork** 上的分支出发，回到该 CodeRepo 的 **Base**
- 一条 **PrSituation** 只描述一条 **Work** 自有 PR 的外部现实；对它的处置不属于它
