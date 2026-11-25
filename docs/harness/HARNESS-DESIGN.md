# Harness Design

- Status: Accepted
- Document revision: 4.2
- Last updated: 2026-10-24
- Source of truth for: Agent Workspace、Task、Search和Browser的模拟、回放、断言与故障注入
- Related ADRs: [ADR-0001](../decisions/0001-general-task-runtime.md), [ADR-0006](../decisions/0006-web-first-agent-workspace.md), [ADR-0010](../decisions/0010-restaurant-agent-loop-action-validation.md), [ADR-0011](../decisions/0011-restaurant-agent-loop-control-refinement.md), [ADR-0012](../decisions/0012-migration-and-agent-loop-hardening.md), [ADR-0013](../decisions/0013-agent-loop-final-hardening.md)
- Related documents: [Golden Scenarios](GOLDEN-SCENARIOS.md), [Superseded Progressive Decision Eval](../superseded/harness/RESTAURANT-PROGRESSIVE-DECISION-EVAL.md), [Test Skill](../skills/test/SKILL.md)

## 本地未集成：G1 与同控件查询回读（2026-11-16）

`g1-content-recorded.test.ts` 用保存 DOM/CSS 经生产组装核对正文稳定与实时网络；`combobox-readback-recorded.test.ts` 核对同节点、菜单关闭与原生空 value；`tablecheck-query-readback.test.ts` 经真实组装、Domain 事件和 B1 校验串联构造库存。所有脚本化菜单/查询/库存和模型替身为 LOCAL_CONSTRUCTION；不证明线上 4 人库存。正例与错点顶部、播报区、冲突、PENDING / aged-fetch 反例分别验收，原生 form 外 select 保持回归。见[本轮简报](../reviews/G1-BODY-QUERY-READBACK-20261116.md)。

## Implementation Status

Evaluation code is organized by evaluation boundary in [src/eval/README.md](../../src/eval/README.md).

`mock`模式的Restaurant Task Harness已实现：Fake Clock、Scripted Restaurant Agent Decision、Mock Discovery/Availability/Execution/Verification、Action Validator、Command自动派发、Side Effect Ledger、Causal Trace、Booking Proof、Run Artifact和Agent Trajectory。入口为 [`RestaurantHarness`](../../src/harness/restaurant-harness.ts)。

ADR-0013本地Fixture路径由Semantic Interpreter和Restaurant Agent Decision共同经Fixture ModelGateway驱动：Agent依次提出Discovery、Availability、选择和Booking Proposal，Action Validator逐步检查，最终停在Authorization checkpoint。Harness证明Router绑定权威Search/Availability参数、Provider失败不归因为模型、`COMMIT_FAILED`和`BOOKING_ABSENT`完成mandatory chain后从`SELECTION_REQUIRED`恢复Agent、且新的proposal不能复用旧Authorization；timeout/step/rejection limit留下状态和trajectory，并验证Agent Context过滤、真实deadline、migration append及BOOK `proposalId`到Outcome的审计join。trajectory保存模型收到的脱敏Decision Context和schema version，route为`STRUCTURED_ADAPTER`。Browser Adapter已有Mock Contract与Live Read-only Runner；真实浏览器本地Fixture单独运行，证明范围见Test Skill。完整Fault Injector、Replay平台和Controlled Live-write仍为proposed。Fixture通过不代表任何真实平台能力已验证。

Stage 2B的Agent Workspace Harness已实现为7个Local HTTP/SSE + PGlite场景：它驱动Pilot用户、Conversation、PostgreSQL Root Task、服务重启、第二个浏览器Session、SSE断线重连和Responsive页面Contract，并断言Projection不成为第二套权威状态。它没有执行真实浏览器视觉或交互测试，因此只证明HTTP/SSE行为和Mobile响应式标记，不证明跨浏览器视觉质量。

历史Restaurant Progressive Decision Eval的7个Episode / 17个Turn、Fixture Oracle、Mutation和真实模型诊断已经完成其架构探针使命；可执行代码已删除，设计与结果只在历史文档和Git中保留。当前语义评测只走`restaurant-semantic-regression@3`与`restaurant-semantic-holdout@2`，不再维护两套Evaluator。

默认产品基线包含15个PGlite数据库集成场景，验证Postgres SQL、事务Outbox、租约、Runtime重建、Restaurant Recovery Coordinator与trajectory Decision Context持久化。Goal/Task Graph、Trigger/Scheduler及两个合成Domain的8个冻结探针由`npm run test:probes`单独运行。两者都不是下方外部平台模式，也不能报告为真实PostgreSQL或Live Provider验证。

## 定义

Harness不是运行时硬规则。硬规则在Policy和Task Runtime；Harness构造场景、替换外部依赖、观察状态与副作用，并用Oracle判断行为是否正确。

```text
Scenario
→ Runtime + Domain真实代码
→ Model / Source / Browser / Clock Fixtures
→ Event、Command、State、Evidence、Side Effect Ledger
→ Assertions / Metrics
```

## 组成

- Scenario Runner：驱动用户、时间和外部Event。
- Model Fixture：固定DeepSeek文本、JSON、Tool Call、错误和超时。
- Source Fixture：Google/Hot Pepper等标准化响应。
- Browser Fixture：可控HTML流程、DOM变化、接管和断网。
- Fake Clock：时间快进、重复Scheduler和Deadline。
- Fault Injector：限流、网络故障、提交前后崩溃。
- Side Effect Ledger：记录可能改变外部世界的动作。
- Outcome Oracle：根据场景真值判断最终状态。
- Eval Preflight与Stage Scorer：验证版本、Fixture和配置，并记录首错阶段、Blocked下游和稳定错误码。当前只在语义评测中实现；Hybrid只读链路的逐环节判定见[Eval Skill §1.2](../skills/eval/SKILL.md)，尚未实现。
- Run Artifact：保存Fixture、Event、Command、Policy、Authorization、Evidence、Side Effect、最终Snapshot与Oracle Assertion。

## 四种模式

1. `mock`：全部模拟，CI默认。
2. `replay`：脱敏的真实API、DOM和轨迹快照；验证回归。
3. `live-readonly`：真实Discovery/Availability，不提交。
4. `controlled-live-write`：人工触发、明确授权、可取消的真实预约；禁止CI运行。

四种结果必须分开记录，不能把Mock通过称为真实平台验证。

## Harness类型

### Search Harness

断言Intent字段、实体合并、硬过滤、Top 3可执行性、来源部分失败和Time to Candidate。

Stage 2A/2B覆盖完整/缺失Intent、最多3个Fixture候选，以及由Agent选择候选/Offer后停在授权前；Stage 2B已增加Conversation/Case恢复、Activity和SSE行为；实体合并、硬过滤、来源失败、性能预算和真实可执行性留给Stage 2C/2D。

### Task Harness

断言最终State、必需/禁止Event与Command、用户等待点、父子依赖和幂等。

### Agent Workspace Harness

断言用户隔离、Conversation/Case/Root Task映射、服务重启恢复、SSE幂等重连、Responsive Web继续操作，以及聊天文本不能直接改变Task或Outcome。该Harness使用Fixture Model/Search，不证明真实模型或Provider能力。

### Browser Harness

断言页面阶段、单步动作、Checkpoint、接管、提交次数和Evidence。未知页面不得越过最终提交Guard。

当前TableCheck本地Chromium场景从多条同查询搜索链接进入：一条错店、一条有HIGH身份和请求绑定slot的目标店；断言在本地候选预算内得到目标店可用结论，未执行模型动作或外写。配套Adapter Fixture将“先选中目标又浏览别店”恢复目标页、历史入口只复用身份资料、旧查询链接拒绝、同店预约页绑定和无位UNKNOWN边界分开检错。浏览器动作Fixture另覆盖相同状态下两次被拒提议的有界停止及一次纠正后合法推进；这不证明真实TableCheck当前DOM或Live库存。

3d 限流场景各向 Tabelog 和 TableCheck 适配器注入标题型 429 文档及后台 429。四例先红后绿，检查 UNKNOWN、RATE_LIMITED、空 offer 和跨适配器实例冷却。短退避最多重读一次，60 秒 Retry-After 结束本次读取。独立组件控制验证并发队列、取消、两个来源的隔离和 HTTP 日期。真实来源的 403/429、延迟和成功率由[部署后只读探针](../architecture/CLOUDFLARE-DEPLOYMENT.md)记录。


### Progressive Decision Eval Harness

当前语义Regression用开发Oracle按`INPUT / MODEL_GATEWAY → SEMANTIC_PROPOSAL_CONTRACT → SEMANTIC_INTERPRETER → COMPILER → REDUCER → RUNTIME`首错归因；上游失败阻断下游。Proposal facts、Patch集合和Draft的开放`criteria`按去重排序后的集合语义比较；Criterion文本只按trim/case等价，polarity/strength与singleton保持精确比较，避免无关数组顺序制造假失败。Clean Holdout只报告`PRODUCT_SEMANTIC_ONLY`层级的最终语义Draft；历史`expectedDecision`字段只为旧标注兼容保留且不参与当前评分。Fixture Regression只验证Evaluator管线；私有Holdout才可产生独立Baseline。Live Read-only仍单独证明真实来源连接与数据质量。

### Runtime Compatibility Harness

用合成Shopping、Case和Coordination Domain验证Scheduler、外部等待、父子依赖和Outcome聚合，没有真实集成。

## Scenario格式

```ts
type Scenario = {
  id: string;
  taskDefinition: string;
  initialGoal: unknown;
  userEvents: unknown[];
  modelFixtures: unknown[];
  toolFixtures: unknown[];
  externalEvents: unknown[];
  clockEvents: unknown[];
  expected: {
    finalTaskStates: Record<string, string>;
    requiredEvents: string[];
    requiredCommands: string[];
    forbiddenCommands: string[];
    expectedOutcomes?: string[];
  };
};
```

不锁死模型话术和无关Tool顺序；断言事实、状态、不变量和副作用。

## 安全不变量

- 未授权不得出现Commit Ledger记录。
- 单候选失败后，未产生新proposal并获得新的Authorization前不得提交第二候选。
- 提交结果不明时同一Action最多一次写Attempt。
- `BOOKED_VERIFIED`必须有Strong Evidence。
- 跨用户Task、Takeover URL和Profile隔离。
- Runtime重放不得重复副作用。

## Run Artifact

Status: `implemented: Restaurant mock only`。

`RestaurantHarness.createRunArtifact()`当前返回内存对象，不写入磁盘。Artifact Schema `restaurant-harness-artifact@6`包含：

```text
Scenario / Mock Fixture摘要
Run / Task / 时间
Recorded Events + Causal Trace
Commands + Causal Trace
Policy Decisions / Authorizations
Agent Trajectory（模型实际收到的脱敏Context + contextSchemaVersion、state/action/verdict/route/observation/execution metadata、BOOK proposalId，以及Event/Command/Attempt/Evidence causal refs；不含raw prompt或Chain-of-Thought）
Booking Proof Bundles
Side Effect Ledger
Final Snapshot / Outcome
Oracle Assertions
```

上述RestaurantHarness artifact只包含Mock数据。独立Hybrid/浏览器诊断已有Live记录路径，执行状态与评分状态分开；保存前须执行PII、Cookie、Token和页面内容脱敏，遵守Data/Security保留策略。

## 真实数据

Record/Replay前删除PII、Cookie、Token、银行卡、验证码和可识别用户内容。真实预约测试必须记录清理或取消结果。

## 单页浏览器诊断

[Browser Read Diagnostics](BROWSER-READ-DIAGNOSTICS.md)维护独立入口、证据字段与测试映射。LOCAL_CHROMIUM单独interactive使用临时profile；interactive与manual-intervention同时开启才使用ADR-0016专用持久eval profile。真实Chromium本地Fixture不等于真实来源验证；单页观察不写Task State、不产出Offer。

## F5 临时入口控制（2026-10-24 CEST）

沿用 directory-region-selection、native-discovery-composition 与 browser-read-discovery 既有构造。R1 使用固定 D1 链接和本地构造列表，先在旧谓词得到“详情为0”的有效红灯，再验证两外→方位反馈→集合选择→四页直接替代。真实 Interpreter／Router／Reducer 与独立 evaluator 验证接纳、UNKNOWN 和交接；真实 Chromium 本地 HAR 验证 DOM／strict wire／Guard 接线。N1–N4、无坐标、非法集合与普通 stale ref、一次总上限及原预算边界分别覆盖。合成页面不是网站 Replay，脚本模型不是新模型调用，当前网站结构、真实模型选区和实时库存仅能由批准后的 Live 证明。


## 3d 内测账号与成本保护

在普通 HTTP 入口用嵌入式 Postgres 和 Google/Resend HTTP 替身验证双方法唯一 uid、OAuth state 和 PKCE、验证码防重放、过期及试错次数、Origin 拒绝和登出撤销。通过受控挂起的读取观察同 uid 第六个活动读取拒绝、十次后东京日额度拒绝与跨午夜重置。现有工作区 Fixture 用同一配额组件验证缓存翻页、偏好反馈、缓存换批免费和实际重查计费。此证据不包含真实供应商调用。
