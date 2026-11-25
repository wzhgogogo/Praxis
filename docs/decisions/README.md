# Architecture Decision Records

- Status: Accepted
- Document revision: 1.28
- Last updated: 2026-10-29


- Source of truth for: 已接受架构决策及其替代关系
- Related ADRs: 本目录
- Related documents: [Architecture Overview](../architecture/OVERVIEW.md)

Accepted [ADR-0039](0039-immediate-thirty-minute-window.md): thirty-minute immediate window and default Gold@7, user approved 2026-10-09 after independent review.

Accepted G1 supplement: [ADR-0036 supplement](0036-tablecheck-reserve-read-supplement.md); user approved integration on 2026-10-09, fixed-query public GET documents only.

## 当前决策

本分支新增：[ADR-0051](0051-observed-actions-and-get-form-provenance.md)，用户2026-11-05批准的观察循环、GET表单值来源及候选门控退役；实施未集成，不代表已验收能力。

| ADR | Status | Decision |
|---|---|---|
| [0001](0001-general-task-runtime.md) | Accepted | 通用Task Runtime + Domain Packages |
| [0002](0002-deepseek-model-runtime.md) | Accepted | DeepSeek为首个模型后端，模型无副作用权 |
| [0003](0003-single-agent-orchestration.md) | Accepted; next-action detail superseded in part by ADR-0010 | 保留单一logical Agent；不再以确定性代码选择Restaurant下一动作 |
| [0004](0004-single-candidate-authorization.md) | Accepted; recovery-selection detail superseded in part by ADR-0010/0013 | 一个Authorization仍只绑定一个具体Proposal；definitive failure后由Agent恢复候选/Proposal，用户重新授权 |
| [0005](0005-modular-monolith.md) | Accepted | Pilot采用模块化单体 |
| [0006](0006-web-first-agent-workspace.md) | Accepted | Web-first Agent Workspace、Durable Case与Action Control Plane分层 |
| [0007](0007-semantic-proposal-compiler-and-decision-kernel.md) | Superseded by ADR-0010 | v15 Semantic Proposal、Restaurant Compiler与确定性Decision Kernel |
| [0008](0008-open-restaurant-criteria-contract.md) | Superseded by ADR-0009 | v16开放Restaurant Criterion Contract；强度语义已替换 |
| [0009](0009-semantic-strength-and-clean-holdout-baseline.md) | Superseded in part by ADR-0029 | v17语义强度、相对语义与可审计的一次性Clean Holdout Baseline |
| [0010](0010-restaurant-agent-loop-action-validation.md) | Superseded in part by ADR-0011 | 单一Restaurant Agent Loop、动作校验与独立Availability |
| [0011](0011-restaurant-agent-loop-control-refinement.md) | Accepted | Agent Action绑定、失败归因、Loop终止与Trajectory因果引用 |
| [0012](0012-migration-and-agent-loop-hardening.md) | Accepted | Migration不可变性、开发State重置、Agent Context与Loop审计收口 |
| [0013](0013-agent-loop-final-hardening.md) | Accepted | 失败后Agent恢复、route taxonomy、Decision Context trajectory与Hybrid E2E门槛 |
| [0014](0014-search-only-results-completion.md) | Superseded in part by ADR-0027; provider identity scope superseded by ADR-0015 | 只读结果证据门槛保持；终态解释已替换 |
| [0015](0015-supported-source-search-evidence.md) | Accepted; Google候选前提与原生路径来源顺序由ADR-0032替代 | 受支持来源的HIGH门店身份与请求对应空位证据，不降低只读结果门槛 |
| [0016](0016-local-eval-browser-profile-lifecycle.md) | Accepted | 本地eval持久profile窄例外，产品隔离与销毁规则保持 |
| [0017](0017-controlled-browser-read-executor.md) | Draft / authorized local-eval implementation | 两来源共享受控浏览器只读执行；模型只提议已观察元素动作 |
| [0018](0018-availability-display-freshness-and-recheck.md) | Accepted | 展示新鲜度与预订前核查分离；以理由受限的只读重查替代永久已检查 |
| [0019](0019-fact-grounded-read-only-recommendations.md) | Accepted | 无预约需求时以门店/地点/类型/营业事实完成只读推荐，空位仍为独立证据 |
| [0020](0020-goal-driven-restaurant-read-path.md) | Accepted | 交付目标决定推荐或空位证据；移除案例注入并限制耗尽来源重试 |
| [0021](0021-cited-source-fact-investigation.md) | Accepted; identity-number detail superseded by ADR-0022 | 命名地点坐标距离与带引用的公开来源事实调查 |
| [0022](0022-current-source-fact-lifecycle-and-identity.md) | Accepted | 当前事实观察、派生判断支持链与跨门店身份边界 |
| [0023](0023-live-read-run-lifecycle.md) | Accepted | Live Web只读任务的可见执行、取消与中断结束 |
| [0024](0024-deterministic-time-and-diagnostic-read-completion.md) | Accepted | 代码物化东京相对时间、当前无slot覆盖旧营业事实，并区分无可靠结果与内部失败 |
| [0025](0025-model-directed-read-investigation.md) | Accepted | 模型调查顺序、统一只读证据评估、有界观察反馈与正常无可靠结果收尾 |
| [0026](0026-concrete-visit-goal-and-reception-semantics.md) | Accepted | 具体到访的Availability语义、动作参数边界与接待方式/库存分离 |
| [0027](0027-continuous-read-only-selection-sessions.md) | Accepted | 结果批次可续接、持久候选池与受限游标补货 |
| [0028](0028-open-ended-result-targets-for-availability.md) | Accepted; default first-batch delivery details superseded in part by ADR-0031/0033 | 开放式查位与推荐共享三家结果目标 |
| [0029](0029-criterion-strength-and-nonblocking-preferences.md) | Accepted | 表达但未标记强制/让步的条件为UNSPECIFIED，并仅以HARD形成证据门槛 |
| [0030](0030-restaurant-category-negative-eligibility.md) | Accepted | 类别/类型排除的受限`UNKNOWN`仅用于资格，不成为已验证负向事实 |
| [0031](0031-default-result-delivery-window.md) | Superseded in part by ADR-0038 (trigger only) | 默认首批在有界交付窗口内展示已有合格短批 |
| [0032](0032-source-native-restaurant-discovery.md) | Accepted; fixed order and discovery modes superseded in part by ADR-0037 | 有界来源原生发现与同源证据门槛；固定来源顺序已替换 |
| [0033](0033-native-source-batch-delivery.md) | Accepted; fixed continuation superseded in part by ADR-0037 | 完成来源批次调查后的合格短批与目标缺口；来源游标已替换 |
| [0034](0034-qualified-read-scope-and-investigation-budget.md) | Accepted | 类别查询范围、同次事实追查与500秒/50调用只读调查上限 |
| [0035](0035-browser-read-network-boundary.md) | Accepted; unknown-GET admission and guarded UI permissions superseded in part by ADR-0036 | Source-owned browser read network admission and isolated contexts |
| [0036](0036-generic-public-read-network-policy.md) | Accepted; implemented and Phase 1 verified | Generic public GET reads, sensitive-request blocking and shared guarded UI permissions |
| [0037](0037-request-driven-discovery-source-packs.md) | Accepted; implemented, Phase2 offline verified | 请求驱动来源计划、Source Pack及通用续查游标；保留Google与证据门槛 |
| [0038](0038-model-call-default-delivery-window.md) | Accepted; C0 offline and recorded-context real-model verified | 剩余共享模型调用≤4且已有合格默认首批时复用交付窗口 |

| [0039](0039-immediate-thirty-minute-window.md) | Accepted | 零偏移现在的30分钟窗口、Gold@7默认与页面营业事实的有界提前结束 |
| [0040](0040-agent-selected-directory-region-entrances.md) | Accepted; 用户批准 2026-10-10 | Agent选择已观察目录地区入口，权威LOCATION、坐标半径兜底与一次换入口；实现/发现探测待独立复核 |
| [0042](0042-agent-planned-discovery-and-search-availability-hints.md) | Accepted; 用户批准 2026-10-17 | Agent有界检索规划与搜索级空位线索；P2-1a离线实施，来源实测与P2-1b待后续 |
| [0043](0043-provisional-directory-entrance-coordinate-check.md) | Accepted | 临时入口、两样本与共享一次纠正；机制已Live验证，例01能力未达成并转已知限制 |

| [0044](0044-recommendation-availability-boundary.md) | Accepted; revision1.1，用户停止点3修正 2026-10-26 | 推荐/查位两个语义锚点、灰区模型判断与 goalBasis 当前消息引用核验；仅提议保存依据，不升 State/TaskDefinition |

| [0046](0046-observed-actions-and-source-quoted-answers.md) | **Accepted；用户2026-10-27批准revision 0.2文本** | 统一观察原则/G2验收/G1简短答案+引文合同；未接入口核心，不改变共享状态/权限 |
| [0047](0047-g3-observed-task-behavior-acceptance.md) | Accepted；用户2026-10-28直接决定 | G3以严格DOM变异与真实任务行为验收，适配器行数仅参考；仅取代0046的行数门槛 |
| [0048](0048-tabelog-calendar-response-evidence.md) | Accepted；独立复核2026-10-28、用户批准 | Tabelog日期状态只取自绑定的数据响应，class仅导航提示，无响应未知；A修订日历基线，B继续其它组 |
| [0049](0049-source-bound-b1-booking-handoff.md) | Accepted, user 2026-10-29. Hint presentation updated by ADR-0050 and prompt scope updated by ADR-0054 | B1 source-bound departure, parallel bilingual cancellation evidence, dated English fee policy and durable USER_REPORTED return feedback |
| [0050](0050-two-line-handoff-presentation.md) | Accepted; user2026-10-29 | 最多两行出发提示：选择项、核对项；取消冲突确认提醒靠近推荐卡片取消规定，B1链接/证据/自报规则不变 |
| [0055](0055-single-container-deployment.md) | Accepted for 3d slice | Cloudflare 单协调容器、Browser Run CDP 和东京 Postgres |
| [0056](0056-pilot-identity-and-read-quota.md) | Accepted for 3d slice | 受邀身份、Postgres 读取配额与内测数据生命周期 |

## 规则

ADR一经Accepted不得静默重写Decision。改变决策时新增ADR，并将旧ADR标记`Superseded by ADR-XXXX`。格式固定为Status、Context、Decision、Consequences、Alternatives considered、Related documents。


Accepted supplement [ADR-0036 G1](0036-tablecheck-reserve-read-supplement.md) admits only the fixed public reservation-entry GET document. [ADR-0039](0039-immediate-thirty-minute-window.md) changes immediate time semantics; neither grants reservation submission rights.

- [ADR-0042显式观察通用列表补充](0042-explicit-observed-general-list-supplement.md)：Accepted，关闭F3-034隐式回退；原ADR正文和历史评价保留。


3b原则/问答合同统一由B维护为ADR-0046（`0046-observed-actions-and-source-quoted-answers.md`，revision0.2文本已于2026-10-27获批Accepted并随G1核心合入main；Agent/Web另批接入）。C的0047重复稿已按用户复核撤除，历史版本由Git保留。

## F3／F6补充

- [ADR-0036脚本类型与预检补充](0036-script-request-types-and-preflight-draft.md)：第1–7条Accepted并离线实施；地点类型关联项未批准，留3f。当前来源reserve永久拒绝不变。

- [ADR-0045收尾时间预留](0045-bounded-read-conclusion-reserve.md)：Accepted1.1，20秒+动作中位数准入、原截止−20秒取消和完整子结果交接已接线；离线结果及Live缺口见实施报告。ADR-0044的批准与revision1.1修正已按用户直接确认整合，见上表。

0047/0048 are reserved by B’s G3 branch. C’s reviewed0048 draft is renumbered0049 by user decision; original draft/report remain historical evidence at6b867b34.

- [ADR-0052 Relative day offsets and current-message date binding](0052-relative-day-offset-and-date-binding.md): Accepted, user-directed Round27; supplements ADR-0024 with bounded DATE offsets and omission/wrong-date protection.
- [ADR-0053 Structured date edits and DATE.raw consistency](0053-structured-date-edit-and-raw-consistency-guard.md): Accepted, user-directed Round28. Replaces ADR-0052’s free-text date inference rules.
- [ADR-0054 Per-departure booking feedback](0054-per-departure-booking-feedback-prompt.md) is Accepted. It replaces ADR-0049's per-Case prompt limit.
