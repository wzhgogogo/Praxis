# Superseded Archive

- Status: Accepted
- Document revision: 1.2
- Last updated: 2026-12-02
- Source of truth for: 已退出当前主链但仍有Retro、Review或审计价值的材料索引
- Related documents: [Documentation Index](../INDEX.md), [Current Status](../STATUS.md), [Dev Log](../history/DEVLOG.md)

本目录内容统一属于`superseded retrospective`：保留历史Plan、Golden、Annotation Guide与设计口径，但不进入当前阅读主链、默认命令、产品能力或Clean Baseline。历史正文不按当前命名机械改写；当前结论只从链接的Source of Truth判断。

- [Roadmap before repository review](ROADMAP-BEFORE-REPOSITORY-REVIEW.md)：2026-09-05整改前路线正文，superseded retrospective，不作为当前阶段门槛。

## 阶段计划与状态

- [plans/](plans/) 收录 Phase 2–3c 收尾前的根目录计划、Playbook 与实施说明。文件开头标明历史状态，正文和历史链接保留供追溯。
- [旧 STATUS](STATUS-ARCHIVE-PHASE1-TO-3B.md) 保存收尾前整份记录，包含 Phase 3c 开发轨迹。
- 滚动日志见 [历史入口](../history/README.md)。仍有效的 [只读调查执行设计](../architecture/RESTAURANT-READ-EXECUTION-DESIGN.md) 由 ADR-0025 引用。

### 早期实施计划

- [H001 可信结果交付 Playbook](plans/H001-QUALIFIED-DELIVERY-PLAYBOOK.md)：已被第一阶段 Playbook 取代的历史计划；其中的命令和门槛不再使用。
- [Browser Agent 通用操作与会话可靠性 Playbook](plans/BROWSER-AGENT-GENERIC-OPERATIONS-PLAYBOOK.md)：2026-09-26 的历史实施切片，已被第一阶段 Playbook 取代；不代表已验收能力。
- [Browser Agent 餐厅实施与 Review 计划](plans/BROWSER-AGENT-RESTAURANT-IMPLEMENTATION-PLAN.md)：当前 P0–P4 只读切片及 P5 边界；早期交接状态和额度属于历史记录，后续授权与最终结果单列。
- [Browser Execution and Live Search Plan](plans/BROWSER-EXECUTION-AND-LIVE-SEARCH-PLAN.md)：历史交接计划（draft / not integrated），已被第一阶段 Playbook 取代，不代表当前能力。
- [Repository Improvement Plan](plans/REPOSITORY-IMPROVEMENT-PLAN.md)：2026-09-05仓库Review的整改执行进度与延后项，不替代当前权威设计，不包含人工标注数据和已有测试artifact的修改。

## 2026-12-02 规范快照

以下六份文件统一标记为 `superseded retrospective`，封存日期为 2026-12-02，来源提交为 `703a00483ee8961ba55ee9fab6b0e994d73ce62e`。SHA-256 按原始字节计算。快照正文中的相对链接仍以该提交的原路径解释，当前入口见末列。

| 原路径 | 逐字节快照 | SHA-256 | 现役接班入口 |
| --- | --- | --- | --- |
| `docs/product/BOOKING-DESIGN-DRAFT.md` | [原文](product/BOOKING-DESIGN-DRAFT.md) | `ec749c6a66fd887714f58a0b5129d9d706680bec981264ed3f74f916f5000c95` | [B1](../decisions/0049-source-bound-b1-booking-handoff.md) · [出发提示](../decisions/0050-two-line-handoff-presentation.md) · [返回自报](../decisions/0054-per-departure-booking-feedback-prompt.md) · [视觉规范](../product/VISUAL-DIRECTION.md) |
| `docs/architecture/INTERFACES-AND-SCHEMAS.md` | [原文](architecture/INTERFACES-AND-SCHEMAS-ARCHIVE-20261202.md) | `b5d315352a3a7ec9c45495afd67683b7ea5e5d75974f6f70fa185c1bbc758e88` | [现役规范](../architecture/INTERFACES-AND-SCHEMAS.md) |
| `docs/product/VISUAL-DIRECTION.md` | [原文](product/VISUAL-DIRECTION-ARCHIVE-20261202.md) | `f3da4aaa6ee903620bd98a81efb6284eb491d656a8a6a0e64b1cb1d15bda4223` | [现役规范](../product/VISUAL-DIRECTION.md) |
| `docs/integrations/CAPABILITY-MATRIX.md` | [原文](integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md) | `e8940e5c14da5610acbc45bf3aa0b7b0ce015dd5e9699cc1bbb8e726c42cce99` | [现役规范](../integrations/CAPABILITY-MATRIX.md) |
| `docs/domains/RESTAURANT-BOOKING.md` | [原文](domains/RESTAURANT-BOOKING-ARCHIVE-20261202.md) | `772cc16b4150415a79d861053c81e696e1ab709e8c51daabfe94e9c45a4aa803` | [现役规范](../domains/RESTAURANT-BOOKING.md) |
| `docs/product/USER-FLOWS.md` | [原文](product/USER-FLOWS-ARCHIVE-20261202.md) | `f7d093a7db7631f5df6d6485b54abde25a36af8964ce55f8997b3071c482392b` | [现役规范](../product/USER-FLOWS.md) |

Golden Scenarios 标题前的五段错位跑测记录原已存在于[能力矩阵快照](integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md)，包括锚点 [terminal-observe](integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md#terminal-observe-20261113)、[party-category](integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md#party-category-20261113) 和 [r2-scope](integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md#r2-scope-20261112)。

## Restaurant Harness与Eval

- [2026-09-24前Test/Eval Skill迁移映射](skills/TEST-EVAL-SKILL-PRE-RESTRUCTURE-2026-09-24.md)：旧Skill阶段性叙述的可审计去向；包含[原Eval全文快照](skills/EVAL-SKILL-PRE-RESTRUCTURE-2026-09-24.md)，当前规程以Test/Eval Skill为准。
- [2026-09-15对齐前的H001–H005与Rubric](eval/restaurant-read-pre-alignment-2026-09-15/README.md)：原样归档的旧标注，不再作为当前Runner输入。

- [Progressive Decision Eval](harness/RESTAURANT-PROGRESSIVE-DECISION-EVAL.md)：已删除可执行实现的历史Eval Plan、Scorer设计与结果记录。
- [Progressive Decision Golden Seed](harness/RESTAURANT-PROGRESSIVE-DECISION-GOLDEN-SEED.md)：首批7个Episode / 17个Turn的历史Annotation Guide与Golden口径。
- [Categorized Semantic Holdout](harness/RESTAURANT-CATEGORIZED-SEMANTIC-HOLDOUT.md)：开放`criteria`之前、已被替代且未作为当前Baseline运行的Holdout格式。
- [Clean Semantic Holdout Baseline Plan](harness/RESTAURANT-SEMANTIC-CLEAN-HOLDOUT-BASELINE-PLAN.md)：已完成的旧Clean Holdout执行计划；仅保留其决策与审计背景，当前协议以[Restaurant Semantic Holdout](../harness/RESTAURANT-SEMANTIC-HOLDOUT.md)为准。

旧可执行代码、Runner、兼容路径或重复测试不复制进本目录；需要查看或恢复时使用对应Git历史。

## 2026-12-02 Eval 规范快照

以下原文为 `superseded retrospective`，来源 `60782a9819f7254f8e86ebfd6f6625f099e4f9d0`。快照内的相对链接按该提交的原路径解释。

| 原路径 | 逐字节快照 | SHA-256 | 现役接班入口 |
| --- | --- | --- | --- |
| `docs/skills/eval/SKILL.md` | [封存原文](skills/EVAL-SKILL-ARCHIVE-20261202.md) | `bdd04c1c62c76744207b16454c7ba4f6e95891d42389fcf34abd6c46762d6974` | [现役 SKILL.md](../skills/eval/SKILL.md) |
| `docs/harness/BROWSER-READ-DIAGNOSTICS.md` | [封存原文](harness/BROWSER-READ-DIAGNOSTICS-ARCHIVE-20261202.md) | `c760f7b98f8905b13abb2c067ba5b75582f4050922e44f27e4a925e0ef04be39` | [现役 BROWSER-READ-DIAGNOSTICS.md](../harness/BROWSER-READ-DIAGNOSTICS.md) |
