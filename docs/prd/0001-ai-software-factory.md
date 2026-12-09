# 0001 — AI Software Factory

## Problem Statement

我的仓库（以及少数我有写权限的仓库）里，issue 会堆积。每一条都要我先读、先判断、再决定是动手还是问清楚，而真正写代码只占其中一小部分时间。结果就是：能写的没时间写，写不清的没人问，问清楚了也没人接。已有的自动化只解决"分配之后"那一段 —— 谁来决定哪条该被分配、哪条该先问清楚，仍然是我。

另一半问题在 PR 上。PR 一旦开出去，review 里会有人要求改、会有人问、会有人否掉方案。要么我逐条回，等于 PR 还是我的活儿；要么 PR 就烂在那里。

## Solution

一个自用的 Factory：监视一组仓库，对每一条新 issue 先做 Triage，按难度和信息完备度决定是否自动启动 coding agent 发 PR。它只在自己开的 PR 上走完整个 review 循环：按 actionable 评论改代码、追加 commit、逐条 Reply，被 close 或被人接手就 Stand-down。

它以一个独立 bot 账号行动，每个 PR 都带 Disclosure。

## User Stories

### 接入与配置

1. 作为 Operator，我想把一组仓库登记为监视对象，这样 Factory 知道该在哪些地方工作。
2. 作为 Operator，我想只登记自己的仓库和有写权限的仓库，这样第一印象风险落在自己地盘上。
5. 作为 Operator，我想随时移除仓库，这样不再关心的仓库不会继续产生动作。

### 轮询与准入

7. 作为 Operator，我想 Factory 只处理接入之后新开的 issue，这样它不会一次性扑向历史积压。
9. 作为 Operator，想让已被 assign 的 issue 自动排除，这样它不跟人类抢活。
10. 作为 Operator，想让 `question` 一类不打代码的 issue 自动排除，这样 Triage 的输入更干净。
11. 作为 Operator，想让关闭状态的 issue 不被接入。
12. 作为 Operator，想在分诊到 Take 之后、真正 Start Work 之前再确认一次有没有被认领或被别的 PR 修掉，这样不产生重复工作。

### Triage

18. 作为 Operator，想让 Triage 独立判断难度和信息完备度两根轴，这样"难但清楚"和"简单但含糊"不会混为一谈。
19. 作为 Operator，想让 Triage 看 issue 正文与已有评论，这样它不会凭标题猜。
20. 作为 Operator，想看到每条 Triage 的结论和理由，这样我能校准它的判断（当前只进日志）。
22. 作为 Operator，想让已被人类认领的 issue 在 Triage 时直接判 Leave。
23. 作为 Operator，想让 Triage 识别"看着像 bug 其实是设计讨论"的 issue 并判 Leave。

### 并行度控制

31. 作为 Operator，想让每个仓库同时只有 1 个 Agent 在跑、全局 3 个，这样并行度可控。
32. 作为 Operator，想让 Agent 已在忙时 issue 进 Queue 而不是被丢弃，这样好 issue 不会因为拥堵消失。
33. 作为 Operator，想让 Queue 出队后重新 Triage 一次，这样期间的认领和修复能被感知。
35. 作为 Operator，想让挂起等 review 的 PR 不占 Slot，这样并行度不被 review 延迟吞掉。

### Handoff

42. 作为 Reviewer，想只在 CI 绿了之后才被请求 review，这样不被红着的 PR 消耗。
43. 作为 Reviewer，想收到显式的 review 请求，这样知道轮到我看了。
44. 作为 Reviewer，想在 PR body 里看到改了什么、为什么这么改、哪里没覆盖，这样能直接审。
45. 作为 Reviewer，想在 PR body 里看到 Disclosure，这样一眼知道这是 AI 产出。

### Review 循环

46. 作为 Reviewer，想让我 actionable 的评论都得到 Reply，这样我的意见不会落空。
47. 作为 Reviewer，想让每条 Reply 指向具体的改动 commit，这样我能核对。
48. 作为 Reviewer，想让 Factory 只追加 commit、从不 force-push，这样 review 过程中的历史稳定。
49. 作为 Reviewer，想让纯 `LGTM` 和寒暄不被回复，这样时间线不被噪音填满。
52. 作为 Operator，想让 Factory 只回自己开的 PR，这样我手开的 PR 不受干扰。
53. 作为 Operator，想让非 actionable 的评论（表情、致谢、闲聊）被跳过。
54. 作为 Operator，想让 PR 上直接 @ 它且与当前工作相关的提问被回复。
55. 作为 Operator，想让与当前工作无关的 @ 不接，这样它不会变成客服。

### 终止

56. 作为 Operator，想让 PR 被 close 时留一句致谢后 Stand-down、不申诉，这样不重演公开炮轰。
57. 作为 Operator，想让任何人接手（提 review、push commit、说明接手）时立即 Stand-down，这样人类优先。
58. 作为 Operator，想让 Stand-down 永久生效、需我显式唤醒才恢复。
59. 作为 Operator，想让它不代关 issue，这样 issue 的最终状态由人类决定。
60. 作为 Operator，想在它自己的 PR 被 merge 而 issue 仍开着时留一句"已由 #N 合并"。

## Out of Scope

不在本项目考虑之内：

- 多用户 / 多租户 / 计费；成本核算与配额（当前用本地部署 LLM，视为免费无限）。

未来可能会做，但不在这个 PRD 之内：

- 回应对自己 PR 之外的 PR（包括我手开的 PR）的 review。
- 自动 merge、自动发版。
- GitHub 以外的平台。
- issue 之间的依赖关系与批量拆分。
- 多仓库之间的优先级排序。

## Further Notes

- 三条已识别的薄点，全部接受而非消解：Leave 是唯一防线却由 LLM 自己判断；零信誉新账号在政策收紧社区里第一印象很贵；`question` 之外仍存在"伪 bug"类误判风险。
- 因为接的是本地 LLM，无法把执行甩给 GitHub 原生的 Copilot assign —— "自己跑 agent" 是被部署方式定死的。这一点不可逆且有真权衡，等实现阶段再决定是否落 ADR。
- 全部动作以独立 bot 账号发出，Operator 与 Factory 之间是正常 reviewer 关系，不存在特权通道。
