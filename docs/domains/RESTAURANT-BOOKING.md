# Restaurant Booking Domain

- Status: Accepted
- Document revision: 4.1
- Last updated: 2026-12-18
- Source of truth for: 餐厅读取、候选资格、预约准备与安全边界
- Related ADRs: [ADR 索引](../decisions/README.md) · [ADR-0044](../decisions/0044-recommendation-availability-boundary.md) · [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md)
- Related documents: [MVP PRD](../product/MVP-PRD.md) · [User Flows](../product/USER-FLOWS.md) · [Capability Matrix](../integrations/CAPABILITY-MATRIX.md)
- Evidence status: 产品及验证范围分别以 [STATUS](../STATUS.md) 和[验收记录](../history/TEST-LOG.md)为准。

[改写前完整领域规范与演变](../superseded/domains/RESTAURANT-BOOKING-ARCHIVE-20261202.md)

## 意图、目标与条件

- `RECOMMENDATION` 完成当前要求下的合格推荐，证据不足可追查事实。明确订位或空位措辞，或具备 ADR 规定明确到访时段的请求，进入 `AVAILABILITY`。后者需实际同店库存证据。缺必要日期、时段、人数或地点时依合同澄清。具名店的地点例外、来源身份和用户选择不能扩展到模糊同名分店。 [ADR-0044](../decisions/0044-recommendation-availability-boundary.md) · [请求合同](../../src/domains/restaurant/contracts.ts)
- `HARD` 是资格条件。 `SOFT` 与 `UNSPECIFIED` 可影响排序，保持原比较方向、限制数值与限定词。不得扩大、丢弃或把普通偏好解释为用户已放弃的硬要求。 [ADR-0029](../decisions/0029-criterion-strength-and-nonblocking-preferences.md)
- 正向非价格 HARD 可由当前请求内已确认同店的商户菜单、官网或来源介绍中的原文，或受认可的来源类别支持。可接受的角色取自代码有权使用的字段或可观察结构。模型的正向判断须依赖仍有效的原始证据。不用用户评论、模型自评、附近其他分店和无来源价格推断充当证据。负向与价格条件保留自己的准入规则。 [条件证据](../../src/domains/restaurant/condition-states.ts) · [当前来源准入](../../src/domains/restaurant/read-grounding.ts)

- 用户只给城市、没有坐标或指定距离且未指定分店时，只有地名和来源行政名称、层级一致且能确认所属都道府县，才按行政区检索。后续列表和详情同样要求同店坐标和对应层级的结构化地址，代表点距离及地图视窗都不能证明归属。商圈、车站、附近、定位和明确距离继续按半径核验。

## 东京时间、调查预算与交付

- 业务日期、到访时段和相对日期按 `Asia/Tokyo`。核对权威参考时刻、当前消息证据和结构化编辑。DATE.raw 与其他字段冲突按 Accepted ADR 处理。不得把未来日期、背景行程或已废弃草稿推定为现在的到访时间。 [ADR-0052](../decisions/0052-relative-day-offset-and-date-binding.md) · [ADR-0053](../decisions/0053-structured-date-edit-and-raw-consistency-guard.md)
- 合同中的“现在”使用原参考时刻起 30 分钟窗口。跨东京午夜无法完整表示时澄清。延长或改查下一窗口需用户确认。 [ADR-0039](../decisions/0039-immediate-thirty-minute-window.md)
- 开放查找默认目标是三家，用户明确的结果数按当次可表达规则执行。具名门店或来源受限诚实结束。少于目标的合格结果可以形成短批，未查范围保持未知。无结果也不声称周边没有该类门店。 [ADR-0028](../decisions/0028-open-ended-result-targets-for-availability.md)
- 调查从语义开始共用累计预算和截止。按动作估时复核准入并保留 20 秒收尾。取消只接受已完整完成且合格的子结果，较晚返回的旧读取不能覆写。 [ADR-0045](../decisions/0045-bounded-read-conclusion-reserve.md) · [预算实现](../../src/application/live-read-investigation-budget.ts)

## 身份、Evidence 与持久 State

- 和展示绑定的是具体分店及本次请求。同店身份、日期、时段、人数、约束与新鲜度独立核对。 `UNKNOWN`、`SOURCE_UNSUPPORTED` 与来源证实不可订分别处理。
- Tabelog 日期和时段由绑定的审核响应证明。DOM 类名仅可提示观察。G1 引文来自已验证同店页面，且保留来源和观察时间。刷新或跨轮复用仍遵守各自证据范围。 [ADR-0046](../decisions/0046-observed-actions-and-source-quoted-answers.md) · [ADR-0048](../decisions/0048-tabelog-calendar-response-evidence.md)
- 运行时持有权威 State。Reducer 处理 Event，Web 和 Agent 分别接收投影，推测不得写入权威现实状态。Current State、Event 和版本以 [TaskDefinition](../../src/domains/restaurant/task-definition.ts) 及 [TypeScript 合同](../../src/domains/restaurant/contracts.ts) 为准。持久化和旧 Event 回放见 [接口与版本](../architecture/INTERFACES-AND-SCHEMAS.md#版本规则)。

## B1：由用户在来源自行操作

- B1 链接投射按阶段核验候选资格。`PRESENT_RESULTS` 仅限 `presentedCandidateIds`，其余阶段仅限 `readyCandidateIds`。`selectedCandidateId` 不能绕过这项核验。合格但尚未选中的门店也可以已有 B1 链接。准备和出发分别校验同店绑定、有效时段、访问路径、来源链接、日期、人数与时效。
- 用户明确选店才触发该店同渠道的取消与信用卡条款读取。Agent 自选不触发。展示适用条款及不同来源的冲突，证据不足时保留未知。
- 用户主动离站，在来源网站自行提交。Keenway 当前只做到准备、交接和回访记录，能力边界截至用户自行操作。出发记录和可选 `USER_REPORTED` 反馈均不构成已订成。真实外部副作用仍要求 Policy、有效 Authorization、幂等和独立 Verifier。 [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md) · [ADR-0054](../decisions/0054-per-departure-booking-feedback-prompt.md) · [Policy](../architecture/POLICY-EXECUTION-VERIFICATION.md)

## 过敏与特殊要求

本节是候选状态、特殊要求和预约前披露的产品安全规则。过敏、宗教限制、无障碍和儿童需求属于特殊要求。普通口味保留原偏好强度。初步推荐允许从已有核心信息开始，保留清晰的补充入口。用户明确声明严重过敏或其他安全关键条件后，作为 HARD 处理，不能为凑数或多样性放宽。

| 来源或结果 | 允许的用户表述 |
| --- | --- |
| 来源未提供相关信息 | 说明未知，须自行向餐厅确认。有严重限制时不能归入已满足候选。 |
| 来源说明可提出请求或有处理流程 | 如实展示来源、观察时间和适用范围。仅作为明确待确认的备选，仍需核对本次限制。 |
| 餐厅或平台给出确切回执 | 只在回执明确接受本次特殊要求时标记接受。一般预订受理、填写备注或已提交请求均保持待确认。 |
| 来源明确不支持本次限制 | 排除该候选。 |

来源原话或已提交请求不能包装为已满足、无交叉污染或医疗保证。保持与用户声明、分店、本次日期时段及相关事实绑定。当前 B1 由用户自行联系或在来源披露，Keenway 不发送这些信息。

### 预约前的过敏披露 Consent Card

未来如获授权实现代提交，预约前必须单独显示 Consent Card。列明餐厅、日期时间、人数、Booking Mode、拟披露的最小信息及仍待餐厅确认的事实。允许用户修正说明。只有用户显式授权向该店披露并提交本次预约或请求，才可创建一次性 Authorization。拒绝披露时停止该候选的提交路径，不能隐去 HARD 后继续。发送后仍须独立确认是否被餐厅接受。此边界不授予当前 Pilot 外部写能力。
