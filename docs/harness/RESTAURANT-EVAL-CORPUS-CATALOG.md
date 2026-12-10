# Restaurant Eval Corpus Catalog

- Status: Accepted
- Document revision: 1.2
- Last updated: 2026-12-10
- Source of truth for: Phase 2–3c 已暴露餐厅开发集、回归集与线上哨兵候选的分层目录与使用边界
- Related ADRs: [ADR-0020](../decisions/0020-goal-driven-restaurant-read-path.md), [ADR-0030](../decisions/0030-restaurant-category-negative-eligibility.md), [ADR-0039](../decisions/0039-immediate-thirty-minute-window.md), [ADR-0044](../decisions/0044-recommendation-availability-boundary.md), [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md), [ADR-0053](../decisions/0053-structured-date-edit-and-raw-consistency-guard.md)
- Related documents: [Eval Skill](../skills/eval/SKILL.md), [Test Skill](../skills/test/SKILL.md), [Eval Modules](../../src/eval/README.md), [H001–H005 Contract](../../src/eval/restaurant/agent-loop/cases/README.md), [Restaurant Semantic Holdout](RESTAURANT-SEMANTIC-HOLDOUT.md), [Phase 2 Signoff](../reviews/PHASE-2-SIGNOFF-20261023.md)

## 使用边界与污染声明

本目录将 Phase 2 至 Phase 3c 积累的样本按真实用途分入四个抽屉，职责严格隔离：

| 抽屉 | 用途 | 能否对着调优代码 / Prompt | 当前基线资格 |
| --- | --- | --- | --- |
| **开发集（Dev Set）** | 定位问题、驱动 3e 调度/语义优化并做 A/B 对比 | 允许 | 已暴露，不可作为 Clean Baseline |
| **回归集（Regression Set）** | 锁死历史修复，防止改代码或 Prompt 后退化复发 | 允许 | 已暴露，不替代陌生样本泛化结论 |
| **线上哨兵（Daily Sentinel）** | 上线后低成本监控 Tabelog / TableCheck 改版或 IP 限流 | 仅监控来源可用性 | 已暴露，只证明外站健康度 |
| **干净留出集（Clean Holdout）** | 闭卷评估对陌生用户需求的真实泛化能力 | **禁止对着调优** | 仅私有原文符合；本目录**不收录**原文 |

> [!IMPORTANT]
> 本文件列出的所有 Phase 2–3c 样本均属于 **已暴露开发/回归证据（`EXPOSED`，`baselineEligible: false`）**，不得用来宣称 Clean Baseline。私有 Clean Holdout 原文只保留在 Git 忽略的 `.eval-private/` 中；Phase 3b 的私有 R2 留出集继续保持隔离，不写入本目录。后续新的 Clean Holdout 应从 Phase 3d 内测启动后的未见过真实用户需求中抽取脱敏封存。Mock、Offline Replay、Live Read-only 与 Controlled Live-write 结果仍须分开汇报。

## 测试集调度表

| 改动或节点 | 运行哪套测试集 |
| --- | --- |
| 日常代码改动 | 用抽屉 1 的离线回归验证受影响路径。发布相关收口跑六门禁：`check:worktree`、`typecheck`、`arch:check`、`build`、`npm test`、`test:browser:fixture`。 |
| 语义 Prompt | 跑 Gold5 和受影响语义开发集，先跑离线夹具。授权运行真模型时沿同会话传递真实编译草稿，分别报告严格评分与产品结果。 |
| 检索规划或事实判断 Prompt | 跑双 Prompt 防误杀矩阵。冻结输入和判分，授权后仅调用真实 DeepSeek，0 网站 GET、0 Google、0 浏览器。分别核对检索种子、事实判定和引文。孤立的旧 `Prompt@14` 事实矩阵仅作历史参考，已过时。 |
| 浏览器或 Agent 决策 Prompt、`web-skills/` | 先离线，再用录制帧抽检决策并跑固定源。覆盖受影响的来源、阶段与动作，分开报告 Schema、动作和结果。 |
| 浏览器执行器或 Guard | 跑离线相关源夹具与 G2（`npm run test:dom-change`），用授权的最低次数 Live 验证离线不能回答的外部问题。 |
| 上线前验收 | 跑离线六门禁和合入 diff 检查，按风险跑最小授权实盘。部署后单独做只读冒烟并核对发布 SHA。 |
| 大阶段收口 | 按 Holdout 协议对 `.eval-private/` Clean Holdout 做一次闭卷评分，记录冻结 SHA 和结果。 |
| 上线后 | 走抽屉 3 的每日哨兵，独立记录来源可用性、失败原因和延迟。 |

## 抽屉 1：离线免费回归集（0 API 成本）

日常修改代码后优先运行，不触发真实模型或外部网站请求：

| 集合 | 状态 | 覆盖内容与入口 | 运行命令 |
| --- | --- | --- | --- |
| 默认单测与集成 | `current executable` | 核心状态机、Domain 资格与授权、语义编译器、Workspace API/SSE、Eval 契约等（Track C-2a 验收 1,995 项） | `npm test` |
| 浏览器 Fixture + G2 + G6 | `current executable` | Chromium 565 项（G2 独占 5 项，其余 560 项），随后 G6 160 项 | `npm run test:browser:fixture` |
| G2 网站改版变异 | `current executable` | 12 个真实保存页面及其 DOM 变异规则，防止改版后伪造成功 | `npm run test:dom-change` |
| 语义结构与边界回归 | `current executable` | 10 个多轮语义会话 [gold5](../../src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold5.json) + 15 轮目标边界标注 [现役标注 @3](../../src/eval/restaurant/semantic/cases/goal-boundary-annotations.json) | `npm run eval:restaurant:semantic:fixture` |
| G1 单店问答证据集 | `frozen regression` | 8 个真实保存页 / 34 题英文问答与敏感类别规则（含 Q28/Q30，位于 `.eval-artifacts/phase3b/g1-qa/questions.json`） | `fact-qa-runner.test.ts`（已包含在 `test:browser:fixture`） |
| G4 具名店身份基准 | `frozen regression` | 37 家真实东京餐厅与 4 家日文名定向核对录制品（位于 `.eval-artifacts/phase3b/g4-e2e/`） | 对应 G4 回放脚本 |
| Round 28 DeepSeek 日期 10 句回包 | `frozen regression` | 真实 DeepSeek `v4-flash` 十句原回包（含 D04「下周五」错配与修复后 10/10 离线回放，位于 `.eval-artifacts/3c-unified-20261117/round-28-deepseek-date-spotcheck/` 与 `round-28-qualified-weekday/`） | Round 28 日期回放检查（已并入默认 `npm test`） |

## 抽屉 2：Phase 3e 专项开发集

这些已暴露用例服务 Phase 3e 的调度、漏斗顺序、跨阶段缓存复用与语义误杀修复（盯住首卡耗时、总耗时、模型调用次数与合格交付率）；每条修完并固化后转入回归集：

| ID | 来源 | 场景摘要 | 核心考题与待修机制 | 状态 | 依据位置 |
| --- | --- | --- | --- | --- | --- |
| `3e-dev-01` | Phase 3c（2026-11-24 `4312` 走查） | 涩谷寿喜锅放题（多 HARD 条件） | 多 HARD 漏斗倒挂（先昂贵浏览器查位后核事实）、209s / 47 次模型调用耗尽预算、跨阶段未复用已绑定 Tabelog 页、`find more` 误 `END_READ` | `draft / not integrated` | Phase 3c 走查记录与 [Roadmap](../roadmap.md) |
| `3e-dev-02` | Phase 3c（2026-11-22 `4312` 走查） | `authentic Japanese local food + vegan options + seafood-free options` | 允许商家明确声明的非医疗饮食选项作严格蕴含，例如纯素选项支持不含海鲜，不支持无麸质或接待过敏客人。其他 HARD 条件仍需证据。 | Phase 3e-4 定向开发回归 | 2026-11-22 `4312` 走查记录 |
| `3e-dev-02-safety` | Phase 3e-4 | shellfish allergy、celiac 与严禁交叉接触 | 方案 B。明确商家接待证据才标 Confirmed。共同厨房、交叉接触免责和普通无特定成分菜品不能确认过敏安全。已证实主营冲突拦截。有已核实来源可评估且无冲突时允许出卡，主卡、About 与 Handoff 均显示 Not verified 并请用户订位前向餐厅确认。 | Phase 3e-4 定向开发回归 | [测试记录](../history/TEST-LOG.md#phase-3e-4-20261210) |
| `3e-dev-03` | Phase 2c 例 01 / 3a′ F5 | 赤羽串炸（Akabane kushikatsu） | Tabelog 英文地区菜单无直出地名，跨大区误选后反复搜索导致 500s 超时 | `exposed development` | [第二阶段签收](../reviews/PHASE-2-SIGNOFF-20261023.md#L69) |
| `3e-dev-04` | Phase 3b `D02` | 中野炉端烧 6 人 18:00–20:00 + SOFT 英文菜单 | 宽时段 + 团体 + 分类引用 HARD + 多时段 5 B1 链接生成 | `exposed development` | `.eval-artifacts/phase3b/d01-d02-development-20261109/D02-pack.json` |
| `3e-dev-05` | Phase 3b `D8` | 具名点店 `Specializing in Nodoguro Ginza Nakamata` 2 人 20:30 + 预订追问 | TableCheck 具名直达查位、B1 交接与条款连续性 | `exposed development` | `.eval-artifacts/phase3b/d8-direct-outlet-live-20261109/D8-pack.json` |
| `3e-dev-06` | Phase 2 `H002` | 东银座周六 18:30 初次约会（排除火锅/川湘菜 + SOFT 1 万日元） | 负向类别排除 + 推断 2 人 + SOFT 预算比较 | `current executable development diagnostic` | [e2e-cases.gold7.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.gold7.yaml) |
| `3e-dev-07` | Phase 2 `H003` / Phase 2c 例 06 | 10 人周五下班后宽时段（17:30–22:00） / 北千住内脏火锅 8 人 | 大团体可用性与宽时段/near 边界处理 | `exposed development` | [e2e-cases.gold7.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.gold7.yaml) · [第二阶段签收](../reviews/PHASE-2-SIGNOFF-20261023.md#L37) |
| `3e-dev-08` / `3e-dev-08-guard` | Phase 3e | 连续多日的日期区间；配对超长区间 | 对连续日期保留清晰的请求范围。超长区间先向用户追问并收敛，等待确认后开始读取。 | `draft / not integrated` | [Roadmap](../roadmap.md) |
| `3e-dev-09` / `3e-dev-09-false-positive` | Phase 3e | 仅限日本餐厅的越界拒答；配对误杀反例和日本非东京城市 | 拒绝明确要求日本以外餐厅的请求。订车、订票、酒店、通用闲聊等非餐厅请求一概拒答。保留日本境内的外国料理、含外国地名的店名以及大阪或京都等非东京城市请求。 | 本分支离线开发回归，真实模型待授权 | [结构化开发集](../../src/eval/restaurant/semantic/japan-scope-development.ts) |

> [!NOTE]
> `3e-dev-01` 与 `3e-dev-08` 及其配对用例当前标为 `draft / not integrated`，按 [Eval Modules](../../src/eval/README.md) 规则暂不进入默认门禁。Phase 3e 正式接管运行前，需补齐机器可读 Case 定义、Runner/Scorer 接线及冻结 SHA。

### 授权实盘与 Phase 3e-5 样本

- `npm run verify:live:journey -- --mode=l2 --engine=LOCAL_CHROMIUM|CHROMIUM` 用本机临时服务和内存 PGlite 跑已暴露的只读旅程。记录引擎、冻结 SHA、每阶段结果、B1 绑定及浏览器开关数。仅在显式授权后设置 Live 相关环境变量。按实际引擎分开归档。
- Phase 3e-5 计划把 40 条 Reddit 真实需求分成 25 条开发回归和 15 条私有闭卷留出。仅登记分层，私有原文留在 `.eval-private/`。见 [Roadmap](../roadmap.md)。

### 3e 性能回归基线

2026-12-01 Cloudflare 线上只读案例 `restaurant:4d496d8a3e2ec53577cb0d1b`，端到端 **440.6 秒**，浏览器会话 403.9 秒，DeepSeek 46 次共 81.8 秒。约第 209 秒已有两张合格的直达来源卡片，随后六次按店名解析全部失败，补第三张多花约 218 秒，至约第 431 秒打开短批交付窗口。

发现的 `OTHER` 来源路径耗时 91.3 秒。浏览器账单为 55 次 `SNAPSHOT` / 80.9 秒、38 次 `OBSERVE_CONTROLS` / 49.6 秒、47 次 `ASYNC_WAIT` / 48.3 秒（其中 30 次 `WAIT_FOR_SETTLED` / 36.3 秒）。这些是线上操作分组，CDP 物理命令另由回环 Chromium 计数。旧 `firstCardMs` 为 436,015 毫秒，记录的是末尾呈现时点。复测需要分别比较首卡就绪、批次呈现、整单耗时与来源分布。此案例已暴露。[线上验收记录](../STATUS.md#live-cloud-部署与手工实测)

## 抽屉 3：上线后每日线上哨兵候选（低成本监控）

不用于评估 AI 质量，只用于在部署环境中高频、低成本捕获 Tabelog / TableCheck 改版、入口变更或 IP 限流：

| 哨兵角色 | 候选 Case | 监控重点 |
| --- | --- | --- |
| Tabelog 开放查位主路径 | `3b-D01`（高田马场西班牙菜 2 人 + `"Let's book the first one."`，`.eval-artifacts/phase3b/d01-d02-development-20261109/D01-pack.json`）或 3c 走查的「涩谷居酒屋 4 人 19:00」 | Google + Tabelog 列表/日历抓取、正常空位、B1 `Let's book` → `Continue` 入口可用性 |
| TableCheck 具名直达主路径 | `3b-D8`（银座中俣 2 人 20:30，`.eval-artifacts/phase3b/d8-direct-outlet-live-20261109/D8-pack.json`）或同等营业稳定的 TableCheck 门店 | TableCheck 搜索与店页控件、API 响应形态、429/网络连通性 |
| 周级耗时基线（可选） | `p2-H001`（涩谷 Omakase 2 人 19:00，[e2e-cases.gold7.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.gold7.yaml)）+ 离线配对 `KEENWAY_G2_REQUIRE_PASS=1 npm run test:dom-change` | 端到端时延漂移与 DOM 结构突变回归 |

## Phase 2–3c 已暴露历史样本总表

其余已暴露历史数据集留作追溯与补充回归素材，各自保持原始版本和位置不变：

- **Phase 2 基础 5 题（`Gold@7`）**：`H001–H005`，见 [H001–H005 Contract](../../src/eval/restaurant/agent-loop/cases/README.md) 与 [e2e-cases.gold7.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.gold7.yaml)。
- **Phase 2 扩展变体（6 题）**：在 `H001/2/3/5` 外追加「神乐坂怀石 3 人」与「吉祥寺天妇罗 2 人」，位于 `.eval-artifacts/p2-live-set-20261019/variants.yaml`。
- **Phase 2 三批已公开留出集（18 题）**：2026-10-22 与 10-23 跑完并完成复盘（涵盖烧鸟/意餐/中餐/居酒屋/寿喜烧/泰餐/韩餐/相扑火锅/牛排等），索引与结果见 [第二阶段签收](../reviews/PHASE-2-SIGNOFF-20261023.md)。
- **Phase 3b 专项证据集**：`D01` / `D02` / `D8`、G1 34 题问答、G2 12 页变异、G4 37 家名匹配与 G6 `D1/D3/D4/D6`，均保留在 `.eval-artifacts/phase3b/`，其中关键录制断言已进入 `npm run test:browser:fixture`。
- **Phase 3c 走查与日期抽测**：Round 28 日期 10 句归档在 `.eval-artifacts/3c-unified-20261117/round-28-deepseek-date-spotcheck/`，11/22–25 `4312` 走查代表样本收录于上方抽屉 2 与抽屉 3。当前交付门禁以 [STATUS](../STATUS.md) 为准。
