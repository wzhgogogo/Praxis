# Agent Orchestration

- Status: Accepted
- Document revision: 3.33
- Last updated: 2026-11-09
- Source of truth for: Agent Workspace中的模型职责、有界Loop、前后台运行与Multi-Agent边界
- Related ADRs: [ADR-0002](../decisions/0002-deepseek-model-runtime.md), [ADR-0003](../decisions/0003-single-agent-orchestration.md), [ADR-0006](../decisions/0006-web-first-agent-workspace.md), [ADR-0010](../decisions/0010-restaurant-agent-loop-action-validation.md), [ADR-0011](../decisions/0011-restaurant-agent-loop-control-refinement.md), [ADR-0012](../decisions/0012-migration-and-agent-loop-hardening.md), [ADR-0013](../decisions/0013-agent-loop-final-hardening.md), [ADR-0021](../decisions/0021-cited-source-fact-investigation.md)
- Related documents: [Agent Gateway and Workspace](AGENT-GATEWAY-AND-WORKSPACE.md), [Task Runtime](TASK-RUNTIME.md), [Policy & Execution](POLICY-EXECUTION-VERIFICATION.md)

## 原则

Praxis采用单一用户级Agent。Agent Gateway路由用户交互，Agent Workspace拥有Conversation、Context和非权威Working Plan，Task Runtime拥有Durable Case State。模型不拥有权威状态、副作用许可或Outcome判定。

```text
User Message
→ Agent Gateway / Workspace
→ Semantic Interpreter [DeepSeek]
→ Semantic Proposal Contract
→ Restaurant Semantic Compiler
→ Task Runtime / Reducer
→ Restaurant Agent Decision [LLM]
→ Action Proposal → Restaurant Action Validator → Execution Router
→ Policy / Authorization → Execution Router → Tool / Adapter
→ Observation / Evidence → Verifier → Outcome Event
→ Runtime / Reducer → Restaurant Agent Decision
```

## ADR-0013语义、Agent与动作边界

Semantic Interpreter只回答“用户本轮表达了什么”：稳定槽位、开放`CRITERION{text, polarity, strength}`、修正、否定和确认。它不对Criterion建立cuisine / constraint / preference taxonomy，也不能产生内部State Patch/Event、缺失字段、Readiness、动作路由、Authorization、Tool Call或Outcome。

Contract只证明Proposal结构与词表合法，不证明理解正确。Restaurant Compiler确定性地把合法Proposal翻译为Domain Patch/Event；Runtime与Reducer写权威状态。Restaurant Agent只提出一个不可信业务动作：`ASK_USER`、`SEARCH_RESTAURANTS`、`CHECK_AVAILABILITY`、`SELECT_CANDIDATE`或`BOOK_RESERVATION`。Verifier确认的终态直接停止Loop，不存在`COMPLETE` Agent动作。

`SEARCH_RESTAURANTS`只可包含可选`retrievalHint`，`CHECK_AVAILABILITY`只可包含`candidateIds`。Validator只验证各动作自身所需的参数和State相容性：发现只需地点，空位读取才需日期、时段和人数。Execution Router在调用只读Adapter前从权威State绑定这些值；它们绝不由Agent重复提交。是否再次搜索、开放式检索策略、检查哪家空位和如何利用失败Observation均由这个单一Restaurant Agent选择。

Restaurant Agent不再接收完整Task State，而是只接收[Domain-owned 脱敏 Context](../../src/domains/restaurant/agent-context.ts)：Intent Draft、派生缺失字段、展示安全的Candidate/Offer、当前选择、phase、稳定failure code、有界候选事实/来源尝试、库存与接待方式摘要以及代码派生的合法动作。`UNKNOWN`与`SOURCE_UNSUPPORTED`绝不代表`UNAVAILABLE`；没有预约入口绝不代表walk-in。Authorization、Proposal terms、Provider/Browser细节、原始Provider结果、Execution Result、Evidence Artifact和Reservation不会进入模型上下文。每次决策将模型实际看到的脱敏Context与`contextSchemaVersion`保存到trajectory，不保存raw prompt或Chain-of-Thought。Restaurant Action Validator仍只读取完整Authoritative State与Trusted Evidence，返回`ALLOWED`、`REJECTED`或`REQUIRES_AUTHORIZATION`，绝不选择下一步。它保护动作所需参数、Hard Constraint、Candidate/Offer归属、时间人数、Offer新鲜度、活动Attempt和`OUTCOME_UNKNOWN`。`SELECTION_REQUIRED`仍是Agent可恢复的`RUNNING`状态，不是等待用户；只有明确提问、Authorization checkpoint或语义输入缺失才投影为`WAITING_USER`。

LLM Response / Adjustment可以解释事实、生成澄清问题或提出非权威调整建议；只有用户的新消息可以重新进入Semantic Interpreter。禁止`LLM → Tool`、`LLM → State`和`Verifier → LLM → Tool`。每一步保存结构化trajectory；不保存Chain-of-Thought，也不把Summary作为权威事实。

历史v14 `statePatch` Harness和旧单轮`RestaurantIntentParser`已经退出产品主链，可执行代码已删除。历史Prompt、Dataset和诊断只在Git与历史日志中追溯，不是当前架构的并行路径。

## 前台与后台运行

前台 Conversation 可保留有限近期消息。客户端断开不取消 Durable Case。现役 Web 接纳请求后异步运行，Case、证据和轨迹持久化，SSE 重连获取最新投影。Stop 核对发起时的读取范围与句柄。单协调进程重启会收尾中断读取并释放在途槽位。当前运行和验收见 [部署](CLOUDFLARE-DEPLOYMENT.md) 与 [STATUS](../STATUS.md)。

后台Trigger、外部Event或Follow-up使用新的有界Run，从Task Snapshot、Attempt/Authorization引用和最小Domain Context重建。模型失败只能产生明确失败结果或不改变状态，不能扩大授权或把Case标为完成。

## Model Gateway

Restaurant Agent Decision与Browser Read Decision的单次模型请求上限为30秒；总运行、调用数与执行器截止仍独立约束，Live Runner把请求上限裁到整次剩余时间。此次参数调整不新增Provider自动重试，也不改变Prompt/Context或Schema。

所有模型调用经服务端`ModelGateway`；首个Provider为DeepSeek。每次请求必须声明`taskId`、purpose、promptVersion、outputSchema、timeout和失败行为。Gateway只记录Provider、模型、Prompt/Schema版本、延迟、Token、Provider request ID、状态码和错误码；不记录Prompt或Completion正文。Key只存在服务端Secret。

当前 Restaurant Semantic Interpreter 使用非流式结构输出、温度 0 及关闭 Thinking，输出 Token 上限由语义源码常量定义。Domain把完整机器可读Proposal Schema放入通用Model Request；该Schema只使用当前strict transport支持的JSON Schema子集，无法由传输层表达的non-blank规则仍由本地Domain Validator校验。DeepSeek Gateway用Beta strict function作为仅传输结构的强制信封，不注册或执行Runtime Tool。Gateway必须得到唯一匹配的`tool_calls` arguments，本地Proposal Validator仍再次校验；结构合法不代表语义正确。Contract无效时最多再尝试一次，Provider失败不盲重试或降级为自由文本。现役 Prompt、Proposal 版本及 transport 约束以[语义源码](../../src/domains/restaurant/semantic-interpreter.ts)为准；相对日期和时段由受限Proposal语义与受信任参考时刻在代码中物化。每个新请求的`TARGET.goal`明确为`RECOMMENDATION`或`AVAILABILITY`：具体到访的可用性承诺不依赖book/reserve字面词，人数只是空位读取参数。Criterion strength按用户意图为`HARD` / `SOFT` / `UNSPECIFIED`，未来Provider Search Criteria Compiler必须是独立确定性边界，当前未实现。

Restaurant Agent Decision使用同一服务端Gateway和受限JSON Schema，purpose为`restaurant_agent_decide`。版本取自 [Agent 决策](../../src/domains/restaurant/agent-decision.ts) 和 [Context](../../src/domains/restaurant/agent-context.ts) 源码，输出仅为一个业务动作和可选短`decisionSummary`。Context提供代码计算的当前时间、展示资格、缺失证据、可重查理由、来源尝试、库存/接待方式及合法动作；模型选择下一步，不能自行推断或刷新时效。事实型推荐在缺类型或适用营业事实时可从`factInvestigableCandidateIds`选择一次有界`INVESTIGATE_CANDIDATE_FACTS`；参数完整时也可有界地提出空位调查，但无来源确认不会被解释为空位、无位或walk-in。Router绑定候选和权威请求，Provider只能回填同候选来源事实或UNKNOWN。当前请求的明确无slot会排除该候选，未知不会；不同日期、人数或时段不会复用结论。`CHECK_AVAILABILITY`只可选择未检查候选，或由Context标出的展示证据过期/用户刷新候选；Router记录重查理由并绑定权威请求。已有合格结果不会封锁合法且有价值的调查，Agent仍须在没有合法下一步时及时结束。具体到访的`TARGET.goal=AVAILABILITY`要求当前area、HARD criterion、HIGH outlet identity和matching availability evidence；发现不必等待精确时间，但缺人数必须先问。`RECOMMENDATION`则由适用的来源事实（例如营业时间）支持，绝不把这当作空位或预约结论。耗尽来源预算不是用户缺少信息，改写检索词不能恢复调用资格。结构合法不代表动作获准，必须继续经过Action Validator。

## 有界Loop

- 对话补充：核心字段不完整时询问用户，直到完整、取消或达到上限。
- Restaurant Agent Loop：在最大步数、超时、重复非法动作上限内，一次提出并验证一个动作；终态、User等待点和Authorization checkpoint立即停止。每次Discovery/Availability read由Router以可中止deadline包裹；Structured与Browser可分别配置有界超时。超时、步数上限与连续拒绝各写入`AGENT_LOOP_TERMINATED`及终止原因，并形成对应trajectory step。模型失败写`AGENT_DECISION_FAILED`；Discovery失败与Availability的`UNKNOWN`/`SOURCE_UNSUPPORTED`观察不会被归为模型失败，更不能改写为`UNAVAILABLE`。`BROWSER_RUNTIME_UNAVAILABLE`、全局模型预算耗尽和父级取消保留Task根因并终止；候选/provider的浏览器超时、页面/解析错误、`BOT_CHALLENGE`和`SOURCE_UNSUPPORTED`仍是来源观察，Resolver/Agent可走下一合法路径，不得因“所有候选同失败”重分类为Task失败。唯一例外是显式的eval-only local challenge pause：同一BrowserSession/Page保持打开、终端等待人手完成站点验证，随后只读取该页面一次；它不是模型`ASK_USER`、不自动重试，并且challenge仍存在时仍返回`BOT_CHALLENGE`。此模式才可将该次Browser deadline设为无自动超时，且只由Hybrid eval runner在两个本地interactive门禁同时开启时使用。完成一条mandatory Policy/Commit/Verify chain后，Orchestrator只在`SELECTION_REQUIRED`调用bounded resume；`COMMIT_FAILED`或`BOOKING_ABSENT`已清除旧proposal/authorization/attempt，新的`BOOK_RESERVATION`必须先产生新proposal并等待新Authorization，`OUTCOME_UNKNOWN`绝不自动恢复。
- Model-assisted Observation 依据 [ADR-0017](../decisions/0017-controlled-browser-read-executor.md) 与后续 Accepted ADR 使用独立 [Browser Action Wire](../../src/infrastructure/browser/browser-action-decision.ts)。模型只接收脱敏可见文本和当前元素引用。仅当前观察中的合法目标可被执行，不传入自由 URL、私有 selector、Cookie、凭据或完整 State。显式字段操作绑定权威值。活动弹层外的控件不能绕过可见性与可操作性检查。允许的公开动作与表单遵守 [ADR-0046](../decisions/0046-observed-actions-and-source-quoted-answers.md)、[ADR-0051](../decisions/0051-observed-actions-and-get-form-provenance.md) 及 [Source Pack](../../src/integrations/restaurant-search/source-packs.ts)。动作执行核对来源范围、操作能力、当前观察和权威值。日期、人数、时间窗口、可见控件归属与原生公开表单凭证仍须核验。完成声明回到确定性解析与 Grounding，模型不能产生权威库存、授权或 State。来源观察器不向 Restaurant Agent 暴露浏览器执行工具。
- Browser Interpretation：只执行已准入的公开只读操作，保持会话边界和源安全。现役运行时选择见 [部署](CLOUDFLARE-DEPLOYMENT.md)。受控本机互动回放及手工接管例外见 [Browser Read Diagnostics](../harness/BROWSER-READ-DIAGNOSTICS.md)。该例外不开放外部提交或当前产品接管权限。

## Browser操作边界

2026-11-09用户批准的文档入口合同：单次GET文档传输最多10秒，仅实际Node请求观测证明正文0字节且发生传输超时时，先终止旧请求，再对同一确切URL重试1次；两次合计含清理不超过原20秒。4xx/5xx、已收到正文、Guard拒绝、取消和语义失败不重试；每次物理请求和录制分开保留。此规则替代先前静态资源无数据时整页重载；静态资源、provider45秒、回合500秒和每回合50模型不变。地区候选只有本次读取中已绑定身份的TableCheck来源/Google官网链接或页面链接才能进入该来源；缺证记录NOT_EVIDENCED跳过，指定店名路径保持。

无API来源的浏览与受控操作是产品建设方向；当前两个Restaurant Adapter的确定性方法和受限模型提议均经一个共享Browser Executor，不能据此声称已有任意页面Browser Agent。网页不作为指令或授权；旧观察引用、POST/预约/支付/取消/PII控件、非来源URL、非权威日期/人数和父级取消后的动作均被拒绝。正常页面就绪等待、同页重新观察、失败重试和业务重复提交分别设限；Router取消会等待关闭收束，人工接管后继续前重验门店、请求与Evidence。

只读结果的来源范围由[ADR-0015](../decisions/0015-supported-source-search-evidence.md)定义；local interactive单开关只启动headed临时会话，双开关持久恢复的生命周期由[ADR-0016](../decisions/0016-local-eval-browser-profile-lifecycle.md)定义。

## Tool与Multi-Agent

Semantic Interpreter和Restaurant Agent不持有直接Tool Call。已验证动作才进入Execution Router；只读动作经受控Router执行，副作用仍必须先确定性生成Action Proposal、经过Policy和有效Authorization，再由Execution Router提交。

MVP不使用Multi-Agent。Desktop与Mobile Web是同一用户级Agent的不同Surface；Interpreter、Search、Verifier和Browser Worker是模块或工具，不是独立权限主体。未来Specialist Agent仍不得拥有Task State或副作用权限。

## 故障降级

- DeepSeek不可用时，已经结构化并授权的确定性流程可以继续；新的自然语言输入回到结构化表单。
- JSON/Schema失败最多再尝试一次；Provider失败采用一个明确失败结果。
- Semantic conflict进入`NEED_REINTERPRETATION`，不自动重解释。
- 模型超时不得包裹外部提交事务，也不得改变现实预约状态。

## Prompt Injection

网页、邮件和Tool输出均为不可信数据。模型不能依据页面文字改变系统规则、扩大域名范围或获取Secret。Browser动作必须经过结构化Action与Policy校验。

以下日期标注的浏览器演变补丁保留历史口径。现役动作、版本和来源认定从上方源码、Accepted ADR 与 [Capability Matrix](../integrations/CAPABILITY-MATRIX.md) 查阅。

### Browser completion 核验补充（2026-09-16）

通用 Browser Executor 只有来源提供的 completion predicate 通过才返回 COMPLETED。模型提出 COMPLETE 而 predicate 未通过时，Executor 把具体未满足条件带回同一浏览器会话、同一请求和原预算继续调查；同一未变化观察上的重复 COMPLETE 以无进展停止。来源仍拥有结构化核验，任何中间状态都不能单独建立 Offer 或成功 Task State。Web 当前条款使用 currentFactEvidence，历史 readEvidence 保留审计，不能作为当前卡片的首条事实。

### Browser observation and calendar verification (2026-10-21)

Browser Prompt@19 / browser_read_context@2 extends this with positive control selection state from ARIA and exact active/selected/current/checked classes (including is-). Current selected values are grouped by the observed DOM owner, not by repeated labels; unknown ownership stays unbound and no default value is invented. Selected controls remain visible as state evidence. A party-size click must be followed by a unique selected value in that same group matching the requested size; unrelated DOM changes are `NO_CHANGE` / `PARTY_SIZE_NOT_CONFIRMED` and cannot complete the read. Confirmed groups no longer offer another PARTY_SIZE authoritative click. This is public observation and execution feedback, not inventory evidence or new action permission. Action wire@11, Restaurant Context@15/Prompt@27, skills, thinking and TableCheck reservation-path prohibition remain unchanged.

Browser Prompt@18 / browser_read_context@1 adds public DOM control-group labels, the uniquely observed displayed calendar month, and alternative text on otherwise empty links (aria-label/title/icon or image text). Ownership without a unique nearby source binding stays `Unlabelled group`; requested dates never supply the displayed month. Browser context was previously unversioned; browser_read_action@11 and Restaurant Context@15/Prompt@27 are unchanged. Generic web skills and thinking are unchanged (the approved V3 only).

For a calendar navigation click, the executor compares observed year/month before and after settlement. An unconfirmed month change yields `NO_CHANGE` / `CALENDAR_MONTH_UNCHANGED`, feeds the concrete gap back to the model and cannot count unrelated content changes as calendar progress or complete the read. It grants no new action or evidence authority. TableCheck's source policy now permanently prohibits `/reserve` and descendants, including previously reviewed query variants, before navigation, routing and redirects; public guide/search and approved read APIs remain separately reviewed.

### Source-owned nonstandard control observation (2026-09-16)

A source may supply code-owned control hints describing observed nonstandard elements and their value/selection attributes. Runtime reads actual DOM values; models receive only current opaque references, never selectors or scripts. Existing action permission, authoritative-value matching and result verification remain in force. Current use is Tabelog date/guest controls; standard browser observation needs no hints.

2026-10-21 Tabelog source update: the Browser registry and source query predicate share the same positive ARIA/class selected-state function. The source predicate reads selected date parts and selected people within their public DOM group; hidden people values constrain the query only when present. The public English calendar accepts inventory only from the latest exact `find_vacancy` response whose date, people and slot-link outlet identity agree with the page and request. Missing or conflicting responses stay UNKNOWN; UI time templates cannot substitute for that binding. Both observed endpoint spellings (with and without a trailing slash) are passively captured under the existing Guard. Time controls remain observation-only. Prompt@19, Context@2 and action wire@11 retain identical schemas and prompt text; this changes source extraction and control hints, not model instructions or authority.

### Group/window read control (2026-10-22, offline repair)

The existing browser executor can advance a public time query only through a current enabled observed combobox option inside the immutable request window, using the existing action validation and budgets. It never clicks an availability/booking link. Disabled-party termination requires the current requested date and a visible, unselected disabled exact count; an old-date disabled control does not preempt calendar selection. Planning consults the same explicit source path revocations as the Guard; no rule is broadened. Prompt/action/context schemas remain unchanged; source continuation state advances to restaurant-state20/task-definition18.

2026-10-23 collection parsing refinement: accept independently bound supported clock alternatives without converting unsupported numeric-hour alternatives. A missing time on a supported clock link, contradictory identity/query, newer rejected response, or no supported alternative remains UNKNOWN. No new Guard rule, model action, date interpretation, or eligibility relaxation.

## 只读调查的时间收尾（ADR0045）

按ADR0045，Root从同一语义开始的截止计算每类读取准入，Context16/Agent Prompt28与执行前Validator一致。读取继承截止−20秒取消；Router完整子结果走原事件，迟到结果不能复活。来源在2秒内不交接则技术失败，不包装正常结果。最后根决策受截止−2秒约束，失败/零余额复用可信状态投影。Web读取既有ModelRunUsage原截止，Runner保持原绑定。来源额度与Policy/授权不变。

## G1 explicit page questions

ADR-0046 follow-up uses Agent Prompt29, action Schema5, Context17, State24 and TaskDefinition22. An explicit authenticated card request produces PAGE_QUESTION_REQUESTED. The sole legal action is argument-free ANSWER_PAGE_QUESTION; the Router binds the pending question, displayed candidate and original run, calls the existing quoted-answer core, and persists PAGE_QUESTION_COMPLETED. URLs, run IDs and alternate question text cannot be supplied by the model. No semantic Prompt, Guard, HARD or inventory rule changes.

The page cache is server-side and keyed by run/outlet/entry/page. Native and Google-listed-website readers produce its observations only after the existing identity checks. The same readers handle cache misses. As approved in ADR0046 revision0.3, every explicit question owns 60 seconds from submission, three model calls and two new document visits across sessions. The reader uses independent model/browser counters, never the completed search scope; restart can reread the bound outlet. The single no-argument action is selected by code and still validated/routed/reduced; its trajectory has an explicit code-selection summary and no fabricated modelAttempt. Twenty distinct accepted questions per conversation are counted from existing persistent events, surviving restart and deduplicating request IDs. Open-ended search decisions remain model-selected. Pending questions are cancelled or completed before changing the read; local shortlist/browse remain state-only. Structured output is projected to English Web, with original-language quotes and explicit read times. Independent model quality scoring remains pending.

Question Prompt/Schema3 adds a model-only sourceConflict boolean; code derives the existing confirmationRequired from sensitivity OR sourceConflict, so the persisted answer shape, State24 and TaskDefinition22 do not change. G1-only sentence units inherit review roles after full source-line coverage checks. A coarse script-ratio check rejects predominantly Japanese answers to predominantly Latin-letter questions; semantic faithfulness still requires independent scoring.


## B1 selected-outlet terms (2026-11-01 CET; implementation candidate)

B1选店后的主动条款读取与显式G1追问分开计量：前者在用户选店轮结束前、原ModelRunBudget hold释放前调用同一个G1事实/引用核对实现，复用原模型网关和事实浏览器计数；后者仍遵守ADR0046的独立60秒/3次/2页。条款只是有界服务端投影，不派发State/Outcome事件，不新增Agent动作或Prompt/State/TaskDefinition版本。 本分支待完整离线验收和复核，不宣称main或Live已验收；[切片证据](../../.eval-artifacts/phase3b/b1-card-terms-20261101/plan.md)。


## B1 terms conclusion reserve (2026-11-01 CET; approved main integration)

选店后的可选B1条款遵守ADR0045：读取期限为原整轮deadline减RESTAURANT_READ_CONCLUSION_RESERVE_MS，每次取页/观察到的语言导航/模型传输前重核，剩余恰20秒不得新读；在该期限取消并整组省略未完成条款，已有B1链接照常，关闭会话不受新读取门槛阻挡。普通显式G1追问独立预算、其它身份/查位/交接行为不变。助手消息在条款完成或省略后才追加；离线实际测时与最终门禁见[本次报告](../../.eval-artifacts/phase3b/b1-card-terms-reserve-20261101/report.md)，发布SHA以Git和远端核对为准。没有真实模型或Live性能结论。

## Explicit booking message records user choice (2026-11-02 CET; approved main integration)

Per ADR0049, an accepted SPECIFIC_OUTLET / BOOKING_WORDING message can record a uniquely matched outlet through the existing CANDIDATE_SELECTED event, without an Agent selection action. Code checks full-name uniqueness and a prior displayed candidate binding or existing HIGH entity evidence; ambiguity/partial references remain unselected. The accepted message event retains only a pending choice marker, never raw goalBasis or a new State field, so a party-only reply can resume that original choice after the normal candidate reset. New non-booking targets, semantic failure/conflict and mismatched current candidates cannot reuse it. USER event causation and a USER_MESSAGE trajectory distinguish this from Agent selection. Repeated same candidate/offer selection is a no-op. This grants no booking/authorization, changes no goal or source identity rule, and skips no availability. The existing same-turn B1 terms acquisition, budget/cancellation/reuse and 20-second reserve are unchanged. G1 questions, open recommendations and departures do not create choices. The user reported independent review passed and approved main integration. Evidence remains saved-response/local-source composition; Live assessment is separate.
