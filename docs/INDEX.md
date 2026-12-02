# Praxis 开发文档索引

- Status: Accepted
- Document revision: 1.25
- Last updated: 2026-12-02
- Source of truth for: 开发文档导航、阅读路径、文档职责和冲突处理
- Related ADRs: [ADR Index](decisions/README.md)
- Related documents: [Project Positioning](PROJECT-POSITIONING.md)

## Source of Truth

本目录是 Praxis 进入 Build 阶段后的稳定开发依据。根目录按日期命名的讨论稿保留为研究背景，不删除、不覆盖。

文档中的 `Accepted` 表示设计决策已接受，不表示代码已经实现。除非接口、目录、命令或能力明确标记为 `implemented`，否则均按 `proposed` 处理，并在编码前检查真实仓库状态。

发生冲突时按以下优先级处理：

```text
Accepted ADR
→ 当前 product / architecture 文档
→ domain / integration 文档
→ roadmap
→ 根目录日期讨论稿
```

`STATUS.md`只汇总“当前已实现、已验证和下一道门槛”：它是能力判断的首个入口，但不覆盖 Accepted ADR、产品、架构或 Domain 的设计语义。发现摘要与权威设计冲突时，以摘要链接的当前权威文档为准并修复摘要。

## 阅读路径

入口顺序：[INDEX](INDEX.md) → [Repository Conventions](REPOSITORY-CONVENTIONS.md) → [Arch Guard](skills/arch-guard/SKILL.md) → [STATUS](STATUS.md)。STATUS 汇总当前能力和下一道门槛；历史检查点由归档或月度索引定位。根据下表进入本次范围；同一会话已读且未变化的文档可复用。需要追溯历史时，先从[月度历史入口](history/README.md)读相关月份摘要，再按逐条索引定位同一失效机制的原始记录；不默认通读两份完整日志。当前月份有新记录时同步对应逐条索引，摘要只在工作方向或证据结论变化时更新。

| 本次工作 | 追加阅读 |
|---|---|
| 产品/交互 | Project Positioning、MVP PRD、User Flows；Web/Case再读Agent Gateway and Workspace |
| 架构/State/执行 | Overview、相关Accepted ADR、Task Runtime或Policy/Execution/Verification、相关Domain |
| 部署/运维/内测账号 | [Cloudflare 部署](architecture/CLOUDFLARE-DEPLOYMENT.md)、[Pilot 账号与配额](architecture/PILOT-ACCOUNTS.md) |
| Provider/Browser | Restaurant Domain、Capability Matrix、Agent Orchestration、Data/Security、相关ADR |
| 测试/评测 | Test Skill；任何评测的设计、运行或结论读Eval Skill；具体Harness协议按需读取，不自动读取标注或私有数据 |
| 文档/配置/入口整理 | 对应权威文档、package scripts、配置读取实现 |

非trivial实施按[Planning](skills/planning/SKILL.md)选择诊断/局部/架构计划，验证按[Test](skills/test/SKILL.md)，交付按[Post-change](skills/post-change-verify/SKILL.md)。纯链接和说明修正不需要完整产品/语义问卷。

## 产品

- [MVP PRD](product/MVP-PRD.md)：面向在日外国人的东京英文Web决策、准备与来源交接范围；第一版由用户在来源网站自行提交。
- [User Flows](product/USER-FLOWS.md)：正式登录、计划恢复、异步查找、About、B1 交接和返回自报。
- [Web Visual Direction](product/VISUAL-DIRECTION.md)：按界面模块组织的现役英文 Web 视觉规范。

## 架构

- [Overview](architecture/OVERVIEW.md)：Agent Workspace、Durable Case Runtime、Action Control Plane和Domain Packages总体分层。
- [Agent Gateway and Workspace](architecture/AGENT-GATEWAY-AND-WORKSPACE.md)：Web/Mobile Web入口、Conversation/Session/Case边界、Activity和Domain Workspace。
- [Task Runtime](architecture/TASK-RUNTIME.md)：Goal、Task、Event、Command、Trigger 和父子依赖。
- [Search Service](architecture/SEARCH-SERVICE.md)：通用搜索运行框架和 Domain Search Strategy。
- [Agent Orchestration](architecture/AGENT-ORCHESTRATION.md)：DeepSeek、有界 Tool Loop 和确定性 Workflow。
- [Policy, Execution & Verification](architecture/POLICY-EXECUTION-VERIFICATION.md)：授权、副作用执行和 Outcome 验证。
- [Interfaces & Schemas](architecture/INTERFACES-AND-SCHEMAS.md)：现役 API、Domain 与迁移源码入口，含版本演进与旧 Event 回放约束。
- [Data, Context & Security](architecture/DATA-CONTEXT-SECURITY.md)：数据归属、Context、PII、Secret 和合规。

- [3d Cloudflare 部署与来源探针](architecture/CLOUDFLARE-DEPLOYMENT.md)：单协调容器、Postgres readiness 及部署后公开入口实测。

- [3d 内测账号、配额与数据运维](architecture/PILOT-ACCOUNTS.md)

## Domain 与平台

- [Restaurant Booking](domains/RESTAURANT-BOOKING.md)：首个生产 Domain。
- [Future Domains](domains/FUTURE-DOMAINS.md)：Shopping、旅行、订阅、长期 Case 和协调任务。
- [Capability Matrix](integrations/CAPABILITY-MATRIX.md)：DeepSeek、Google、Tabelog、TableCheck、浏览器运行时和内测身份能力边界。

## 验证、阶段与历史

- [Phase 3d 后 Slice 1 Web 测试审计](reviews/WEB-TEST-HARDENING-20261201.md) 保留 14 个文件的覆盖迁移、耗时热点及 7 笔上云修复的本地覆盖核查。
- [Slice 2 待审退役与归并决策表](reviews/SLICE-2-RETIREMENT-REVIEW-20261201.md) 记录消费者、覆盖迁移与收益估算，供后续退役复核。
- [非 Eval 测试删减审计（2026-12-02）](reviews/NON-EVAL-TEST-AUDIT-20261202.md) 记录全仓分母、耗时热点、可执行候选及 Slice 2 浏览器覆盖对照。
- [Eval 专项盘点与第一刀验收](reviews/EVAL-AUDIT-20261202.md) 记录依赖闭包、退役决策、实际删减与门禁证据。

- [已合入阶段的 Web 复核原文](history/README.md#web-阶段复核)保留当时的复核口径。

- [第二阶段签收原文（2026-10-23）](reviews/PHASE-2-SIGNOFF-20261023.md)：用户带缺口签收的不可改写快照；当前状态见STATUS。
- [第二阶段分支历史快照](reviews/PHASE-2-BRANCH-INVENTORY-20261023.md)：签收时的分支、合并/tag/退役状态；删除提案已关闭，按用户决定保留全部远端分支。

- [当前餐厅只读验收契约](../src/eval/restaurant/agent-loop/cases/README.md)：H001–H005的当前目标、Gold、Runner/诊断与人工审查边界；已暴露开发集，不是Clean Baseline。

- [Harness Design](harness/HARNESS-DESIGN.md)
- [Golden Scenarios](harness/GOLDEN-SCENARIOS.md)
- [Restaurant Semantic Holdout](harness/RESTAURANT-SEMANTIC-HOLDOUT.md)：`restaurant-semantic-holdout@2`的空模板、开放`criteria`标注格式、冻结清单、Preflight与一次性Baseline协议。
- [Restaurant Eval Corpus Catalog](harness/RESTAURANT-EVAL-CORPUS-CATALOG.md)：Phase 2–3c 已暴露开发集、回归集（含 3e 专项开发集 7 条与每日哨兵候选）的分层目录与污染边界；不是 Clean Baseline。
- [Roadmap](roadmap.md)：后续阶段及退出条件，不记录每次实施细节。
- [月度历史入口](history/README.md)：2026年8月起的月度摘要与逐条索引；按需追溯入口。
- [开发日志](history/DEVLOG.md)：当前记录，早期原文由月度索引定位。
- [验证日志](history/TEST-LOG.md)：当前门禁、结果与未测边界，早期原文由月度索引定位。

## Superseded Archive

- [Archive Index](superseded/README.md)：已退出当前主链、但仍用于Retro和Review的历史材料及使用边界。
- [Restaurant Progressive Decision Eval](superseded/harness/RESTAURANT-PROGRESSIVE-DECISION-EVAL.md)：已删除的Progressive Decision Harness历史设计。
- [Restaurant Progressive Decision Golden Seed](superseded/harness/RESTAURANT-PROGRESSIVE-DECISION-GOLDEN-SEED.md)：首批7个Episode的历史标注记录。
- [Restaurant Categorized Semantic Holdout](superseded/harness/RESTAURANT-CATEGORIZED-SEMANTIC-HOLDOUT.md)：开放`criteria`之前的历史Holdout格式。
- [Restaurant Semantic Clean Holdout Baseline Plan](superseded/harness/RESTAURANT-SEMANTIC-CLEAN-HOLDOUT-BASELINE-PLAN.md)：已完成的历史Clean Holdout执行计划；当前协议见[Restaurant Semantic Holdout](harness/RESTAURANT-SEMANTIC-HOLDOUT.md)。

## Research 与讨论记录

本节内容提供研究背景，不高于Accepted ADR和当前产品/架构Source of Truth。

- [Brainstorming Index](brainstorming/README.md)：历史思考、市场证据和讨论记录的完整索引与使用边界。
- [Agent Harness生态项目调研与Praxis启示](brainstorming/2026-08-06-agent-harness-landscape-and-praxis-lessons.md)：外部Coding Agent、Runtime、安全、Evidence和Harness项目的可迁移机制与当前不采用项。

## 项目 Skills

- [Arch Guard](skills/arch-guard/SKILL.md)：长期依赖、状态权威、执行权限与Outcome边界；版本和Eval细节不在此重复。
- [Planning](skills/planning/SKILL.md)
- [Test](skills/test/SKILL.md)
- [Eval](skills/eval/SKILL.md)
- [Post-change Verify](skills/post-change-verify/SKILL.md)

## 当前阶段与历史计划

- 当前进展和验收从 [STATUS](STATUS.md) 进入，阶段边界见 [Roadmap](roadmap.md)。
- 旧阶段计划、Playbook 和完整状态见 [归档入口](superseded/README.md)。

## 仓库治理

- [工作树复用与创建入口](WORKTREE-CREATION.md)：同任务复用原树；仅并行代码或另一版本验证新建，首次检出只展开必需样本。

- [Restaurant Read Execution Design](architecture/RESTAURANT-READ-EXECUTION-DESIGN.md)：已执行的只读调查工具语义、证据接纳、正常无结果收尾与验证设计，关联ADR-0025；真实模型/来源验收仍单独记录。
- [Repository Naming and Version Conventions](REPOSITORY-CONVENTIONS.md)：Git branch/tag、版本轴、源码、Eval、文档和命令命名的唯一Source of Truth。

## 文档治理

设计文档统一使用以下页头：

```text
Status: Draft | Accepted | Superseded
Document revision: 0.1
Last updated: YYYY-MM-DD
Source of truth for:
Related ADRs:
Related documents:
```

- `STATUS.md`是“现在是什么”的唯一摘要；不在 README、Roadmap、Harness 或日志中复制维护完整当前状态。
- `product/`记录用户承诺和流程；`architecture/`记录分层、接口和系统约束；`domains/`记录业务语义；`integrations/`记录外部能力事实；`harness/`记录评测和模拟设计；`skills/`记录执行规程。
- `history/`只追加历史，不是当前事实的 Source of Truth。历史与当前文档冲突时，按本页 Source of Truth 优先级处理。
- **过程流水账进历史。** `product/`、`architecture/`、`domains/`、`integrations/` 与 `harness/` 的现役设计正文只维护生效规则、状态页头与已验范围。日期流水账、门禁计数和单次运行写入 [DEVLOG](history/DEVLOG.md)、[TEST-LOG](history/TEST-LOG.md) 或独立报告。
- **单一事实源。** 各项规则只在其归属的权威文档维护。引用处用链接指向该规则，禁止跨文档复制大段正文。
- **草案和阶段复核完结即归档。** 决策固化后停止维护开发草案与已合入阶段的复核原文。保留原文和出处，移出日常主链。已有历史引用需要时保留短入口。
- 产品行为变化：更新 PRD 与 User Flows，并同步 `STATUS.md`。
- 架构边界变化：更新 Architecture、ADR 与 Arch Guard，并同步 `STATUS.md`。
- 平台能力变化：更新 Capability Matrix 与 `STATUS.md`。
- Prompt、模型或评测口径变化：更新 Eval Skill、`STATUS.md`与 Test Log。
- 评测输入（Gold、变体、见证、回放种子）或 Live 外层编排变化：按 Eval Skill §5 冻结并记录 SHA，在对应报告和 Test Log 中写明。
- Skill 只写规则；某次运行或某个版本的结论写入 STATUS、DEVLOG、TEST-LOG 或批次报告，不追加到 Skill。
- 验证流程变化：更新 Test/Post-change Skill 与 Test Log。
- branch、版本、文件、目录或命令命名变化：只更新 Repository Conventions，并在AGENTS保留必要强制摘要；不得写入Arch Guard。
- 非 trivial 实现：更新 Dev Log；若改变当前能力或门槛，同步 `STATUS.md`。

## 单页浏览器诊断

[Browser Read Diagnostics](harness/BROWSER-READ-DIAGNOSTICS.md)维护独立入口、证据字段与测试映射。LOCAL_CHROMIUM单独interactive使用临时profile；interactive与manual-intervention同时开启才使用ADR-0016专用持久eval profile。真实Chromium本地Fixture不等于真实来源验证；单页观察不写Task State、不产出Offer。
