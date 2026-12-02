# Slice 2 待审退役与归并决策表

- Status: Draft
- Last updated: 2026-12-01
- Evidence: `6184d1dfe1a62806648f5d3ffe2e8cd154b20d3a` 的 Offline 入口、导入图、冻结历史指针和本地夹具计时。

本次只核查。净减行数按当前文件物理行扣除预计需迁移的合同、断言及接线，范围为估算，各族有共享文件，不可累加。墙钟收益是针对默认门禁的估计。条件式保留给出可以兑现的范围和临界路径限制，正式退役前应实测。近期开了命令还是临时独立脚本，只有可核对的仓库证据才视为已证实。

| ① 现役生产、评测或诊断有明确消费者 | ② 有入口或文档，使用情况待核，候选退役 | ③ 无现役消费者，建议退役 |
| --- | --- | --- |
| **Web 读产物、旧 evaluator 与 diagnosis。** `local-web-server.ts` 通过 `KEENWAY_WRITE_READ_ARTIFACTS` 触发 `web-read-artifact.ts`，生产默认 0，非生产默认 1。还可通过 `eval:restaurant:agent-loop:artifact` 重评。G6 `holdout-review.ts` 直接使用独立 trace 解析和网络审计。删除将丢失 Web 结果/sidecar、D8/录制独立读取与代理网络边界判定。先解耦 Web 产物、将 G6 仍用的解析和审计保留，再迁移独立 S0、细项评分及诊断。evaluator 族 5,053 行，diagnosis 863 行，当前建议净减 0 行、0 秒。 | **`diagnosis/compare-recorded.ts`。** 当前为直接 Node CLI（报告摘要加独立 oracle），未见 npm 或生产入口。移除后离线比较会失去人工 oracle 与比较布局校验，确认无使用后将命令、参数和冻结 SHA 写入历史索引。约净减 50–60 行，默认门禁约 0 秒。 | |
| **Hybrid 组合与 G6 capture。** `hybrid-read-composition.ts` 供 `restaurant-read-test-fixtures.ts`、生产组合回归及浏览器 request-binding 使用。G6 `runner.ts` 导入 `run-hybrid-live-read.ts` 只借 `createHybridDecisionCapture`，另有 discovery probe 使用该函数。剥离前不得删除 capture 的增量记录、脱敏录制和产物转换，也须保留组合中资源预算、实际 Provider 路由与终态。组合与测试约 1,530 行，当前建议净减 0 行、0 秒。 | **`run-hybrid-*`、paced Hybrid 包装。** 有 `eval:restaurant:agent-loop:hybrid-live-read`、`eval:restaurant:agent-loop:artifact`，直接 paced 父子 CLI 及 Accepted 录制文档。确认旧整单不再需要后，先迁出上述 capture 给 G6 与 discovery、重评 CLI 给现役诊断；保留 pacing/终止/恢复可独立重放的测试。预计从 659 行净减 350–500 行，默认 Offline 墙钟约 0 秒，因相关组合/回归仍运行。 | |
| **`native-discovery-*`。** `native-discovery-composition.test.ts` 实际进入生产组装，是 Golden 第二批搜索和 Capability Matrix 的 Harness；`native-discovery-components.test.ts` 保留独立地区/来源组件样本。删除会失掉跨来源补搜、边界内候选及诚实无结果的局部 oracle。保留两层。约 1,307 行，净减 0 行、0 秒。 | **`phase2-discovery-plan.test.ts`。** 现有 npm 默认回归和旧 H001–H005 发现计划，例外在组装白名单。复核冻结五单是否仍是比较口径。移除默认单文件会丢失来源包预算和半径材料化固定对照，迁到当前 discovery planner 的真实入口。105 行，估计净减 35–75 行，墙钟 0 至该文件基线时长。 | **`phase2b-exit-pipeline.test.ts`。** 唯一执行口是 npm 默认历史回归，导入 2026-10-22 已暴露、冻结的脚本。删掉会失去旧 manifest SHA 先于 YAML 验证、东京日期物化、证据门槛、S0 停批和独立措辞审批；保留冻结 SHA，仍适用的反例迁入当前 G6 预检、holdout review。81 行测试估计净减 20–45 行，墙钟 0 至该文件时长。 |
| | **`fixed-source-*`。** `run-current-development-fixed-source-model.ts` 和 native runner 消费注册表、通过规则及执行工具。移除前两命令会失去终态接受/未评估区分、显式结果数量、硬截止与取消判定。迁到当前 G6 runner/scoring 的对应入口。约 899 行，净减 350–600 行，默认墙钟 0 至该族文件累计，取决于顶层并发。 | |
| | **`current-development-*`。** `eval:restaurant:agent-loop:fixed-source-model` 及旧 H001–H005 组合仍可运行。旧 FIXTURE 可捕获错候选库存、需求升级后误重用及覆盖缺口冒充真实失败。先迁到生产组装、来源绑定与 G6 可对照用例，保留冻结样本。含 CLI 共 1,334 行，预计净减 550–800，墙钟 0 至该族默认文件累计。 | |
| | **`native-fixed-source-*`。** `eval:restaurant:agent-loop:native-fixed-source-model` 可执行，负责旧录制页与组装。移除会失去先写执行产物再独立核验、后置错误不重复写、同店/请求与来源覆盖缺口判定。迁到 G6 终结及现役回放原始页测试。870 行，净减约 500–710 行。默认只有 finalization 合同，墙钟 0 至该文件时长。 | |
| | **`name-resolution-benchmark`（含 method A）。** 默认回归读已冻结 `sample-freeze.json` 与 `samples.json`，历史方法 A 测试依赖旧 H001 资料。删除后自然名筛选、别名同店与不确定独立分母会消失。迁移仍有效的名字与分店负例到生产实体识别，旧比较保留 SHA。248 行，净减约 120–180，墙钟 0 至该文件时长。 | |
| **`decision-replay`。** Eval Skill 有明确诊断入口。原决策、注入输入和 history 模式是不同因果对照，缺迁移会损失可重建输入和历史注入反事实。Runner 与默认测试 488 行，建议保留，净减 0 行、0 秒。 | | |
| | **`locality-matrix` 普通模式。** `eval:restaurant:fact-judgment:locality-matrix` 的 V2-L1–L10/N1/N2 当前离线入口仍编译。删除失去资料判断与引用缺失的独立分母。复核用量，将仍适用的证据 oracle 迁到事实判断测试。 | |
| | **同命令 `--category-negative`。** 独立的窄类别/否定判定，留有拒绝原始 SUPPORTED、引用缺失及无调用误绿的反例。迁移前不能以普通 locality 模式替代。两模式共享评分与 CLI，合计 450 行，预计净减 200–300 行，默认墙钟 0 至两个文件累计。 | |
| | | **`named-retrieval-simulation`。** 除自身默认契约测试，执行消费者仅为 `.eval-artifacts/phase3b/g4-japanese-prep/run-simulation.mjs` 与 `g4-japanese-wiring/run-simulation.mjs` 等冻结历史。原实现/输入冻结 `57bd09a5532d58c94dd4a796b1bccf059d6e22b1`。删除失去旧 4+1 检索模拟入口与局部排序/同店对照。仍有效的跨分店反例应由现役 named-source-query/实体识别承担，旧模拟按 SHA 重放。144 行，预计净减 105–130，墙钟 0 至该文件时长。 |
| | **`probe:restaurant:browser:read`。** 11 月 7 日 Accepted《Browser Read Diagnostics》承诺单页诊断、HEAD/导航边界及人工接管条件；近期实际用量待核。移除 CLI 会失去单页启动、代理配置、录制/回放接线和脱敏结果。应有等价诊断入口后再迁移。330 行，估计净减 100–210，默认墙钟 0 至该文件时长。 | |
| | **`probe:restaurant:source-stage`。** 同一 Accepted 文档承诺 manifest 先冻结、计划/执行分离、阶段预算、身份与库存区分。近期使用待核。删除会失去单来源可重复诊断、预算拒绝和故障分阶段原因。保留 manifest 与 oracle 后迁到 G6/现役小探针。约 1,908 行，净减估计 700–1,100，默认墙钟 0 至两测试文件累计。 | |
| **冻结 GoalGraph / TriggerScheduler。** `test:probes` 八场独立 PGlite 探针另受 `test:postgres:live` smoke 使用的实现约束，后者直接实例化两模块。可审查是否退役探针命令及 G01/G02/G03、依赖环、触发去重和 lease/retry 的 535 行测试体。保留 589 行实现直到 live smoke 合同另获决定。若同等反例迁入现有 smoke/阶段门禁，保守净减约 350–490 行。**对 `npm test` 墙钟提速为 0**，默认并不注册这些探针。 | | |

后续联动：

- [worktree-fixtures.json](../../scripts/worktree-fixtures.json) 按默认测试剩余真实导入闭包删精确样本，尤其 Phase 2b 与 benchmark 两组；旧样本按冻结 SHA 取回。
- [assembly-bypass-allowlist.json](../../src/eval/assembly-bypass-allowlist.json) 删除仅随已退役导入消失的条目，迁移到生产组装的用例重新跑 arch 检查。
- [Eval Skill](../skills/eval/SKILL.md) 同步仍承诺的 Artifact、决策回放和独立 oracle 入口。[Browser Read Diagnostics](../harness/BROWSER-READ-DIAGNOSTICS.md) 涉及两探针时一并更新。历史结果继续作为 frozen regression 或 superseded retrospective，旧开发数据不可当 Clean Baseline。

## 非 Web 夹具的待审归并

以下顶层文件的现役消费者均为 `test:browser:sources`（改前由完整 `test:browser:fixture` 实跑）。归并会移除表中旧文件的直接定向路径。第二栏逐项给出不能丢失的检测及迁移位置。生命周期耗时是单文件重叠计时，不能相加为墙钟。只有归并释放了关键路径，才可获得上界以内的收益。

| ① 现役文件及本机基线 | 须保留的独有检测与候选承接入口 | 净减行数、墙钟估计 |
| --- | --- | --- |
|`advance-control-recorded.test.ts` · 12 行 / 1.62s | 动态控件推进保持公开标记和判定。录制控件推进套件，同一 DOM/原动作栈。| 3–6 行，0–1.6s，须实测独立启动节省。 |
|`bound-outlet-availability.test.ts` · 45 行 / 19.37s | 20 个录制页面的门店归属与 detour 决策。保留语料边界，移入同源 request-binding 需单独核对所有语料。| 0 行，0 秒，保留。 |
|`browser-read-category.test.ts` · 50 行 / 19.16s | 观察到的类别链接、半径及部分结果保护。同一类别/地域读取套件，保留正负控制。| 4–10 行，0–2.0s，须实测独立启动节省。 |
|`browser-read-public-selection.test.ts` · 30 行 / 0.89s | 公开选中值、原生 checked 和无私有子结构日期。calendar-controls 保持原生浏览器与公开值断言。| 5–12 行，0–0.9s，须实测独立启动节省。 |
|`browser-read-snapshot.test.ts` · 47 行 / 31.11s | D4 正文缺口经真实 snapshot 恢复且不得冒充空结果。保持独立挂起控制与真实读取入口。| 0 行，0 秒，保留。 |
|`browser-read-tabelog-control-fallback.test.ts` · 49 行 / 3.05s | 原生快路径失败后回到可观察日期/人数。Tabelog 读取套件内保持失败注入及独立 source receipt。| 4–12 行，0–2.0s，须实测独立启动节省。 |
|`browser-read-tabelog-public-list.test.ts` · 39 行 / 4.84s | 改名公开结果列表的导航与身份一致性。归入同一 Tabelog public list 同入口，保持重命名夹具。| 5–12 行，0–2.0s，须实测独立启动节省。 |
|`browser-read-tabelog-response-only.test.ts` · 24 行 / 1.43s | 仅回包能证明库存时不信任私有 class。Tabelog structure 保留 JSON-only 正常控制。| 5–10 行，0–1.4s，须实测独立启动节省。 |
|`browser-read-tabelog-structure.test.ts` · 34 行 / 1.41s | JSON 结构变化仍绑定同店，保持被动回包证据。Tabelog response-only 共用等价启动，分别断言。| 5–12 行，0–1.4s，须实测独立启动节省。 |
|`combobox-readback-recorded.test.ts` · 36 行 / 97.88s | 禁用/折叠组合框后只读回目标值。录制控件组，保留语料差异。| 4–10 行，0–2.0s，须实测独立启动节省。 |
|`d02v-recorded-progress.test.ts` · 52 行 / 2.64s | 实录店日期确认与未选中八人不能交付。录制日期/人数组，保留冻结哈希。| 3–10 行，0–2.0s，须实测独立启动节省。 |
|`disabled-party-recorded.test.ts` · 13 行 / 4.38s | 禁用人数选项不能假装派发或确认。录制控件推进组共享启动。| 2–6 行，0–2.0s，须实测独立启动节省。 |
|`document-header-budget.test.ts` · 7 行 / 30.81s | 正文待定时响应头阶段的独有 deadline 模式。entry-document-retry 相同 HTTP 夹具，保留取消和 no-retry。| 1–4 行，0–2.0s，须实测独立启动节省。 |
|`dom-change.test.ts` · 37 行 / 10.49s | 冻结 G2 页面与真值对照。作为独占阶段保留完整入口与外层生命周期。| 0 行，0 秒，保留。 |
|`entry-document-retry.test.ts` · 57 行 / 81.81s | 首个文档零字节读取的允许重试与拒绝边界。保留主套件，接收共享/不安全/响应头变体。| 0 行，0 秒，保留。 |
|`entry-shared-retry.test.ts` · 29 行 / 45.82s | 同一重试预算不可因多调用方重置。entry-document-retry 保留并发和预算归属。| 5–14 行，0–2.0s，须实测独立启动节省。 |
|`entry-unsafe-no-retry.test.ts` · 32 行 / 30.66s | 未准入 URL 和 unsafe 请求无重试。entry-document-retry 保留来源接收计数与零写。| 5–15 行，0–2.0s，须实测独立启动节省。 |
|`fact-qa-scoring.test.ts` · 17 行 / 0.41s | 独立源读排除脚本和隐藏引用文本。G1 oracle 同入口合并，保留独立输入。| 3–7 行，0–0.4s，须实测独立启动节省。 |
|`g1-content-recorded.test.ts` · 38 行 / 71.58s | G1 记录页面部署路径的真实引文可见性。G1 录制组按同路径组合，保留证据版本。| 4–9 行，0–2.0s，须实测独立启动节省。 |
|`g6-source-read-check.test.ts` · 38 行 / 2.34s | 未准入 selected-shop 在真实 CDP 接收端前阻断。CDP 隔离文件若接收必须保留并发/Receiver 语义。| 0 行，0 秒，保留。 |
|`health-response-headers.test.ts` · 17 行 / 0.46s | 401 头先于挂起正文可见。归入文档响应头组并保留头/体顺序。| 3–7 行，0–0.5s，须实测独立启动节省。 |
|`pacing-static-resources.test.ts` · 43 行 / 1.20s | 静态资源计数与文档节奏独立。pacing-transport 下保留两次真实 Chromium 及 transport 对照。| 5–13 行，0–1.2s，须实测独立启动节省。 |
|`pacing-transport.test.ts` · 41 行 / 0.82s | 正式 pacing 组装同时覆盖 Guard、原生跳转与 Google。保留主套件，接收静态资源变体。| 0 行，0 秒，保留。 |
|`recorded-delivery-component.test.ts` · 37 行 / 0.22s | D4 交付 B1 链接与原始 JSON/DOM 一致。同一 D4 回归保留原样 SHA，独立输入验证。| 3–7 行，0–0.2s，须实测独立启动节省。 |
|`recorded-reference.test.ts` · 54 行 / 3.26s | 当前 OPEN_LINK 可达 F5，旧 wire fail closed。录制动作绑定组，保留旧/新成对。| 4–12 行，0–2.0s，须实测独立启动节省。 |
|`recorded-timeout-recovery.test.ts` · 42 行 / 31.17s | 记录截止/超时恢复且缺失观察时不得当作成功。保留录制测试专属耗时和等待机理。| 0 行，0 秒，保留。 |
|`recording-keys.test.ts` · 11 行 / 0.76s | Map DOM 的录制键和离线早停不能访问来源。replay-missing-response 保留双向控制。| 2–5 行，0–0.8s，须实测独立启动节省。 |
|`replay-missing-response.test.ts` · 34 行 / 0.71s | 缺 HAR 时不能回退网络。保留 Replay 主合同，接收录制键控制。| 0 行，0 秒，保留。 |
|`runner-interruption.test.ts` · 31 行 / 6.50s | 外层中断和已保存产物的分类/完整性。保持独立 runner 生命周期，可与 runner-post-exit 共入口但不共享中断状态。| 2–6 行，0–2.0s，须实测独立启动节省。 |
|`seed-readiness-selection.test.ts` · 42 行 / 10.02s | 种子就绪、选中状态与冻结响应绑定。移至录制控件组需保留授权输入与假选中反例。| 3–9 行，0–2.0s，须实测独立启动节省。 |
|`tabelog-party-progress-recorded.test.ts` · 35 行 / 2.26s | 实录重复人数选择之后才推进日期。进度与 terminal 可同文件，保留原动作序列。| 4–9 行，0–2.0s，须实测独立启动节省。 |
|`tabelog-terminal-observe-recorded.test.ts` · 40 行 / 1.01s | 完成库存后不因取消终端 DOM 扫描丢结果。保持真实等待与取消的独立控制。| 0 行，0 秒，保留。 |
|`transport-fidelity.test.ts` · 37 行 / 2.80s | 原生/route.fetch/续接 CORS 的 Origin 保真。保留三条真实传输路径，可与网络证据相邻。| 0 行，0 秒，保留。 |
| `fixtures/browser-completion-contract.test.ts` · 11 行 | `typecheck` 的静态消费者。三个 `@ts-expect-error` 固定 COMPLETE 同时要求结果键和 busy 标记。移除会丢类型契约，归并只可迁另一个编译入口。 | 建议净减 0 行，浏览器墙钟 0 秒，顶层 runner 本来不发现该文件。 |

### 最慢五个非 Web 文件

| ① 现役入口（基线，按文件生命周期） | 失去的独有检测 / 接线 | 净减、墙钟与取舍 |
| --- | --- | --- |
| `cloudflare-cdp-isolation.test.ts` · 138.82s（完整 gate / sources） | 删除会移除该文件定向入口。真实 Worker/CDP 隔离、≤24 控件请求、证据阶段、截止、175ms 延迟。延迟对照与单次提交都必须保留。 [cloudflare-cdp-isolation.test.ts](../../src/harness/browser/cloudflare-cdp-isolation.test.ts) | 候选复用 0–15 行、约 0–3 秒。仅估计相同启动配置重复创建 Chromium 的开销，175ms、截止和进程隔离对照全保留。 |
| `combobox-readback-recorded.test.ts` · 97.88s（完整 gate / sources） | 删除会移除该文件定向入口。七种闭合、缺 expanded、冲突/替换 owner 的实录。轮换真实 fixture/context 时先证实等待锚点保留。 [combobox-readback-recorded.test.ts](../../src/harness/browser/combobox-readback-recorded.test.ts) | 候选归并 0–10 行、约 0–3 秒。主要耗时是原生读回与等待，合入串行大文件可能延长临界路径。 |
| `entry-document-retry.test.ts` · 81.81s（完整 gate / sources） | 删除会移除该文件定向入口。文档头与零字节传输故障矩阵。定向假时钟可缩短非浏览器等待，但不可代替 Chromium 下真实 abort 和接收计数。 [entry-document-retry.test.ts](../../src/harness/browser/entry-document-retry.test.ts) | 接收配套碎片约 11–33 行，预计 0–2 秒。先按故障模式实测，移入临界文件可能反向增加墙钟。 |
| `g1-content-recorded.test.ts` · 71.58s（完整 gate / sources） | 删除会移除该文件定向入口。LOCAL 与 CDP 的 CSS 可见性、初次响应和 reobserve 取当前正文的独立 oracle。相同静态片段可共享启动，传输不能合并。 [g1-content-recorded.test.ts](../../src/harness/browser/g1-content-recorded.test.ts) | 候选归并 4–15 行、约 0–3 秒。只有兼容的 Chromium 启动能共享，保留两种传输和独立原始证据。 |
| `tablecheck-query-readback.test.ts` · 70.27s（完整 gate / sources） | 删除会移除该文件定向入口。日期、人数和冲突绑定四例验证 B1 不误交付。保留录制与错误对照，避免用同一页面断言自证。 [tablecheck-query-readback.test.ts](../../src/harness/browser/tablecheck-query-readback.test.ts) | 候选复用约 0–10 行、0–2 秒。日期/人数的正反例不可合并成同一个 oracle，保留 CDP 和独立来源控制。 |
