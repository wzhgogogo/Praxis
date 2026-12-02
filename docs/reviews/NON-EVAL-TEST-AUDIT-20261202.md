# Slice 2 非 Eval 测试删减审计

- 状态：Slice 2 离线验收完成，删减候选待审
- 日期：2026-12-02
- 改前基线：`703a00483ee8961ba55ee9fab6b0e994d73ce62e`
- 证据口径：冻结分母、默认入口展开、同入口改前运行、代码与 ADR 交叉核验

本轮的可执行改动为非 Eval Chromium fixture、测试辅助代码，以及默认业务单测唯一例外：`search-continuation-state.test.ts` 的混合第二批搜索用例增强为已有 `UNAVAILABLE` 与同店原始证据同时保留。其他默认业务用例只读审计。本文为待审候选台账，保留项、实际已修改项及估算各自注明。 [Slice 2 原始决策表](SLICE-2-RETIREMENT-REVIEW-20261201.md) · [测试维护合同](../skills/test/SKILL.md#测试维护与退役)

## 实际分母

以下文件数与物理行数使用改前净树。统计 `git ls-files src` 的所有 `.test.ts`，按物理行计入空行和注释，含最后一个未终止的物理行。用 `package.json` 的实际 `npm test` glob、浏览器 runner 的顶层发现及 `tsconfig` 归类。为 117 个默认非 Eval 文件建立用例与入口索引。

| 模块 | 非 Eval 文件 | 物理行 | 默认入口文件 / 行 | 覆盖核查 |
| --- | ---: | ---: | ---: | --- |
| `application` | 18 | 3,048 | 18 / 3,048 | 准备与取消、消息与调用预算、具名门店/日期/预约/B1、实际组装、页面投影。 |
| `core` | 3 | 286 | 3 / 286 | Runtime、策略及执行边界。授权、因果顺序和输出失败属于独立机制。 |
| `domains` | 23 | 3,822 | 23 / 3,822 | 语义、动作合同、状态归约与 evidence grounding。模型 Wire 及 reducer 各保留本层 oracle。 |
| `harness` | 89 | 14,248 | 9 / 1,943 | 路由/执行/调度合同，及单独 Chromium 与编译夹具。 |
| `infrastructure` | 18 | 5,206 | 18 / 5,206 | 浏览器动作、真实运行时与 Guard，模型网关及 PGlite 持久化、迁移。 |
| `integrations` | 41 | 8,081 | 41 / 8,081 | 来源身份、搜索分页、库存、引文/价格及图片。按真实路径区分原始来源与聚合。 |
| `server` | 2 | 3,193 | 2 / 3,193 | HTTP/SSE、会话/配额、可恢复状态及持久化。重启、跨用户、泄露和生产组合保留。 |
| `web` | 3 | 105 | 3 / 105 | 静态依赖 DAG、引文分组、slot 所有权与 RECONFIRM。独立于 Chromium 断言。 |
| **合计** | **197** | **37,989** | **117 / 25,684** | 79 个浏览器文件，另有 1 个纯类型文件。 |

- `npm test` 实际发现 174 个文件，117 个非 Eval ＋ 57 个 Eval。物理树上共 77 个 Eval 测试文件，其中 20 个不在默认 glob；全数排除于本审计及删减分母。
- `browser-completion-contract.test.ts` 仅经 `typecheck` 读取，保留无 key / busy / 两者皆缺的三个编译反例。 `postgres-runtime.test.ts` 同时服务默认和 `test:probes`，物理统计一次。
- 本轮执行 `npm test` 的默认并发度为 9（Node 24.4.1 的 `availableParallelism() - 1`），Chromium 为 G2 1、其余 4。墙钟来自进程入口；文件耗时为并发中的生命周期，各文件耗时不相加。
## 改前热点

### 物理行数 Top-25（全部非 Eval）

| # | 文件 | 入口 | 行 | 核查结论 |
| ---: | --- | --- | ---: | --- |
| 1 | [`local-web-server.test.ts`](../../src/server/local-web-server.test.ts) | 默认 | 3,170 | HTTP/SSE、鉴权、配额与持久化。保留，迁移冷启另列。 |
| 2 | [`tablecheck-browser-availability.test.ts`](../../src/integrations/tablecheck/tablecheck-browser-availability.test.ts) | 默认 | 1,816 | 公共查询、回读、同店及原始 B1 URI 保留。三个 Google 链接输入的同文件参数化待审，约 15–18 行，本轮零修改。 |
| 3 | [`postgres-runtime.test.ts`](../../src/infrastructure/postgres/postgres-runtime.test.ts) | 默认 | 1,609 | 存量迁移、Outbox、恢复。15 个默认 `currentTest` 见下方索引，8 个 `probeTest` 单列。 |
| 4 | [`web-workspace-round10.test.ts`](../../src/harness/browser/web-workspace-round10.test.ts) | Chromium | 1,584 | 本轮合并重复 Case 旅程，保留即时 ready 与竞态。 |
| 5 | [`browser-task-executor.test.ts`](../../src/infrastructure/browser/browser-task-executor.test.ts) | 默认 | 1,519 | 资源上界、取消、会话退役与重观察。保留，净减 0。 |
| 6 | [`tabelog-browser-availability.test.ts`](../../src/integrations/tabelog/tabelog-browser-availability.test.ts) | 默认 | 1,192 | 来源响应、原生日历和 B1 缺证。保留，净减 0。 |
| 7 | [`action-validator.test.ts`](../../src/domains/restaurant/action-validator.test.ts) | 默认 | 932 | 副作用授权、错误成功、未知与结果数。保留，净减 0。 |
| 8 | [`restaurant-execution-router.test.ts`](../../src/harness/restaurant-execution-router.test.ts) | 默认 | 900 | 多来源端口、截止、状态和冲突。保留，净减 0。 |
| 9 | [`playwright-read-network-guard.test.ts`](../../src/infrastructure/browser/playwright-read-network-guard.test.ts) | 默认 | 674 | 网络来源、安全拒绝和原始请求语义。保留，净减 0。 |
| 10 | [`google-places-restaurant-search.test.ts`](../../src/integrations/google/google-places-restaurant-search.test.ts) | 默认 | 672 | Google 预算、分页、匹配和请求实际效果。保留，净减 0。 |
| 11 | [`persistent-read-preparation.test.ts`](../../src/application/persistent-read-preparation.test.ts) | 默认 | 653 | 准备 ownership、读句柄版本和取消。保留，净减 0。 |
| 12 | [`web-workspace-slice2.test.ts`](../../src/harness/browser/web-workspace-slice2.test.ts) | Chromium | 611 | 本轮等值 Save 共用冷启，保留真实 SSE/未授权与键盘。 |
| 13 | [`read-network-redirect.test.ts`](../../src/harness/browser/read-network-redirect.test.ts) | Chromium | 589 | 真实重定向/CDP/请求接收方，保留，净减 0。 |
| 14 | [`browser-read-request-binding.test.ts`](../../src/harness/browser/browser-read-request-binding.test.ts) | Chromium | 564 | 实际请求同日、人数、身份绑定。保留，净减 0。 |
| 15 | [`web-workspace-pilot.test.ts`](../../src/harness/browser/web-workspace-pilot.test.ts) | Chromium | 515 | 实际 Pilot HTML、500/断网/落库、OAuth/邮箱。只共享等价前置。 |
| 16 | [`web-workspace-round23.test.ts`](../../src/harness/browser/web-workspace-round23.test.ts) | Chromium | 509 | 页面投影与持久化版本分开。标题按各视口首载。 |
| 17 | [`restaurant-harness.test.ts`](../../src/harness/restaurant-harness.test.ts) | 默认 | 503 | 源码组合与终态、无外部网络。保留，净减 0。 |
| 18 | [`cloudflare-cdp-isolation.test.ts`](../../src/harness/browser/cloudflare-cdp-isolation.test.ts) | Chromium | 491 | 真实 Worker/CDP 与延迟回环。保留，净减 0。 |
| 19 | [`restaurant-agent-loop.test.ts`](../../src/application/restaurant-agent-loop.test.ts) | 默认 | 482 | Agent proposal 进入授权及运行态。保留，净减 0。 |
| 20 | [`google-listed-website-facts.test.ts`](../../src/integrations/restaurant-facts/google-listed-website-facts.test.ts) | 默认 | 468 | 身份、站点绑定及来源原句。保留，净减 0。 |
| 21 | [`web-workspace-navigation.test.ts`](../../src/harness/browser/web-workspace-navigation.test.ts) | Chromium | 467 | 真实非 overlay 滚动条，两态，触控/键盘。只共享登录和监听。 |
| 22 | [`web-workspace-round6.test.ts`](../../src/harness/browser/web-workspace-round6.test.ts) | Chromium | 456 | 原生 SSE、popup 失败，证据引用宽度。复用等价几何计算。 |
| 23 | [`model-fact-judgment.test.ts`](../../src/integrations/restaurant-facts/model-fact-judgment.test.ts) | 默认 | 435 | 信任、来源原文及拒绝矩阵。保留，净减 0。 |
| 24 | [`model-page-question.test.ts`](../../src/integrations/restaurant-facts/model-page-question.test.ts) | 默认 | 434 | 证据质量、同店及注入拒绝。保留，净减 0。 |
| 25 | [`restaurant-presentation-evidence.test.ts`](../../src/application/restaurant-presentation-evidence.test.ts) | 默认 | 432 | 原证据与投影结构、金额限定。保留，净减 0。 |

### 单文件耗时 Top-15（`npm test` 的非 Eval 文件）

| # | 文件 | 秒 | 物理行 |
| ---: | --- | ---: | ---: |
| 1 | [`persistent-read-preparation.test.ts`](../../src/application/persistent-read-preparation.test.ts) | 70.922 | 653 |
| 2 | [`restaurant-relative-date.test.ts`](../../src/application/restaurant-relative-date.test.ts) | 63.364 | 148 |
| 3 | [`restaurant-booking-terms-composition.test.ts`](../../src/application/restaurant-booking-terms-composition.test.ts) | 47.019 | 142 |
| 4 | [`restaurant-pending-edit.test.ts`](../../src/application/restaurant-pending-edit.test.ts) | 39.366 | 116 |
| 5 | [`local-web-server.test.ts`](../../src/server/local-web-server.test.ts) | 38.468 | 3,170 |
| 6 | [`restaurant-named-outlet-source-names.test.ts`](../../src/application/restaurant-named-outlet-source-names.test.ts) | 29.546 | 92 |
| 7 | [`location-suggestion-discovery.test.ts`](../../src/integrations/restaurant-search/location-suggestion-discovery.test.ts) | 24.524 | 38 |
| 8 | [`restaurant-booking-terms-reserve.test.ts`](../../src/application/restaurant-booking-terms-reserve.test.ts) | 23.133 | 68 |
| 9 | [`restaurant-user-booking-selection.test.ts`](../../src/application/restaurant-user-booking-selection.test.ts) | 22.625 | 108 |
| 10 | [`restaurant-named-outlet-continuity.test.ts`](../../src/application/restaurant-named-outlet-continuity.test.ts) | 21.952 | 95 |
| 11 | [`restaurant-named-outlet-without-area.test.ts`](../../src/application/restaurant-named-outlet-without-area.test.ts) | 21.235 | 72 |
| 12 | [`restaurant-booking-handoff-visibility.test.ts`](../../src/application/restaurant-booking-handoff-visibility.test.ts) | 16.466 | 121 |
| 13 | [`postgres-runtime.test.ts`](../../src/infrastructure/postgres/postgres-runtime.test.ts) | 14.130 | 1,609 |
| 14 | [`restaurant-named-identity-prefix.test.ts`](../../src/application/restaurant-named-identity-prefix.test.ts) | 12.132 | 32 |
| 15 | [`restaurant-saved-booking-terms.test.ts`](../../src/application/restaurant-saved-booking-terms.test.ts) | 11.965 | 44 |

### 单文件耗时 Top-15（`test:browser:fixture` 的 Chromium 阶段）

| # | 文件 | 秒 | 物理行 |
| ---: | --- | ---: | ---: |
| 1 | [`cloudflare-cdp-isolation.test.ts`](../../src/harness/browser/cloudflare-cdp-isolation.test.ts) | 139.748 | 491 |
| 2 | [`web-workspace-round10.test.ts`](../../src/harness/browser/web-workspace-round10.test.ts) | 112.947 | 1,584 |
| 3 | [`combobox-readback-recorded.test.ts`](../../src/harness/browser/combobox-readback-recorded.test.ts) | 97.840 | 36 |
| 4 | [`entry-document-retry.test.ts`](../../src/harness/browser/entry-document-retry.test.ts) | 81.803 | 57 |
| 5 | [`g1-content-recorded.test.ts`](../../src/harness/browser/g1-content-recorded.test.ts) | 71.297 | 38 |
| 6 | [`tablecheck-query-readback.test.ts`](../../src/harness/browser/tablecheck-query-readback.test.ts) | 70.154 | 61 |
| 7 | [`browser-read-stability.test.ts`](../../src/harness/browser/browser-read-stability.test.ts) | 55.466 | 154 |
| 8 | [`web-workspace-slice2.test.ts`](../../src/harness/browser/web-workspace-slice2.test.ts) | 50.866 | 611 |
| 9 | [`web-workspace-round25.test.ts`](../../src/harness/browser/web-workspace-round25.test.ts) | 48.680 | 146 |
| 10 | [`entry-shared-retry.test.ts`](../../src/harness/browser/entry-shared-retry.test.ts) | 45.801 | 29 |
| 11 | [`web-landing-background.test.ts`](../../src/harness/browser/web-landing-background.test.ts) | 41.667 | 129 |
| 12 | [`browser-read-tablecheck.test.ts`](../../src/harness/browser/browser-read-tablecheck.test.ts) | 41.030 | 224 |
| 13 | [`web-workspace-round27.test.ts`](../../src/harness/browser/web-workspace-round27.test.ts) | 40.635 | 359 |
| 14 | [`web-workspace-round23.test.ts`](../../src/harness/browser/web-workspace-round23.test.ts) | 33.748 | 509 |
| 15 | [`browser-read-request-binding.test.ts`](../../src/harness/browser/browser-read-request-binding.test.ts) | 32.225 | 564 |

## 默认非 Eval 单测删减待审

全量清点按路径与现役入口展开。逐产品行为交叉检查了页面与投影、模型 Wire 与编译、命名门店与地理范围、库存与 B1、持久化与授权、读取状态与预算、Runner 分组与文件边界。Top-25 负责定位体量，以下候选也包含 100 行以下的文件。相同断言文字若来自不同 API、层级或输入，须先确认相同错误确实会在保留点失败。

### PostgreSQL 持久化默认用例索引

[`postgres-runtime.test.ts`](../../src/infrastructure/postgres/postgres-runtime.test.ts#L261) 在默认入口注册 15 个 `currentTest`。这些用例按失败机制核查，全部保留，净减 0。独立的 8 个 `probeTest` 见[冻结探针](#冻结探针-testprobes)。

| 核查项 | 默认用例（15 个） | 保留的失败机制 |
| --- | --- | --- |
| 迁移与决策上下文（3） | [不可变 0006 升级](../../src/infrastructure/postgres/postgres-runtime.test.ts#L270)、[已应用的过渡版本 0006](../../src/infrastructure/postgres/postgres-runtime.test.ts#L328)、[Agent 决策上下文和 Schema 版本往返](../../src/infrastructure/postgres/postgres-runtime.test.ts#L392) | 两种存量 Schema 的因果引用与提案联结、原上下文保真。 |
| Task/Event/Outbox 原子性（4） | [原子保存](../../src/infrastructure/postgres/postgres-runtime.test.ts#L451)、[事件去重且不重复发命令](../../src/infrastructure/postgres/postgres-runtime.test.ts#L486)、[拒绝陈旧版本](../../src/infrastructure/postgres/postgres-runtime.test.ts#L507)、[Outbox 写入失败回滚](../../src/infrastructure/postgres/postgres-runtime.test.ts#L533) | 缺失 Outbox、重复副作用、陈旧覆盖、部分提交。 |
| Lease、Worker 结算与重试（6） | [过期读 lease 可转交](../../src/infrastructure/postgres/postgres-runtime.test.ts#L581)、[无结果的过期写 lease 禁止重领](../../src/infrastructure/postgres/postgres-runtime.test.ts#L616)、[已有结果的过期写 lease 可结算](../../src/infrastructure/postgres/postgres-runtime.test.ts#L653)、[命令完成前先持久化确定性结果](../../src/infrastructure/postgres/postgres-runtime.test.ts#L699)、[失败读延迟重试](../../src/infrastructure/postgres/postgres-runtime.test.ts#L742)、[失败写禁止盲重试](../../src/infrastructure/postgres/postgres-runtime.test.ts#L785) | 读写 lease 权限差异、失联后的写结算、事件先于确认、读退避与写幂等。 |
| Restaurant 恢复与未知结果（2） | [新 Runtime 恢复任务](../../src/infrastructure/postgres/postgres-runtime.test.ts#L825)、[外部写结果不明时进入验证](../../src/infrastructure/postgres/postgres-runtime.test.ts#L913) | 重启后恢复实际 Domain 状态，未知写结果经核验并防止重复提交。 |

### 重复用例与重复断言

| 拟删 | 保留 | 同一错误与执行验收 | 保守净减 |
| --- | --- | --- | --- |
| `tabelog-public-selection.test.ts`「Tabelog class-only state is unknown…」中的直接 `inspectTabelogVacancyResponse` 成功结构断言及唯一 import。保留该用例的其余断言。 | `tabelog-vacancy-response.test.ts`「Tabelog vacancy returns each verified original form_course link and its latest response provenance」。 | 原始 form_course URI 被重建、漏掉链接或丢失响应序号、URL、观察时间时，同一函数的主覆盖失败，并额外覆盖两种容器形状及竞争旧响应。public-selection 仍直接检验 DOM 私有标记、请求错配及公共库存读法。 | 6 行 |
| 同一 `google-places-filter-regression.test.ts` 内 Round25 R4 的 `without outdoor seating I would like a dessert café in Ginza` 和 `not too sweet, but specifically looking for a dessert café in Ginza` 的重复运行。建议保留一组标准输入，明确列出另一个负条件构造，评审时逐个挑战。 | Round24 B5 同名 query 的通常搜索、`inspectFacts` 和 named 控制，另保留 R4 分隔符、否定甜品与肯定意图对照。 | 解析器忽略这两个 query 中的肯定甜品意图时，两处都会拒掉 Age.3。两个表的 `criteria` 文字各有差别，只有确认保留表仍覆盖「query 与结构化负条件冲突」后才能删变体。 | 0 行 |
| `discovery-retrieval.test.ts` 的关键词非法行中与 `discovery-retrieval-planner.test.ts` 完全相同的数字词类单元断言仅为待审。 | 保留后者「invalid model keyword returns a rejected bounded result」，前者保留日期、区域、引用及正负条件。 | 确认生产 planner 实际使用同一验证器、两个输入均进入同一数字禁止条件，且保留 planner 检验真正拒绝和不重写。当前数字输入文字不完全相同，省行不得优先于保留有意义的差异。 | 0 行 |
| `browser-action-decision.test.ts`「accepts page-level WAIT with inert envelope fields…」开头的规范 WAIT 成功调用。保留三种 inert 字段和未知字段拒绝。 | 在同文件「browser record keeps a valid wire shape…」的现有规范 WAIT 调用顺带核对返回 `{ type: "WAIT", reason: … }`。 | 合法规范 WAIT 被拒绝或不能规范化时，保留用例失败；捕获的 Wire 仍须独立核对脱敏。保持相同输入字段与 parser 入口。 | 4 行 |
| [`tablecheck-browser-availability.test.ts` 单 Google 官网链接](../../src/integrations/tablecheck/tablecheck-browser-availability.test.ts#L1157) 的独立重复测试体。 | 并入[现有 `sourceIds` 表](../../src/integrations/tablecheck/tablecheck-browser-availability.test.ts#L1178)首行。保留仅官网链接、官网＋Maps、官网＋Maps＋无效候选链接三种输入。 | 每行各建独立 `FixtureBrowserSession`；分别核对首跳为去掉追踪参数的官网入口、不回落到日本站内搜索、同店查位返回 `AVAILABLE`。 | 15–18 行，待审 |

已有直接保留点的重复候选分别为跨文件 Tabelog **6 行**、同文件 WAIT **4 行**。TableCheck 同文件参数化另有 **15–18 行**待审，仍保留三种输入和三次独立执行。另外两个待审候选暂按 **0 行**，须先做反例对照。自动相似度扫描跳过同文件配对，本次未发现可整片退役的测试。上述删减候选本轮未实施。

具名门店的 D1/D3 输入复用同一组语义字节，但分别校验 Google 短名和无 AREA 全链路，保留，净减 0。两个 Provider 的同店匹配分别经过各自 HTML/归一化，保留，净减 0。Google/DeepSeek 的代理命中虽相似，分别穿过独立传输和允许边界，保留，净减 0。引用、B1 与 Guard 的组件、浏览器和已审核原始来源证据按层保留。

### 已替代契约与必须保留的兼容

| 候选 | 已替代依据与现役/历史义务 | 处置 |
| --- | --- | --- |
| `browser-candidate-budget.test.ts` 的 `legacy60` 对照 | 现役调试预算 `maxCandidateBrowserMs` 为 90,000，历史 D6 时间在本地 JSON 中。执行器仍接受调用方显式预算，60 秒负控制特意核对末次 snapshot 的 candidate-scope timeout。 | 保留，净减 0。生产默认和另三个预算作用域的检查继续独立。 |
| `browser-action-decision.test.ts` 的旧 `SELECT_REGION_ENTRANCE` | ADR-0051 废止固定地区集合动作，现役严格 Wire 必须拒绝旧动作，历史录制也不得绕开当前 Guard。 | 保留，净减 0。它解决重新误准入的失败机制。 |
| `tabelog-public-query.test.ts` 的历史 D4 十字段表单 | ADR-0051 改为已观察原生 GET，现役 Guard 仍必须拒绝只靠历史形状授予权限。独立审计仍区分无证明、伪造收据与跨来源/POST。 | 保留，净减 0。属于现役安全边界和独立 oracle。 |
| `postgres-runtime.test.ts` 的旧 trajectory / 状态迁移校验 | 自动迁移仍承接已部署数据。旧行注入、引文迁移及迁移联结验证真实可升级性。 | 保留，净减 0。 |
| `local-web-server.test.ts` W10 / 部分匿名归档 | W10 的持久化语义失败和 Artifact 属于产品组合；部分归档仍可读取旧计划属于存量数据义务。名称较旧不等于入口已撤。 | 保留，净减 0。 |

本批次没有找到可以直接退役的旧默认业务用例。表中历史命名不足以构成下线依据。

### PGlite 迁移冷启机会

| 实际入口 / 候选 | 验证实施条件 | 保守净减 |
| --- | --- | --- |
| [`restaurant-relative-date.test.ts`](../../src/application/restaurant-relative-date.test.ts#L62) 的 45 个日期场景各自调用 `startWorkspaceFixture()`，创建 PGlite 并迁移。 | 保留每例独立时钟、全新 DB、当次来源调用和日期原始 oracle。先在本地 A/B 测一份已迁移、无业务行的克隆，只有实测墙钟有收益并通过迁移守卫才推广。 | 0 行。提速待测。 |
| `local-web-server.test.ts` 与 `postgres-runtime.test.ts` 各自的 `withDatabase` | 同类“空 schema 后进入实际业务”可验证共享已迁移空快照的前置。跨用户、重启与遗留 migration 用例继续单独构造原始 DB，验测试顺序互换、两个并发实例互不污染及无跨用例查询预算残留。按整个默认入口观察墙钟。 | 0–8 行。共享成本须合并计入，未承诺墙钟。 |
| `persistent-read-preparation.test.ts`、`restaurant-pending-edit.test.ts` 的准备、冲突和取消 | 最慢文件中包含独立读句柄、竞态和真实取消等待；不能靠合并活 DB 或加宽等待提速。 | 保留，净减 0。 |

### 冻结探针 `test:probes`

`postgres-runtime.test.ts` 的 8 个 `probeTest` 由 `KEENWAY_RUN_FROZEN_PROBES=1` 独立注册，默认 `npm test` 仅注册产品测试。同一文件 1,609 行只计一次，含默认入口的 15 个 `currentTest`。对照先前评审的 535 行探针测试体，若后续授权退役命令，仅在保留 G01/G02/G03、依赖环、过期 lease、重试上界和因果事件 ID 的独立回归入口后，保守净减 **350–490 行**。真实 PostgreSQL smoke 仍直接实例化 GoalGraph、TriggerScheduler，生产实现与历史数据兼容仍有现役消费者。当前可执行删减 **0 行**。本轮未执行冻结探针或真实数据库 smoke，探针时长单列为未测，默认入口主要成本不受这 8 个用例影响。 [既有决策表](SLICE-2-RETIREMENT-REVIEW-20261201.md) · [冻结入口规则](../skills/test/SKILL.md#验证矩阵)

以上三个类别的区间不得相加。`postgres-runtime.test.ts` 在提速候选和探针处置中共享 helper 与物理行。每项通过时只计同入口实际节省。

## 本轮 Chromium 改动逐文件核对

Web 的冷启以通过的实际旅程与 `startWorkspaceFixture()` 调用对应。该入口每次创建 PGlite、运行迁移并启动本机 HTTP 服务。表中的正数分别表示少启多少 DB 和多少 HTTP 服务。已在每文件复用的 Launcher 通过同一批次 `DEBUG=pw:browser` 的 `<launched> pid=` 输出核对。新页面或新 BrowserContext 不算一次 Chromium 冷启。

| 文件 | 去重 / 前置 | 独立覆盖与观察时点 | 少启 DB / HTTP |
| --- | --- | --- | ---: |
| `web-workspace-round10.test.ts` | UUID fallback 与已有第一张计划共用一次创建。Round11 和 Round14 的同配置、同输入、相同修订和首次 Find more 前缀合并。同修订的两种跨标签打开顺序共用一套服务，每种时序另开 BrowserContext 和 Case。共用源限制 context、访问令牌、请求和截图。 | UUID 缺席在启动时注入，保留真实 RFC 4122 POST 与 pageerror，再恢复默认实现。首个 Find more 确认旧结果完整返回，下一批耗尽时仍读回归档增加项、即时隐藏和刷新后隐藏。补上卡片来源分类的即时可见性，保留另一标签 Back 后恢复选择。两种打开顺序分别核对同 Case、副标签选中 19:00、主标签 Handoff 保留 19:30 的 offer ID 与链接、reload 保持及双标签零 departure POST。服务端 409、延迟响应、手动地点、旧读句柄等故障仍独立。 `ready()` 仍为计数出现后立即检查 `#progress`。 | 3 / 3 |
| `web-workspace-round23.test.ts` | 共用严格同源 context、创建请求及截图。 | 标题仍在 360×800、390×844、1440×900 核对实测文本行、居中及无溢出。三个 Home 视口保留各自的首载和登录。持久化修改、原生 SSE 故障与本地投影分别保留。非零 `visualViewport.offsetTop` 和 About 实际滚动路径保留。 | 0 / 0 |
| `web-workspace-round25.test.ts` | 500/360 软键盘共用初次真实搜索。次轮加载干净页面并恢复视口、草稿、焦点、滚动、指针和 reconnect 状态。共用登录、同源拦截、错误采集、截图及已有双条件卡片等待。 | 两个高度各自运行几何、真实 wheel、禁强制复位及 reconnect 间距，并保留各自截图。只投影克隆后的读取结果，各相册故障模式和晚到 HEAD 独立 server/传输注入。 | 1 / 1 |
| `web-workspace-slice2.test.ts` | 桌面等值 Save 共用一个未改变的 Case，四次变体按编辑器名核对。复用普通截图。 | 每例都实证零 `/messages`、Case 版本未变、零来源调用增量且草稿不变。保留键盘卡片、覆盖层、用户权限、异步告警、失败恢复和真实 SSE 隔离。 | 3 / 3 |
| `web-workspace.test.ts` | 共用捕获创建 POST 的前置。 | 保留 201 检查、分步等待、真实外链回访和状态不变 oracle。 | 0 / 0 |
| `web-workspace-navigation.test.ts` | 共用令牌动作及 pageerror 采集。 | 登录几何仍在输入前读。非 overlay 经典滚动条、两态、触控/鼠标/键盘、可命中及 profile 断言均保留。 | 0 / 0 |
| `web-workspace-pilot.test.ts` | 共用源限制、pageerror，以及相同 popup 离站和返回操作。 | 500、About/断网、反馈落库、真实 Pilot 模板、profile 居中、授权、立即 reload 各维持原时点和独立服务。 | 0 / 0 |
| `web-workspace-round4.test.ts` | 复用只放行 127.0.0.1 的路由守卫。 | 保留各独立服务、历史答复抑制、失败恢复、空态和 Saved 刷新。 | 0 / 0 |
| `web-workspace-round6.test.ts` | 共用路由、访问令牌、pageerror、截图及引文几何，删掉重复检查同一文本的两处断言。 | 引文正文、同日不同时刻的两个分组、单行、容器边界、原生 SSE 和 popup 失败仍各自验证。 | 0 / 0 |
| `web-workspace-round24.test.ts` | 共用同源路由、令牌和截图。 | 登录仍等 `#app`，两个页签、问题提交、历史状态、数据读取、录制原件保持。 | 0 / 0 |
| `web-workspace-round24-photos.test.ts` | 仅共用访问令牌动作。 | 照片源模拟、外链导航覆盖、解码等待、CDP 双指、触控隔离和鼠标拖动均保留。 | 0 / 0 |
| `web-workspace-round27.test.ts` | 共用同源 context、错误采集和截图。 | 即时隐藏、语义各输出、独立收件/增量、部分失败、恢复、键盘 Stop 和 JSON 取证保持。 | 0 / 0 |
| `workspace-browser-fixture.ts` | 提供上述测试专用前置，保留精确源与回环主机两种策略。 | 共享层只执行相同动作，业务断言和等待边界仍在各用例。 | 0 / 0 |

非 Web 来源只归并 Tabelog `response-only` 和 `structure` 的构造及启动代码到 `browser-read-tabelog-structure.test.ts`。两个具名测试原样验证仅私有 CSS 时 UNKNOWN/无 offer、改名 CSS 配合法定 JSON 时 AVAILABLE、畸形 JSON 的 `SOURCE_STRUCTURE_CHANGED` 终态诊断与事件，及所有变体的同店身份。数组和对象响应正例、实际请求端点、四个各自关闭的 Chromium 会话均保留。单文件定向改用保留路径，按原测试名过滤。保留归并是为了让两条契约共享同一套候选、日历和 Executor 构造。代码净增 1 行，冷启节省为 0，单次墙钟样本不足以认定提速或回归。G2 仍独占，180 秒生命周期及 G6 组装未改。

其它来源夹具保留，重点包括 CDP Worker 诊断、带延迟回环、独立超时与清理、录制 combobox 独立语料、G1 两条传输、重定向和不同外部拒绝语义。将约 30–140 秒的源夹具串入同一文件容易延长调度尾部。重复 import 或共用假网页不足以改变这些独立故障的隔离。

## 同入口测量与验收

改前数据取自 `703a00483` 净树，改后来自 rebase 至 `764de6173` 的净提交。同机同入口各采一次进程墙钟，默认 Node 并发 9、普通 Chromium 并发 4，G2 与 G6 各自串行。Chromium 两侧以 `DEBUG=pw:browser` 的 launcher 记录计数。单次测量有波动，不能单独归因。

| 命令 | 改前 s | 改后 s | 变化 | 改前 → 改后通过数 | Chromium 进程改前 → 改后 |
| --- | ---: | ---: | ---: | --- | ---: |
| `npm run test:browser:web` | 147.613 | 163.799 | +11.0% | 235 → 234 | 42 → 42 |
| `npm run test:browser:sources` | 322.088 | 325.915 | +1.2% | 331 → 331 | 362 → 362 |
| `npm run test:browser:fixture` | 456.924 | 491.216 | +7.5% | 566 Chromium ＋ 160 G6 → 565 Chromium ＋ 160 G6 | 414 → 414 |
| `npm test` | 102.665 | 103.906 | +1.2% | 2034 → 2034 | 不适用 |

完整入口普通 Chromium 阶段 401.531s → 433.449s，G2 15.266s → 15.427s，G6 39.568s → 41.766s。Round 10 在完整入口为 112.947s → 145.142s。

浏览器入口按实际文件生命周期核对。改前 Web 15、来源 64、全部 79，改后 Web 15、来源 63、全部 78。两组无交集，并集等于完整 Chromium 清单。G2 三文件仍独占，G6 随完整入口另行串行执行。

| Web 文件 | 同一 Web 入口改前秒 | 改后秒 |
| --- | ---: | ---: |
| `web-workspace-round10.test.ts` | 117.960 | 131.145 |
| `web-workspace-slice2.test.ts` | 52.266 | 58.338 |
| `web-workspace-round25.test.ts` | 48.813 | 52.453 |
| `web-workspace-round27.test.ts` | 39.660 | 50.397 |
| `web-workspace-round23.test.ts` | 38.253 | 41.131 |
| `web-workspace-round6.test.ts` | 30.276 | 42.223 |
| `web-workspace-navigation.test.ts` | 26.201 | 29.250 |
| `web-workspace-pilot.test.ts` | 21.068 | 23.202 |
| `web-workspace-round4.test.ts` | 14.250 | 15.855 |
| `web-workspace.test.ts` | 13.209 | 17.010 |
| `web-workspace-round24.test.ts` | 11.675 | 12.092 |
| `web-workspace-round24-photos.test.ts` | 7.901 | 8.584 |

独立来源入口中，旧 response-only 与 structure 文件分别耗时 1.358s、1.329s，归并文件 2.287s。四个独立 Chromium session 均保留。改前最后完成 `tablecheck-query-readback.test.ts`（69.461s），改后最后完成 `tablecheck-query-readback.test.ts`（69.387s）。

| 改动测试及共享 helper | 改前物理行 | 改后物理行 | 净减（改前 − 改后） |
| --- | ---: | ---: | ---: |
| Web | 5,152 | 5,248 | -96 |
| 来源 | 58 | 59 | -1 |
| 默认单测唯一例外 | 33 | 43 | -10 |
| 合计 | 5,243 | 5,350 | -107 |

每次运行含 Web 的入口少启动 7 个 PGlite 和 7 个本机 HTTP 服务。Round 10 两个开页时序仍各自执行真实 Case 搜索，只省去第二次服务和数据库启动。来源归并只共享构造，冷启节省为 0。浏览器启动实数见上表。改动测试与 helper 合计净增 107 行，尚未测得提速。

净提交 `bc5d5ab48` 上九项 npm 门禁加提交范围 `git diff --check` 全部退出 0。各测试入口均为 0 失败、0 跳过、0 取消。门禁期间工作树干净，源码 diff SHA-256 为 `e613a7dc9ce4b8c615a0073ee699534327a6c92fdc21027536cd55f38a794fd2`。

收口复验。输入用 `structuredClone` 分别复制查位记录和证据，原对象作为独立预期。仅在测试中临时把输入旧证据的 `sourceUrl` 改为 `about:blank`，`next.readEvidence` 的内容断言按预期失败（退出 1）。撤销注入后同一用例 1/1 通过（退出 0）。本轮依次运行 `check:worktree`、`typecheck`、`arch:check`、`build`、`test:worktree`、`npm test`，均退出 0。工作树合同 2 项，默认离线 2,034 项，均为 0 失败、0 跳过、0 取消。`bc5d5ab48` 是九项 npm 门禁的实测提交，`b4b813eb2` 此后仅更新四份文档。此轮只改一个默认单测与文档，沿用 `bc5d5ab48` 的三套 Chromium 入口与 G6 结果。
