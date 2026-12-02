# Eval 专项盘点与退役决策表

- 日期：2026-12-02
- 状态：第一刀验收完成，待合入复核
- 基线：本地 `main` `60782a9819f7254f8e86ebfd6f6625f099e4f9d0`，原稀疏工作树 `/private/tmp/praxis-test-hardening-and-trim`。
- 方法：Git 文件清点、TypeScript AST 依赖索引、常量和路径读取核对、反向引用、既有离线计时。没有运行新的默认/浏览器/模型/Live 测试。

首节记录已拍板的 C-2a。后续 C-1 表保留基线盘点和原建议，不代表当前入口。已退役文件以 `60782a981` 原路径追溯。

## C-2a 第一刀执行

按批准清单退役 29 个 TypeScript 文件、12 条组件 allowlist（保留 13 条）、三个 npm CLI、一个测试 glob 和 8 行专项测试。生产源码、冻结样本、稀疏白名单、G2/G6 与生产组装路径原样保留。三项主动退役能力为单来源分阶段探针、旧单步决策回放器、旧暴露集跨 Prompt 纵向比较。保留相邻本机录制、各自受控的现役工具和历史证据。包 5 其余部分和包 6 待下一轮单独决定，C-1 的 C04/C05 本轮未改。

| 退役能力 | 当前保留的相邻证据 |
| --- | --- |
| 单来源分阶段探针的 manifest 计划、阶段执行和专用 HAR 接线 | 保留单页只读探针、完整录制/本机 Replay、生产组装、G2/G6 和原冻结阶段证据，分别按各自入口验收。 |
| 旧单步决策回放和选店动作评判入口 | 保留原决策录制、独立诊断以及现役完整来源回放，历史单步命令以该批次原 SHA 复现。 |
| 旧暴露语义集跨 Prompt 纵向比较与分析 CLI | 保留历史固定 cohort、原始分数、语义 Gold5 及独立 scorer，继续区分已暴露回归和受控 Clean Holdout。 |

| 批次 | 删除文件（均为 `60782a981` 的原路径） |
| --- | --- |
| 包 1 | `scripts/extract-semantic-targeted-repair.ts`<br>`scripts/run-party-size-supplement-diagnostic.ts`<br>`scripts/run-semantic-field-scope-diagnostic.ts`<br>`scripts/run-semantic-party-position-diagnostic.ts`<br>`scripts/run-semantic-rule-expression-diagnostic.ts`<br>`scripts/run-semantic-strength-contract-diagnostic.ts`<br>`src/eval/restaurant/agent-loop/runners/run-browser-case-slice.ts`<br>`src/eval/restaurant/agent-loop/runners/run-c-closeout-live.ts`<br>`src/eval/restaurant/agent-loop/runners/run-d1-fact-judgment-controls.ts`<br>`src/eval/restaurant/agent-loop/d1-fact-judgment-controls.ts`<br>`src/eval/restaurant/agent-loop/runners/run-current-observation-replay.ts`<br>`src/eval/restaurant/agent-loop/runners/run-d4-model-only-observations.ts`<br>`src/eval/restaurant/agent-loop/runners/run-d4-search-stall-replay.ts`<br>`src/eval/restaurant/agent-loop/runners/run-d8-model-only-observations.ts`<br>`src/eval/restaurant/agent-loop/runners/run-seed-recorded-prompts.ts`<br>`src/eval/restaurant/fact-qa/run-real-question.ts` |
| 4+1 旧模拟器 | `src/eval/restaurant/search-fixture/named-retrieval-simulation.ts`<br>`src/eval/restaurant/search-fixture/named-retrieval-simulation.test.ts` |
| 包 2 | `src/eval/restaurant/agent-loop/source-stage-probe.ts`<br>`src/eval/restaurant/agent-loop/runners/run-source-stage-probe.ts`<br>`src/eval/restaurant/agent-loop/source-stage-probe.test.ts`<br>`src/eval/restaurant/agent-loop/source-stage-probe-runner.test.ts` |
| 包 3 | `src/eval/restaurant/agent-loop/runners/run-decision-replay.ts`<br>`src/eval/restaurant/agent-loop/decision-replay.test.ts`<br>`src/eval/restaurant/agent-loop/selection-replay-assessment.ts` |
| 包 4 | `src/eval/restaurant/semantic/exposed-regression.ts`<br>`src/eval/restaurant/semantic/exposed-regression.test.ts`<br>`src/eval/restaurant/semantic/runners/run-exposed-holdout-regression.ts`<br>`src/eval/restaurant/semantic/runners/run-exposed-holdout-regression-analysis.ts` |

按 `git diff --numstat 60782a981` 统计非文档代码、测试和入口配置，删除 **6,297 行**、增加 **1 行**，净减 **6,296 行**。其中测试净减 **1,070 行**（包括文件末尾分隔空行 1 行，前 437 行中的全部回归内容不改）。文档、历史快照和审计账本不计入源码净减。

### 离线门禁实测

实测净提交为 `b16a6b3bc7c78b50814ca605515f4e7ff74344dc`。以下依序执行，退出码全部为 0。测试入口 0 失败、0 跳过、0 取消。

| 门禁 | 实测结果 |
| --- | --- |
| `check:worktree` | 稀疏工作树有效 |
| `typecheck` | 通过 |
| `arch:check` | 0 违规依赖、0 陈旧 allowlist（13 条保留） |
| `build` | 通过 |
| `test:worktree` | 2/2 |
| `npm test` | 1,995/1,995，104.118s |
| `eval:restaurant:semantic:fixture` | 15/15 turn，`COMPLETED` |
| `eval:restaurant:semantic:holdout:preflight`（公开空模板） | `READY_FOR_ANNOTATION`，0 sessions、0 turns、0 issues |
| `test:dom-change` | 5/5 |
| `test:browser:fixture` | Chromium 565/565（G2 5，其余 560）+ G6 160/160，完整入口 459.984s，G6 40.154s |
| `git diff --check 60782a981 HEAD` | 通过 |

默认离线历史计时为 `bc5d5ab48` **103.906s / 2,034 项**，`60782a981` 合入前离线门禁 **120.871s / 2,034 项**。本轮为 **104.118s / 1,995 项**。三次单次测量分开展示，不以墙钟差值归因删减的收益。

同一净提交首轮 `npm test` 为 1,994/1,995（108.331s）。原有 Tabelog document 429 冷却用例的 open 计数为 3，预期为 2。未改测试或源码，原输出保留，随后在同 SHA 原样复跑。

## C-1 基线分母、热点和计时

由 `git ls-files src/eval` 枚举全量。物理行包括空行和注释，未以换行结尾的末行计 1。静态数据包括 JSON、YAML、HTML、TXT、Markdown 和来源说明。`post-body-audit.mjs` 作为可执行 JS 单列。全量为 **255 文件 / 54,950 行**。静态的 07-r1 和 07-r2 合计 **16,374 行**。07-r2 进入非 Eval 默认回归。两份已暴露原件都按证据保留。

| 子目录 | 非测试 TS 文件 / 行 | 测试 TS 文件 / 行 | 静态文件 / 行 | 可执行 JS 文件 / 行 | 合计文件 / 行 |
| --- | ---: | ---: | ---: | ---: | ---: |
| restaurant/agent-loop | 45 / 7,377 | 48 / 10,072 | — | 1 / 127 | 94 / 17,576 |
| restaurant/agent-loop/cases | — | — | 10 / 1,661 | — | 10 / 1,661 |
| restaurant/agent-loop/drafts | — | — | 1 / 7 | — | 1 / 7 |
| restaurant/agent-loop/fixtures | 1 / 12 | — | 9 / 17,812 | — | 10 / 17,824 |
| restaurant/agent-loop/g6 | 29 / 2,416 | 20 / 1,267 | 2 / 12 | — | 51 / 3,695 |
| restaurant/agent-loop/runners | 33 / 5,286 | — | — | — | 33 / 5,286 |
| restaurant/diagnosis | 5 / 578 | 1 / 285 | — | — | 6 / 863 |
| restaurant/dom-change | 3 / 364 | — | — | — | 3 / 364 |
| restaurant/fact-qa | 7 / 372 | — | 1 / 25 | — | 8 / 397 |
| restaurant/search-fixture | 1 / 98 | 1 / 46 | — | — | 2 / 144 |
| restaurant/semantic | 15 / 3,302 | 4 / 867 | 10 / 2,146 | — | 29 / 6,315 |
| shared | 3 / 335 | 3 / 242 | — | — | 6 / 577 |
| 根目录 | — | — | 2 / 241 | — | 2 / 241 |
| **合计** | 142 / 20,140 | 77 / 12,779 | 35 / 21,904 | 1 / 127 | 255 / 54,950 |

`.eval-artifacts/` 仅以 `git ls-tree -r -l HEAD -- .eval-artifacts/` 读取元数据，计 **44,880 个跟踪文件 / 6,299,366,936 字节**（约 5.87 GiB）。这是按路径累加的逻辑体量，不是本机稀疏展开量或 Git 压缩占用。未展开历史，未读取 `.eval-private/`。

### 物理行数 Top 20

第 20 名有两份同为 452 行的冻结资料，表按路径稳定排序，Gold5 同分列在此。 [Gold5](../../src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold5.json)

| # | 文件 | 类型 | 物理行 |
| ---: | --- | --- | ---: |
| 1 | [src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r2.json](../../src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r2.json) | 静态资料 | 8,521 |
| 2 | [src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r1.json](../../src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r1.json) | 静态资料 | 7,853 |
| 3 | [src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts) | 测试 | 2,286 |
| 4 | [src/eval/restaurant/agent-loop/hybrid-read-composition.test.ts](../../src/eval/restaurant/agent-loop/hybrid-read-composition.test.ts) | 测试 | 1,402 |
| 5 | [src/eval/restaurant/agent-loop/diagnostic-evaluator.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.ts) | TS 实现 | 1,287 |
| 6 | [src/eval/restaurant/agent-loop/fixtures/heldout-read-reliability/recorded-routing.json](../../src/eval/restaurant/agent-loop/fixtures/heldout-read-reliability/recorded-routing.json) | 静态资料 | 1,279 |
| 7 | [src/eval/restaurant/agent-loop/native-discovery-composition.test.ts](../../src/eval/restaurant/agent-loop/native-discovery-composition.test.ts) | 测试 | 1,191 |
| 8 | `60782a981:src/eval/restaurant/agent-loop/runners/run-source-stage-probe.ts` | TS 实现 | 771 |
| 9 | [src/eval/restaurant/semantic/holdout.ts](../../src/eval/restaurant/semantic/holdout.ts) | TS 实现 | 655 |
| 10 | [src/eval/restaurant/semantic/drafts/regression-cases.txt](../../src/eval/restaurant/semantic/drafts/regression-cases.txt) | 静态资料 | 580 |
| 11 | [src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts) | TS 实现 | 571 |
| 12 | `60782a981:src/eval/restaurant/agent-loop/source-stage-probe.ts` | TS 实现 | 567 |
| 13 | [src/eval/restaurant/agent-loop/runners/browser-read-recording.ts](../../src/eval/restaurant/agent-loop/runners/browser-read-recording.ts) | TS 实现 | 556 |
| 14 | [src/eval/restaurant/agent-loop/current-development-offline.test.ts](../../src/eval/restaurant/agent-loop/current-development-offline.test.ts) | 测试 | 551 |
| 15 | [src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json](../../src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json) | 静态资料 | 550 |
| 16 | [src/eval/restaurant/agent-loop/native-fixed-source-pages.ts](../../src/eval/restaurant/agent-loop/native-fixed-source-pages.ts) | TS 实现 | 517 |
| 17 | `60782a981:src/eval/restaurant/semantic/runners/run-exposed-holdout-regression.ts` | TS 实现 | 502 |
| 18 | [src/eval/restaurant/agent-loop/cases/criterion-correspondences.json](../../src/eval/restaurant/agent-loop/cases/criterion-correspondences.json) | 静态资料 | 491 |
| 19 | `60782a981:src/eval/restaurant/semantic/exposed-regression.ts` | TS 实现 | 481 |
| 20 | [src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold4.json](../../src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold4.json) | 静态资料 | 452 |

### 既有实测单文件 Top 15

`git diff --name-only bc5d5ab48 60782a981 -- src/eval scripts package.json` 为空，复用 Slice 2 的 `final-offline-files.jsonl` 与 `final-fixture.log`。按实际 npm glob 核实 174 个默认文件，57 Eval、117 非 Eval。计时钩子另捕捉调度合同的 8 个临时伪文件名（15 条辅助记录），从分母排除。默认 Eval 文件累计 **120.829s / 655.606s，18.43%**。当次 `npm test` 进程墙钟 103.906s，默认并发 9。Top 15 的百分比以 57 个 Eval 文件累计为分母。

G6 采用独占组 `FILE_END` 记录。20 文件累计 **41.763s**，串行阶段墙钟 **41.766s**，完整 fixture 入口 **491.216s**。G6 百分比以 20 个文件累计为分母。并发下，文件累计占比**不能直接换算**为删减后的墙钟收益。C-2 应在同机同入口同并发分别测默认、G6 和完整浏览器，避免把单次波动当作提速。

#### 默认入口 Eval 时间

| # | 文件 | 秒 | 组内累计占比 |
| ---: | --- | ---: | ---: |
| 1 | [src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts) | 17.322 | 14.34% |
| 2 | `60782a981:src/eval/restaurant/agent-loop/decision-replay.test.ts` | 14.532 | 12.03% |
| 3 | `60782a981:src/eval/restaurant/agent-loop/source-stage-probe-runner.test.ts` | 12.490 | 10.34% |
| 4 | [src/eval/restaurant/agent-loop/g6-booking-composition.test.ts](../../src/eval/restaurant/agent-loop/g6-booking-composition.test.ts) | 7.550 | 6.25% |
| 5 | [src/eval/restaurant/agent-loop/native-discovery-composition.test.ts](../../src/eval/restaurant/agent-loop/native-discovery-composition.test.ts) | 6.355 | 5.26% |
| 6 | [src/eval/restaurant/agent-loop/holdout-resume.test.ts](../../src/eval/restaurant/agent-loop/holdout-resume.test.ts) | 4.808 | 3.98% |
| 7 | [src/eval/restaurant/agent-loop/live-source-health.test.ts](../../src/eval/restaurant/agent-loop/live-source-health.test.ts) | 4.409 | 3.65% |
| 8 | [src/eval/restaurant/agent-loop/g6-booking-terms-composition.test.ts](../../src/eval/restaurant/agent-loop/g6-booking-terms-composition.test.ts) | 4.238 | 3.51% |
| 9 | [src/eval/restaurant/agent-loop/independent-source-qualification.test.ts](../../src/eval/restaurant/agent-loop/independent-source-qualification.test.ts) | 3.707 | 3.07% |
| 10 | [src/eval/restaurant/diagnosis/diagnosis.test.ts](../../src/eval/restaurant/diagnosis/diagnosis.test.ts) | 3.546 | 2.93% |
| 11 | [src/eval/restaurant/agent-loop/live-preflight.test.ts](../../src/eval/restaurant/agent-loop/live-preflight.test.ts) | 2.951 | 2.44% |
| 12 | [src/eval/restaurant/agent-loop/page-refresh-recorded.test.ts](../../src/eval/restaurant/agent-loop/page-refresh-recorded.test.ts) | 2.948 | 2.44% |
| 13 | [src/eval/restaurant/agent-loop/phase2b-exit-pipeline.test.ts](../../src/eval/restaurant/agent-loop/phase2b-exit-pipeline.test.ts) | 2.683 | 2.22% |
| 14 | [src/eval/restaurant/agent-loop/holdout-certify.test.ts](../../src/eval/restaurant/agent-loop/holdout-certify.test.ts) | 2.470 | 2.04% |
| 15 | [src/eval/restaurant/agent-loop/holdout-protocol.test.ts](../../src/eval/restaurant/agent-loop/holdout-protocol.test.ts) | 2.369 | 1.96% |

本组 Top 15 累计 92.377s，占组内文件累计 76.45%。

#### G6 文件时间

| # | 文件 | 秒 | 组内累计占比 |
| ---: | --- | ---: | ---: |
| 1 | [src/eval/restaurant/agent-loop/g6/runner.test.ts](../../src/eval/restaurant/agent-loop/g6/runner.test.ts) | 11.003 | 26.35% |
| 2 | [src/eval/restaurant/agent-loop/g6/capabilities.test.ts](../../src/eval/restaurant/agent-loop/g6/capabilities.test.ts) | 10.973 | 26.27% |
| 3 | [src/eval/restaurant/agent-loop/g6/guard-reserve.test.ts](../../src/eval/restaurant/agent-loop/g6/guard-reserve.test.ts) | 5.767 | 13.81% |
| 4 | [src/eval/restaurant/agent-loop/g6/pending-review.test.ts](../../src/eval/restaurant/agent-loop/g6/pending-review.test.ts) | 3.222 | 7.71% |
| 5 | [src/eval/restaurant/agent-loop/g6/holdout-runner.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-runner.test.ts) | 3.220 | 7.71% |
| 6 | [src/eval/restaurant/agent-loop/g6/development-readiness.test.ts](../../src/eval/restaurant/agent-loop/g6/development-readiness.test.ts) | 1.617 | 3.87% |
| 7 | [src/eval/restaurant/agent-loop/g6/holdout-checkpoint.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-checkpoint.test.ts) | 1.445 | 3.46% |
| 8 | [src/eval/restaurant/agent-loop/g6/development-evidence.test.ts](../../src/eval/restaurant/agent-loop/g6/development-evidence.test.ts) | 0.790 | 1.89% |
| 9 | [src/eval/restaurant/agent-loop/g6/run-seed-remaining.test.ts](../../src/eval/restaurant/agent-loop/g6/run-seed-remaining.test.ts) | 0.743 | 1.78% |
| 10 | [src/eval/restaurant/agent-loop/g6/run-holdout.test.ts](../../src/eval/restaurant/agent-loop/g6/run-holdout.test.ts) | 0.670 | 1.60% |
| 11 | [src/eval/restaurant/agent-loop/g6/health-only.test.ts](../../src/eval/restaurant/agent-loop/g6/health-only.test.ts) | 0.648 | 1.55% |
| 12 | [src/eval/restaurant/agent-loop/g6/replay.test.ts](../../src/eval/restaurant/agent-loop/g6/replay.test.ts) | 0.508 | 1.22% |
| 13 | [src/eval/restaurant/agent-loop/g6/evaluator.test.ts](../../src/eval/restaurant/agent-loop/g6/evaluator.test.ts) | 0.330 | 0.79% |
| 14 | [src/eval/restaurant/agent-loop/g6/holdout-health.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-health.test.ts) | 0.190 | 0.46% |
| 15 | [src/eval/restaurant/agent-loop/g6/named-outlet-binding.test.ts](../../src/eval/restaurant/agent-loop/g6/named-outlet-binding.test.ts) | 0.124 | 0.30% |

本组 Top 15 累计 41.248s，占组内文件累计 98.77%。

## 依赖闭包与消费方层级

扫描全仓 `src/`、`scripts/`、`package.json`、`docs/`。索引静态和动态 import、类型导入、重导出、子进程入口、`new URL`、文件读取及目录枚举，解析字符串常量、拼接和条件分支，沿 Eval 内部传递边继续追踪。以 Git 文本搜索复核路径调用和人类 CLI。执行边与文档引用、证明关系分别标记。显式 manifest / CLI 输入允许调用者提供文件，审计追到 loader 与校验合同，无法静态枚举的运行时输入仍受保护。无静态命中不能单独用作退役依据。

### ① 生产链

- [Web 服务](../../src/server/local-web-server.ts#L47) → [web-read-artifact](../../src/eval/restaurant/agent-loop/web-read-artifact.ts#L3) → [独立 evaluator](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.ts#L28) + `shared/diagnostic-run.ts`。Pilot 默认 `KEENWAY_WRITE_READ_ARTIFACTS=0`，可配置启用且构建仍需依赖。原始 result 先落盘，evaluation/失败 sidecar 后写，Web artifact 不存对话原文或原 DOM。 [启用条件](../../src/server/local-web-server.ts#L887)
- evaluator 传递依赖包含 `diagnostic-evaluator-{forms,grounding,hard,network,outcome,preferences,prices,progress,record,resources,witness}.ts`、`criterion-correspondence.ts`、`cases/criterion-correspondences.json`、`run-stage-timings.ts` 及 `diagnosis/{experience,files,records,report}.ts`。`criterion-equivalences.yaml` 无当前执行解码，但 registry 的审核 refs 以 SHA 与条目 ID 指向它，仍保留原件。 [读档与证据登记](../../src/eval/restaurant/agent-loop/cases/README.md#criterion-correspondence-inputs)

### ② 非 Eval 现役测试、门禁与归档代码

- [Harness 真实共享组装](../../src/harness/restaurant-read-test-fixtures.ts#L8) → `hybrid-read-composition.ts` → Application/Runtime 只读路由。`runner-interruption.test.ts` 经 [子进程 fixture](../../src/harness/browser/fixtures/run-interruption.ts#L9) 调用 `runHybridReadDiagnostic`。保留中断原件、SIGTERM/SIGINT 与补评。`fixtures/replay-child.ts` 导入 `runRecordedRead`，pacing 子进程依赖相应的 IPC 端。
- [G2](../../src/harness/browser/dom-change.test.ts#L4) 和 [Agent G2](../../src/harness/browser/dom-change-agent.test.ts#L54) 直接使用 `src/eval/restaurant/dom-change/{run,classification,mutation}.ts`，保留运行独占、180 秒与显式 PASS 规则。`run.ts` 有两个组件级 allowlist，不能据此签收整链。
- [G1 绑定页 runner](../../src/harness/browser/fact-qa-runner.test.ts) → `fact-qa/{run-bound-questions,core-adapter,independent-text,bound-question-input}.ts`；浏览器 scorer 回归另直接导入 `scorer.ts`。执行与参考答案隔离。默认 scorer 检查错店、错读、敏感类别、无证据及独立引用，浏览器用例实测脚本和隐藏文字不成为证据。
- [Booking terms fixture](../../src/application/fixtures/booking-terms-composition.ts#L64) 读取 `cases/g6-development/source.json`，[条件路径](../../src/application/fixtures/booking-terms-composition.ts#L104) 读取 `outlet.html` 与 `tablecheck.html`。具名日文门店测试也读 `source.json`，`cancellation-question.json` 则在 G6 问答与 B1 组合中受测。 [具名入口](../../src/application/restaurant-named-outlet-source-names.test.ts#L70)
- [seed-batch](../../src/harness/seed-batch-recorded.test.ts#L8) 直接读 `fixtures/seed-root-causes/07-r2.json`。[录制键 fixture](../../src/harness/browser/fixtures/recording-key-scenario.ts#L12) 读 `slot1-public-map.html`。[网络门禁](../../src/harness/browser/read-network-redirect.test.ts#L425) 动态导入 `post-body-audit.mjs`；[Tabelog 查询测试](../../src/integrations/tabelog/tabelog-public-query.test.ts#L32) 和 `runner-post-exit.test.ts` 按路径读 `reviewed-public-reads.json`。录制、传输、独立证词被多个来源 fixture 共用。
- [arch:check](../../scripts/arch-check.ts#L71) 解码 [25 项 allowlist](../../src/eval/assembly-bypass-allowlist.json)，加载 `shared/evaluator-import-rule.ts`，拒绝陈旧例外。[G6 运行脚本](../../scripts/run-g6-fixtures.mjs#L8) 实际枚举目录下 20 个测试，串行接在完整 Chromium 后。
- [稀疏白名单](../../scripts/worktree-fixtures.json) 含 544 路径，均存在于基线 Git 树。用树元数据查存在性，定点读取其中 16 个历史执行脚本并沿 import 补查 4 个公开脚本 blob（`checkpoint-c-live-20261020/{child-entry,deferred-evaluation,runner-entry,transports}.ts`）。后 4 个不是白名单新增。普通原始样本与报告正文未读。
- 默认 `phase2b-exit-pipeline.test.ts:4–14` 动态导入 `phase2b-exit-pipeline-20261022/{inputs,execution,witnesses}.mjs`，并展开 `witness-admission.mjs`。默认 `diagnostic-evaluator.test.ts:949–1016` 动态导入 `.eval-artifacts/p2-0-hardening-20261015/prep/scripts/post-delivery.mjs`。`freeze.mjs` / `policy.mjs` / `hard-evidence-capture.mjs` / `evaluate-report.ts` 还有原始 manifest 和外层旧编排依赖，部分属于可恢复历史入口。C 项无应直接剔除的独占白名单条目。若后续退役默认 wrapper，C-2 应逐文件核对默认、G6 和 Replay 是否仍读，保留历史 Git 对象。

### ③ Eval 内部现役回归与④历史执行路径

- [Native discovery](../../src/eval/restaurant/agent-loop/native-discovery-composition.test.ts#L14) 走 `createLiveReadAssembly`，保留首批/后续来源、观察后 GET、日期人数与共享预算，独立 Case 和 `PRESENT_RESULTS`。`native-discovery-components.test.ts` 独立验 Router、cursor 和地址入参。
- [G6 session](../../src/eval/restaurant/agent-loop/g6/session.ts#L68) 走同一生产组装、Workspace 与 B1。`holdout-runner.ts` → `holdout-review.ts` → `diagnostic-evaluator-record.ts` 和 `diagnostic-evaluator-network.ts`；这两件同时服务 Web/本地补评，支撑独立请求与网络保真、错 scope、pending review、续跑不重跑或重复计费、S0 持久化。
- [live-case-materializer](../../src/eval/restaurant/agent-loop/live-case-materializer.ts#L7) 当前读 `e2e-cases.gold7.yaml`，同时验旧 `e2e-cases.yaml`（@6）派生 SHA；测试还读取 `docs/superseded/eval/restaurant-read-pre-alignment-2026-09-15/e2e-cases.yaml`。目录名和“历史”不能判定文件可移除。
- [semantic](../../src/eval/restaurant/semantic/regression.test.ts#L13) 有 Proposal/Compiler/Reducer 保真、Gold5、独立 boundary 标注、现役空 Holdout 模板、preflight、一次性锁与暴露后的独立回归。有当前引用的旧 Gold、标签与字面量保留，不升级历史分数。
- 9 月一次性脚本、旧 Slice CLI、完成的 C closeout 与 D1 试验外层没有找到默认/生产执行边。相同目录下的历史开放 API、归档默认输入和特殊测试按条目另判。

| 根集合 | 根数 | Eval 闭包文件数 | 闭包行数 |
| --- | ---: | ---: | ---: |
| Web 生产 | 1 | 21 | 3,983 |
| 非 Eval fixture/测试 | 44 | 87 | 20,716 |
| arch 门禁 | 1 | 2 | 283 |
| 默认 Eval | 57 | 177 | 31,582 |
| G6 | 20 | 98 | 12,250 |
| 14 个 npm CLI | 13 | 77 | 15,921 |
| 其余明确 CLI 或公开历史脚本 | 31 | 95 | 14,553 |

闭包之间有大量重叠，各列不可相加。含类型导入，目录枚举的 20 个 G6 测试以真实运行集合纳入。公开历史脚本和手工 CLI 合计一栏仅用于保留风险判断。

## 大文件用例级审计

表中行号锚定 `60782a981`。标记日期和旧版本的测试仍可能保护现役缺口。

| 文件及范围 | 失败机制与处置 |
| --- | --- |
| [diagnostic-evaluator.test.ts L63–124](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L63) | L63–77 保留 H002 损坏 Gold 未评价、批准后有效、条件与预算、原始 bytes 不变；L85–124 保留七个绑定的完整清单、双 SHA、错版本/错原件拒绝。C04 只缩 L78–81 的旧 Part A 枚举，保留 H004 作另一 Case 的实际接纳对照及 L85–124 的全量绑定，整个 Gold correction 模式仍受支持，D07。 |
| [diagnostic-evaluator.test.ts L126–417](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L126) | 精确 artifact 绑定、R2 预算作用域、历史 h003 的独立 S1/最终声明、L291–309 负向见证禁止跨请求、缺记录/坏 Gold/超时与环境失败都保留。 |
| [diagnostic-evaluator.test.ts L419–1016](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L419) | 原始 Tabelog 日期/优先级、SIGKILL、actual GET/POST/body 及观察命中、独立身份与范围、预算、L949–1016 的历史外围 GET 实际调用均保留。 |
| [diagnostic-evaluator.test.ts L1058–1738](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L1058) | TableCheck 的 ready/scoped、禁用、不同 party、后到 snapshot、真实多 offer、错误来源谱系与证据过期皆有独立后果。保留 L1338–1442 正常对照及负控、L1670–1712 重复操作与合法刷新区分。 |
| [diagnostic-evaluator.test.ts L1740–2286](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L1740) | 保留无查位 fact-only、旧 UNSPECIFIED 不替新 HARD、价格原文、错证和原始/sidecar 不覆盖。quick3、HARD32 与 C18 分别用原件验证不同义务。L2229–2248 已观察 GET 证据、L2250–2286 的 AFTER_WORK、显式窗口和实际 MIRAI 反例都保留。 |
| [hybrid-read-composition.test.ts](../../src/eval/restaurant/agent-loop/hybrid-read-composition.test.ts) 与 [native-discovery-composition.test.ts](../../src/eval/restaurant/agent-loop/native-discovery-composition.test.ts#L343) | 默认真实组装、预算实际可逾 12 次且受上界，独立 Case 并发隔离，近年 case ID 不代表旧内部实现。L854 与 L884 独立验证限额和两个会话。净减 0。 |
| `60782a981:src/eval/restaurant/agent-loop/decision-replay.test.ts` | L47–80 真 h001 两种独立控制，L82–107 任一非法 oracle 选项都失败，L109–144 捕获失败计数、静态 DOM 禁止联网/脚本，L146–178 只使用决策前可见证据。保留。 |
| [current-development-offline.test.ts L285–551](../../src/eval/restaurant/agent-loop/current-development-offline.test.ts#L285) | L285–356 第二轮升 HARD 清除旧非阻塞结果，L357–447 五个原请求的真实 Offline Hybrid， L448–478 新任务从通用组装入口运行，L479–541 真实验收与数量状态传递，L542–551 拒绝未知注册并保持产品默认目标和用户数量区别。保留。 |
| [browser-read-recording.test.ts L14–445](../../src/eval/restaurant/agent-loop/browser-read-recording.test.ts#L14) | L14–129 按同源公共 GET Grammar 保留表单、原文和坐标并脱敏，L130–182 动态包／脚本缺失与有响应分别独立失败／成功，L183–313 验证真实记录中的截图与对应状态、安全重定向、CSS 字节，L314–445 区分路径/供给声明、凭证掩码和复核绑定。保留。 |
| `60782a981:src/eval/restaurant/agent-loop/source-stage-probe-runner.test.ts` 与 [holdout-resume.test.ts L42–203](../../src/eval/restaurant/agent-loop/holdout-resume.test.ts#L42) | 包含实际路径/manifest、拒错 SHA/reader、独立预算、不能重复付费、S0 粘滞及失败补评。G6 的其他入口不足以替代。 |
| [phase2b-exit-pipeline.test.ts L7–81](../../src/eval/restaurant/agent-loop/phase2b-exit-pipeline.test.ts#L7) | L7–10、L32–41 是原批次坏输入/固定日期与后备地名；L22–31 SHA 先于 YAML、L42–56 原始 quote 和禁写/错 scope、L58–81 S0/见证时效/缺评审停批仍有现役义务。见 D04。 |
| [semantic/regression.test.ts L13–80](../../src/eval/restaurant/semantic/regression.test.ts#L13) | C05 仅去 L40 重复的同一目标读取，实际 SR03-T02 目标与 Draft 不持久化依据、L54–79 冻结 Gold3/4 和已批准 Gold5 15 个标签照验。 |
| [G6 runner](../../src/eval/restaurant/agent-loop/g6/runner.test.ts)、[capabilities](../../src/eval/restaurant/agent-loop/g6/capabilities.test.ts) 与 [guard-reserve](../../src/eval/restaurant/agent-loop/g6/guard-reserve.test.ts) | 主要时间来自真实组装、B1 同店时段链接、预约动作阻断、预算与录制。各测试独立门禁，净减 0。 |

## 14 个 npm 入口与诊断脚本

`probe:source-connectivity` 为生产运维，排除。闭包列含根文件及可静态定位的 Eval 传递依赖。显式付费/Live/私有开关遵循既有权限，本轮只核对源码。

| npm 入口 | 执行文件 | 闭包文件数 | 结论／用途 |
| --- | --- | ---: | --- |
| `eval:restaurant:semantic:deepseek` | [run-deepseek-regression.ts](../../src/eval/restaurant/semantic/runners/run-deepseek-regression.ts) | 10 | A · 现役 Gold5、独立 scorer / regression / shared 真实模型门禁。显式付费，默认测试不替代此入口。 |
| `eval:restaurant:semantic:fixture` | [run-fixture.ts](../../src/eval/restaurant/semantic/runners/run-fixture.ts) | 10 | A · Gold5 本地固定 Proposal→Compiler→Reducer，fixture interpreter 和独立 scorer，无授权模型依赖。 |
| `eval:restaurant:semantic:holdout:preflight` | [run-holdout-preflight.ts](../../src/eval/restaurant/semantic/runners/run-holdout-preflight.ts) | 3 | A · 同一 `holdout.ts`，空模板/私有路径预检、标注与污染状态。只按需要和授权检查私有路径。 |
| `eval:restaurant:semantic:holdout:preflight:complete` | [run-holdout-preflight.ts](../../src/eval/restaurant/semantic/runners/run-holdout-preflight.ts) | 3 | A · 同 preflight，`--require-complete` 才允许完整化校验，空模板不能签收正式 baseline。 |
| `eval:restaurant:semantic:holdout:baseline` | [run-holdout.ts](../../src/eval/restaurant/semantic/runners/run-holdout.ts) | 11 | A · 私有 Clean 一次性运行，dataset SHA、显式许可、先落不可覆盖锁、独立 scorer。 |
| `eval:restaurant:semantic:holdout:exposed-regression` | `60782a981:src/eval/restaurant/semantic/runners/run-exposed-holdout-regression.ts` | 12 | A · 已暴露数据只能产新的非基线记录，同/异 SHA 的 cohort、许可和版本隔离。 |
| `eval:restaurant:semantic:holdout:exposed-regression:analyze` | `60782a981:src/eval/restaurant/semantic/runners/run-exposed-holdout-regression-analysis.ts` | 11 | A · 离线分析既有暴露结果，依赖 `exposed-regression` 与实际 Gold 关系。保留边界且不新发模型。 |
| `eval:restaurant:agent-loop:hybrid-live-read` | [run-hybrid-live-read.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts) | 39 | B02 · 真实只读 Hybrid 与显式许可，composition、preflight、recorder、独立 evaluator；中断子 fixture 共享导出。 |
| `eval:restaurant:agent-loop:fixed-source-model` | [run-current-development-fixed-source-model.ts](../../src/eval/restaurant/agent-loop/runners/run-current-development-fixed-source-model.ts) | 37 | D01 · 当前固定来源真实模型入口，注册 case/条件每次独立；默认用例共享 fixture、journal 和 evaluator。 |
| `eval:restaurant:agent-loop:native-fixed-source-model` | [run-native-fixed-source-model.ts](../../src/eval/restaurant/agent-loop/runners/run-native-fixed-source-model.ts) | 36 | A · H001 native 固定来源/含动态本地浏览器，兼顾真实模型和实际生产组装；finalization、registry、记录公平比较。 |
| `eval:restaurant:fact-judgment:locality-matrix` | [run-locality-fact-judgment-matrix.ts](../../src/eval/restaurant/agent-loop/runners/run-locality-fact-judgment-matrix.ts) | 6 | A · 已暴露 locality/negative 条件矩阵，独立 scoring 与离线控制保留；显式执行前冻结。命令自身有 1 条组件 bypass。 |
| `eval:restaurant:agent-loop:artifact` | [run-hybrid-artifact-evaluation.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-artifact-evaluation.ts) | 24 | A / D07 · 补评 result/manifest 及旧已批准 correction。当前独立 evaluator、记录、network、calibration/witness，旧 correction 退出须单审。 |
| `probe:restaurant:browser:read` | [run-browser-read-probe.ts](../../src/eval/restaurant/agent-loop/runners/run-browser-read-probe.ts) | 9 | A · 单公开导航的浏览器健康探针，非 Agent/库存签收。Runtime Factory + browser-read-probe + preflight，独立用例及 2 个组件例外。 |
| `probe:restaurant:source-stage` | `60782a981:src/eval/restaurant/agent-loop/runners/run-source-stage-probe.ts` | 12 | A · 单来源分阶段 manifest + 作用域、计划与受控执行。source-stage 模块、runner 的真实文件路径和默认反例不可连拆，有具体 allowlist。 |


### scripts/ 诊断逐项

| 脚本与行数 | 当前用途、依赖和决定 |
| --- | --- |
| `60782a981:scripts/extract-semantic-targeted-repair.ts`（127） | 一次性读取旧故障并输出详情。旧 field-scope、rule-expression 读冻结 result，未 import 此脚本。C01。 |
| `60782a981:scripts/run-party-size-supplement-diagnostic.ts`（62） | 9 月单轮人数补输 wire gate。现役控制保留明确/列举数量、开放请求不擅补。C01。 |
| `60782a981:scripts/run-semantic-field-scope-diagnostic.ts`（590） | 9 月冻结 repair、lock/账本与字段范围试验；party-position 读其 result。当前入口各自保留受控模型、锁和历史作用域。C01。 |
| `60782a981:scripts/run-semantic-party-position-diagnostic.ts`（366） | 单一冻结 field-scope result 的排列比较。现役续接、显式更改和命名范围有原生产及回归测试，旧 sweep 义务完成。C01。 |
| `60782a981:scripts/run-semantic-rule-expression-diagnostic.ts`（159） | 读固定 9 月 repair，旧 A/B Prompt 试验。当前 Prompt 比较改用同 SHA 的授权新批次。C01。 |
| `60782a981:scripts/run-semantic-strength-contract-diagnostic.ts`（61） | 一次性 strength wire 诊断。现役 ASSERT、极性、冲突和评分分别由当前路径覆盖。C01。 |
| [live-preflight.ts](../../scripts/live-preflight.ts)（39） | 独立网络诊断 CLI，经同名 Eval 实现走有效环境与预算，核心有默认测试并被 Hybrid、Browser Probe 和固定来源复用。保留。C02 若获批再核验是否仅删除 `BROWSER_CASE_SLICE` 枚举，未计收益。 |
| [replay-network-check.py](../../scripts/replay-network-check.py)（43） | Linux 普通用户 net namespace 的父子接收端独立验证，无 npm 接线。D06。 |

保留 [语义 interpreter 的人数与范围反例](../../src/domains/restaurant/semantic-interpreter.test.ts#L205)、[Compiler 的 strength/极性与冲突控制](../../src/domains/restaurant/semantic-compiler.test.ts#L353) 和 [现役语义闭环](../../src/eval/restaurant/semantic/regression.test.ts#L13)。这些保护合同，不证明当前模型复现旧实验的分数。旧批准、报告、输入版本与原实测数据按历史 Git SHA 恢复。

## A/B/C/D 决策与净减估计

| 类别 | 本轮建议 | 预计物理行净减 |
| --- | --- | ---: |
| A 现役必留及原始证据 | 生产链、运行门禁、实际组装、现役业务 oracle、公开冻结证据及私有协议。 | 0 |
| B 解耦或明确保留 | Web artifact、Hybrid/Harness 的最小边界和共享录制。移动/改名不计减法。 | 0 |
| C 可直接退役或删减 | 停用历史专用 wrapper 与两处测试重复，保留原始证据。 | 约 1,870 |
| D 用户拍板 | 灰区逐条二选一，保留现状时为 0。条件估计互不简单求和。 | 当前 0 |

C 合计由 `src/eval/` 可执行与测试 **484 行**、`scripts/` **1,365 行**及联动 allowlist **21 行**构成。预计无需补测已退出的旧批次，保留的用例见下表。未计备选白名单下降、封存文件、跨路径搬运和 C-2 新验证，实施净额另报。绝大多数 C 行位于当前门禁未调用的脚本，不能把源码瘦身报为测试提速。**本轮实际删除 0 行**。

### A · 必留

上述生产链及非 Eval 门禁/fixture、在默认/G6 执行并能独立检错的组装与语义回归都留存。模块附录里标为“证据/索引”的既有 README、草案、历次 Gold 和 provenance 按资料留存，不能提升为 current gate 或 Clean Holdout。只有有证据的条目例外。

### B · 解耦或明确保留边界

| 项 | 当前消费与迁移后的验证 |
| --- | --- |
| B01 [web-read-artifact.ts](../../src/eval/restaurant/agent-loop/web-read-artifact.ts)（32 行）与 evaluator | 先纠正文档的 Runtime 方向。若移动到 server 私有诊断，保持原 result、sidecar、低敏与只读输出格式。`local-web-server.test.ts` 保留实际 Web 产物路径，独立 evaluator 测试保持同请求/原证据。预计净减 0。 |
| B02 [run-hybrid-live-read.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts)（571 行）和 [hybrid-read-composition.ts](../../src/eval/restaurant/agent-loop/hybrid-read-composition.ts) | npm 用 CLI，非 Eval `runner-interruption` 使用导出并进行真实子进程的中断接线。只有确认旧 CLI 可退时才先拆下共享 composition/结算，保留 SIGINT/SIGTERM、artifact 与补评。预计净减 0。 |
| B03 [browser-case-slice-evidence.ts](../../src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts)（390 行） | 与 C02 区分。`observed-get-form`、`g6-source-read-check`、`browser-read-replay`、`request-timeline`、独立 evaluator 与 G6 共用脱敏记录与观察。先保留，未来只改所有 import 的落点不得降低覆盖。预计净减 0。 |

B 项没有白名单项或 allowlist 自动退役；真正迁移时更新引用并逐入口核对。

### C · 建议直接退役或删减

| 条目及精确范围 | 消费、对应验证与联动 | 预计净减 |
| --- | --- | ---: |
| C01 上表六个 9 月 `scripts/` 全文件 | 无 npm/default/当前 Eval 执行引用。历史命令与这些工具读取的已封存 result 按旧 SHA 保留。现役领域/回归不变量按上表保持。无独占白名单、allowlist、npm 项。 | 1,365 |
| C02 `60782a981:src/eval/restaurant/agent-loop/runners/run-browser-case-slice.ts` L1–181 | 9 月旧计划仅以预给候选验证 Adapter 前缀。未找到 npm/default 或非 Eval 入口消费 CLI。`source-stage-probe-runner.test.ts` 保留实际阶段/错误；`native-discovery-composition.test.ts` 保留真实组装，`browser-case-slice-evidence.ts` 留存。同步删除此 CLI 各一条 TableCheck、Tabelog allowlist（14 行）。无独占白名单。 | 195 |
| C03 `60782a981:src/eval/restaurant/agent-loop/runners/run-c-closeout-live.ts` L1–158 | C closeout 固定批次外层完成且无 npm/default/import 消费。留 `run-g6.ts`、`g6/runner.ts`、`source-read-check.ts`、budget、当前 transport 和 preflight。实际 runner 的录制、独立计费与只读保护仍跑 G6。仅退旧编排，无白名单或 allowlist 独占项。 | 158 |
| C04 [diagnostic-evaluator.test.ts L78–81](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts#L78) | 保留 H004 以两行直接调用/断言替换旧四行循环，能继续抓只给 H002 特判的错误。去掉 H001、Kagurazaka、Nakameguro 三个重复旧执行。L63–77 保留实际 H002、输入原字节、L85–124 保留七个原始绑定及两端 SHA、错版本/错归属拒绝。原 CLI、产物和白名单均保留。 | 2 |
| C05 [semantic/regression.test.ts L40](../../src/eval/restaurant/semantic/regression.test.ts#L40) | 默认测试重复断言 SR03-T02 同一目标；L36–39 有实际产出的 Gold/草稿/类别，L54–79 独立比对 Gold4/5 原件与已批准变更。无样本、allowlist 或 CLI 变更。 | 1 |
| C06 `60782a981:src/eval/restaurant/agent-loop/runners/run-d1-fact-judgment-controls.ts` L1–107 与 `60782a981:src/eval/restaurant/agent-loop/d1-fact-judgment-controls.ts` L1–35 | 10 月单次冻结试验的入口和计划数据，只由同组与历史账本引用。旧计划未形成 Prompt@10 质量签收。当前证据范围与负向三分仍由 `category-negative-fact-judgment-matrix*.test.ts`、`locality-fact-judgment-matrix*.test.ts`、生产 `model-fact-judgment.test.ts` 和 evaluator L1306–1331 验。只退旧专用运行入口；同步一条 `model-fact-judgment.ts` allowlist（7 行），无独占白名单或 npm 项。 | 149 |

### D · 需拍板的灰区

| 项 | 当前消费者和独立保护 | 二选一及条件净减 |
| --- | --- | --- |
| D01 `src/eval/restaurant/agent-loop/runners/run-current-development-fixed-source-model.ts` L1–116 和 `package.json` 的 `fixed-source-model` | npm 和 Eval Skill §8 现役；`fixed-source-case-*` 与 `current-development-offline.test.ts` 持有注册/验收。native CLI 的实际浏览器选路不等于旧固定来源 registry 的分母。 | 保留两个（0）或统一入口。保住同输入、验收 sidecar 和 normal/failing control，预留 30–60 行，条件净减 57–87。共用 fixture 不连带删除。 |
| D02 `src/eval/restaurant/agent-loop/runners/run-recorded-stage-timings.ts` L1–53 | 无自动执行，符合 Eval Skill §2 的离线取数。`run-stage-timings.ts` 及 `diagnostic-evaluator.test.ts:11–34` 验独立计时，单独 CLI 有 manifest/SHA 和独立写路径。 | 保留（0）或合并到 artifact CLI，保住冻结绑定与失败/分母。预留 20–35 行，净减 18–33。 |
| D03 `src/eval/restaurant/agent-loop/runners/{run-current-observation-replay,run-d4-model-only-observations,run-d4-search-stall-replay,run-d8-model-only-observations,run-seed-recorded-prompts}.ts` 全文件共 301 行 | 无 npm 自动入口。D4 transport competition、D8 单帧、seed 公开脱敏 witness 仍可能是 3e 验证材料。`run-observed-source-replay.ts`、`run-decision-replay.ts` 只覆盖各自录制。07-r2 仍有默认独立消费者。 | 保留专用复现（0），或确认通用入口与获准素材能保留具体失败后归并。预留 90–140 行对照，净减 161–211。 |
| D04 `src/eval/restaurant/agent-loop/phase2b-exit-pipeline.test.ts` L1–81 与 `scripts/worktree-fixtures.json` L258–269 | 现役 default 动态执行旧 `.mjs`。SHA 先于 YAML、非法字段、禁写、预算、见证及待判词停批须先逐段迁移到 `holdout-commitment.test.ts`、`holdout-resume.test.ts`、`g6/holdout-checkpoint.test.ts` 或独立 evaluator。 | 保留默认可执行审计（0）或冻结旧管线并携必要负控退出。预留 40–70 行，净减 11–41，独占白名单可另核 0–12 行，归档原件保留。 |
| D05 `src/eval/restaurant/fact-qa/run-real-question.ts` L1–54 | `fact-qa/README.md` 仍描述真实模型单槽，旧 102-trial 批次已完。G1 bound-page fixture/scorer 只证明离线，不能代替真实问答质量。 | 下一轮仍需单槽则保留（0），或将旧入口留历史并新立 G1 执行。扣 2–6 行入口说明，条件净减 48–52。 |
| D06 `scripts/replay-network-check.py` L1–43 | 无 npm/实际浏览器默认引用。Linux 父子接收端隔离和 Chromium 路由拦截并非同一机制。 | 保留 Linux 独立证据入口（0）或确认只作历史见证，迁短指针后净减 38–43。 |
| D07 `diagnostic-evaluator.test.ts` L63–124、`calibration-inputs.ts` 和 `runners/run-hybrid-artifact-evaluation.ts` 中 `--gold-corrections` | 现役补评 CLI 仍公开接受已批准 rev2，分开核原/修 SHA。Web 通常不传 correction。旧报告补评与普通冻结包的独立失败义务不能混同。 | 保留旧批准补评（0）或明确降为历史入口，才可按精确模式切出，确保普通冻结包/错误 SHA 的回归仍在。未批准退出前估算 0，与 C04 不叠加。 |

## 五份 Eval 文档债务

| 文档 | 精确差异与 C-2 动作 |
| --- | --- |
| [Eval Skill rev 2.20](../skills/eval/SKILL.md#1-四层结构) | L32 Phase 1 Playbook 旧路径未跟踪，现存原件在 `docs/superseded/plans/AGENT-WEB-OPERATION-PHASE-1-PLAYBOOK.md`。L180 evaluator @36 / rubric @31，L266 还写 @32/@28；实际 @37/@32，G6 实际 `phase3b-g6-evaluation@10`，L245 的 @6 为演进。全篇 L1–281 原样封存。§0–6 四层、独立 oracle、最小样本、冻结/污染与安全硬规则保真；§7.1 的版本里程碑、§8 早期覆盖移入归档，现役核验保留 `#7-执行结果的独立核验`（Test Skill 直接引用）。 |
| [Browser Read Diagnostics rev 0.21](../harness/BROWSER-READ-DIAGNOSTICS.md) | L8 Recorder @6 与源码一致。L33–48 `source-stage-probe@5` 改以现役 @6、manifest runtime/实际枚举为准。L11–31 为旧 P1-F/T1 现场，L71–120 混有已失时效的配置与单次证据，L151–213 为旧沿革。全篇先逐字节封存，再保留分阶段探针、Record/Replay、实验停止点、证据映射的锚点和本机/云端有效隔离。 |
| [Eval Modules README](../../src/eval/README.md) | L3 的 Runtime 无依赖说法与 Web 可选诊断实际链矛盾。L35–39 的旧 @3/@12/Gold3/scorer3 指回 **Proposal schema 4、Prompt v29、Gold5、scorer 4**，Holdout dataset 2 仍有效。L59 将现役 @6 改成 `e2e-cases.gold7.yaml/@7`，保留旧派生 @6 兼容说明。L23 的语义 Runner 门禁分成默认测试、显式 fixture、付费与私有入口。 [Proposal](../../src/domains/restaurant/semantic-proposal.ts#L8) · [Scorer](../../src/eval/restaurant/semantic/scorer.ts#L17) |
| [Semantic Holdout](../harness/RESTAURANT-SEMANTIC-HOLDOUT.md#当前状态) | L12 将“当前 @8”指回当前 Prompt v29，保留同句历史首次运行 @4、15 session / 25 turn / 0 issue。L73–83 比较 cohort、双开关、同/异 Gold SHA、开始锁、原 run 不覆盖规则继续保留。 |
| [Eval Corpus Catalog](../harness/RESTAURANT-EVAL-CORPUS-CATALOG.md#使用边界与污染声明) | L33 将现役标注从冻结 v2 链到实际 `goal-boundary-annotations.json`（@3）。L63 应从 `PRAXIS_G2_REQUIRE_PASS=1` 改为 `KEENWAY_G2_REQUIRE_PASS=1`，`test:dom-change` 命令仍存在。L44–45 `3e-dev-01/02` 和安全配对维持 draft，L55–63 每日哨兵维持候选，需机器定义、独立验证和冻结 SHA 才晋升。 [现役开关](../../src/harness/browser/dom-change.test.ts#L30) |

封存前 SHA-256 为 Eval Skill `bdd04c1c62c76744207b16454c7ba4f6e95891d42389fcf34abd6c46762d6974`，Browser Read Diagnostics `c760f7b98f8905b13abb2c067ba5b75582f4050922e44f27e4a925e0ef04be39`。C-2 在 `docs/superseded/` 保存整份原字节并登记 `60782a981`、原路径、SHA 和接班入口。注释/状态不写入快照。本轮用 Git tree 核对五份文档的相对路径，只有 Eval Skill L32 的目标缺失。

Phase 3c/3d/3e 需要补齐：

1. 区分静态 DOM、实际本机 Chromium、完整 Replay 与远端 Cloudflare Browser Run/CDP。按审计证据验 Worker 跨进程 RPC、导航/表单收据与生命周期。录制缺依赖保留 `NOT_REPLAYABLE`/`NO_COVERAGE`。 [3d 部署](../architecture/CLOUDFLARE-DEPLOYMENT.md)
2. 对齐 Keenway Pilot Web、G1 带来源引用的回答与 B1 仅可信交接，分别记录源证据、用户可见结论、离站和授权边界。本机 fixture 只证明实际运行的相应链路。 [用户流程](../product/USER-FLOWS.md) · [餐厅契约](../domains/RESTAURANT-BOOKING.md)
3. `firstCardMs` 是服务端从本次读取开始到首次卡片标记的时间，终态已有卡而无标记可回退总时长，About 不填。与原始证据齐全、浏览器实际展示、总耗时分开报告，记清回退和缺数据。三张目标的止损、91 秒超时及跨洋 CDP 延迟以 3e 证据为准。 [计时](../../src/application/pilot-read-quota.ts#L83) · [实际调用](../../src/application/persistent-restaurant-agent.ts#L1525) · [3e 待验](../STATUS.md#下一阶段)

## C-2 放行前验证

先做 C 的明确范围，保留历史 Git 恢复入口与现役安全负控。按实际入口跑离线计时、源码与组装检查，验证 allowlist 无陈旧项及稀疏白名单实需。没有授权或原始证据时，不执行付费、Live、私有数据或质量重估。旧历史资料的不可变 SHA 不与改后实测混报。

## 附录 A · 外部执行与冻结脚本入边

列路径和行号，传递闭包见附录 B。文档引用与实际读取不混算；历史命令边按源文档及生命周期处置。

| 外部消费者 | Eval 目标与调用行号 |
| --- | --- |
| `.eval-artifacts/checkpoint-c-live-20261020/deferred-evaluation.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 2 |
| `.eval-artifacts/checkpoint-c-live-20261020/evaluate-report.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator-grounding.ts` ← 6<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator-hard.ts` ← 12<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator-network.ts` ← 5<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator-witness.ts` ← 7<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 4<br>`src/eval/restaurant/agent-loop/run-stage-timings.ts` ← 8 |
| `.eval-artifacts/checkpoint-c-live-20261020/holdout-exit-20261022/continuation-20261022/extract-wordings.ts` | `src/eval/restaurant/agent-loop/criterion-correspondence.ts` ← 3 |
| `.eval-artifacts/checkpoint-c-live-20261020/runner-entry.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 33<br>`src/eval/restaurant/agent-loop/evaluation-location-selection.ts` ← 29<br>`src/eval/restaurant/agent-loop/hybrid-live-artifact.ts` ← 31<br>`src/eval/restaurant/agent-loop/hybrid-read-composition.ts` ← 30<br>`src/eval/restaurant/agent-loop/live-case-materializer.ts` ← 27<br>`src/eval/restaurant/agent-loop/live-evaluation-location.ts` ← 28<br>`src/eval/restaurant/agent-loop/live-preflight.ts` ← 38<br>`src/eval/restaurant/agent-loop/live-run-deadline.ts` ← 34<br>`src/eval/restaurant/agent-loop/run-stage-timings.ts` ← 5<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 36<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 37<br>`src/eval/restaurant/agent-loop/source-data-preflight.ts` ← 4<br>`src/eval/shared/diagnostic-run.ts` ← 35 |
| `.eval-artifacts/checkpoint-c-live-20261020/transports.ts` | `src/eval/restaurant/agent-loop/live-case-materializer.ts` ← 77<br>`src/eval/restaurant/agent-loop/live-preflight.ts` ← 5<br>`src/eval/restaurant/agent-loop/post-body-audit.mjs` ← 12<br>`src/eval/restaurant/agent-loop/source-data-preflight.ts` ← 6 |
| `scripts/arch-check.ts` | `src/eval/assembly-bypass-allowlist.json` ← 73<br>`src/eval/shared/evaluator-import-rule.ts` ← 3 |
| `scripts/live-preflight.ts` | `src/eval/restaurant/agent-loop/live-preflight.ts` ← 3 |
| `scripts/run-g6-fixtures.mjs` | `src/eval/restaurant/agent-loop/g6/` ← 8, 9 |
| `src/application/fixtures/booking-terms-composition.ts` | `src/eval/restaurant/agent-loop/cases/g6-development/outlet.html` ← 104<br>`src/eval/restaurant/agent-loop/cases/g6-development/source.json` ← 64<br>`src/eval/restaurant/agent-loop/cases/g6-development/tablecheck.html` ← 104 |
| `src/application/restaurant-named-outlet-source-names.test.ts` | `src/eval/restaurant/agent-loop/cases/g6-development/source.json` ← 70, 81 |
| `src/harness/browser/browser-read-discovery.test.ts` | `src/eval/restaurant/agent-loop/name-resolution-method-a.ts` ← 46<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 13 |
| `src/harness/browser/browser-read-named-query.test.ts` | `src/eval/restaurant/agent-loop/runners/replay-read-recording.ts` ← 11 |
| `src/harness/browser/browser-read-page-controls.test.ts` | `src/eval/restaurant/agent-loop/browser-read-probe.ts` ← 7 |
| `src/harness/browser/browser-read-replay.test.ts` | `src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 12<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 11 |
| `src/harness/browser/browser-read-request-binding.test.ts` | `src/eval/restaurant/agent-loop/current-development-fixed-sources.ts` ← 291<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 289<br>`src/eval/restaurant/agent-loop/hybrid-read-composition.ts` ← 288<br>`src/eval/restaurant/agent-loop/live-case-materializer.ts` ← 290<br>`src/eval/restaurant/agent-loop/native-fixed-source-pages.ts` ← 232, 281<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 282 |
| `src/harness/browser/browser-read-tabelog.test.ts` | `src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 74 |
| `src/harness/browser/dom-change-agent.test.ts` | `src/eval/restaurant/dom-change/mutation.ts` ← 4<br>`src/eval/restaurant/dom-change/run.ts` ← 54 |
| `src/harness/browser/dom-change-mutation.test.ts` | `src/eval/restaurant/dom-change/mutation.ts` ← 4 |
| `src/harness/browser/dom-change.test.ts` | `src/eval/restaurant/dom-change/classification.ts` ← 5<br>`src/eval/restaurant/dom-change/run.ts` ← 4 |
| `src/harness/browser/entry-document-retry.test.ts` | `src/eval/restaurant/agent-loop/g6/live-transports.ts` ← 5<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 7<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 8 |
| `src/harness/browser/fact-qa-runner.test.ts` | `src/eval/restaurant/fact-qa/core-adapter.ts` ← 8<br>`src/eval/restaurant/fact-qa/run-bound-questions.ts` ← 7, 76<br>`src/eval/restaurant/fact-qa/run.ts` ← 9 |
| `src/harness/browser/fact-qa-scoring.test.ts` | `src/eval/restaurant/fact-qa/independent-text.ts` ← 3<br>`src/eval/restaurant/fact-qa/scorer.ts` ← 4 |
| `src/harness/browser/fixtures/pacing-child.ts` | `src/eval/restaurant/agent-loop/runners/eval-pacing.ts` ← 2 |
| `src/harness/browser/fixtures/pacing-static-child.ts` | `src/eval/restaurant/agent-loop/runners/eval-paced-transports.ts` ← 3<br>`src/eval/restaurant/agent-loop/runners/eval-pacing.ts` ← 2 |
| `src/harness/browser/fixtures/recording-key-scenario.ts` | `src/eval/restaurant/agent-loop/fixtures/slot1-public-map.html` ← 12<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 5<br>`src/eval/restaurant/agent-loop/runners/replay-read-recording.ts` ← 6 |
| `src/harness/browser/fixtures/replay-child.ts` | `src/eval/restaurant/agent-loop/runners/run-recorded-read.ts` ← 5 |
| `src/harness/browser/fixtures/run-interruption.ts` | `src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts` ← 9 |
| `src/harness/browser/g6-source-read-check.test.ts` | `src/eval/restaurant/agent-loop/g6/source-read-check.ts` ← 7<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 6 |
| `src/harness/browser/live-source-health.test.ts` | `src/eval/restaurant/agent-loop/live-source-health.ts` ← 9<br>`src/eval/restaurant/agent-loop/source-data-preflight.ts` ← 11 |
| `src/harness/browser/native-static-transport.test.ts` | `src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 11 |
| `src/harness/browser/observed-get-form.test.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator-forms.ts` ← 4<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator-record.ts` ← 3<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 1<br>`src/eval/restaurant/agent-loop/runners/browser-request-timeline.ts` ← 2 |
| `src/harness/browser/pacing-static-resources.test.ts` | `src/eval/restaurant/agent-loop/runners/eval-pacing.ts` ← 7 |
| `src/harness/browser/pacing-transport.test.ts` | `src/eval/restaurant/agent-loop/runners/eval-pacing.ts` ← 7<br>`src/eval/restaurant/agent-loop/runners/run-paced-hybrid-read-child.ts` ← 8 |
| `src/harness/browser/read-network-redirect.test.ts` | `src/eval/restaurant/agent-loop/post-body-audit.mjs` ← 102, 103, 425<br>`src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 524<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 385, 424<br>`src/eval/restaurant/agent-loop/source-data-preflight.ts` ← 60 |
| `src/harness/browser/recorded-reference.test.ts` | `src/eval/restaurant/agent-loop/runners/recorded-browser-decision.ts` ← 6 |
| `src/harness/browser/replay-missing-response.test.ts` | `src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 7<br>`src/eval/restaurant/agent-loop/runners/replay-read-recording.ts` ← 8 |
| `src/harness/browser/request-timeline.test.ts` | `src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts` ← 11<br>`src/eval/restaurant/agent-loop/runners/browser-read-recording.ts` ← 9 |
| `src/harness/browser/runner-interruption.test.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 7 |
| `src/harness/browser/runner-pacing.test.ts` | `src/eval/restaurant/agent-loop/runners/eval-pacing.ts` ← 7 |
| `src/harness/browser/runner-post-exit.test.ts` | `src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json` ← 15, 36, 56<br>`src/eval/restaurant/agent-loop/runners/eval-post-exit.ts` ← 9<br>`src/eval/restaurant/agent-loop/runners/run-paced-hybrid-read.ts` ← 8 |
| `src/harness/browser/runner-replay.test.ts` | `src/eval/restaurant/agent-loop/runners/replay-read-recording.ts` ← 8 |
| `src/harness/browser/tablecheck-shop-read.test.ts` | `src/eval/restaurant/agent-loop/g6/source-read-check.ts` ← 11 |
| `src/harness/r2-scope-recorded.test.ts` | `src/eval/restaurant/agent-loop/g6/source-document.ts` ← 2 |
| `src/harness/restaurant-execution-router.test.ts` | `src/eval/restaurant/agent-loop/live-evaluation-location.ts` ← 7 |
| `src/harness/restaurant-read-test-fixtures.ts` | `src/eval/restaurant/agent-loop/hybrid-read-composition.ts` ← 8 |
| `src/harness/restaurant-time-reserve.test.ts` | `src/eval/restaurant/agent-loop/live-evaluation-location.ts` ← 6 |
| `src/harness/same-outlet-candidate-merge-recorded.test.ts` | `src/eval/restaurant/agent-loop/g6/source-document.ts` ← 90 |
| `src/harness/seed-batch-recorded.test.ts` | `src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r2.json` ← 8 |
| `src/harness/seed-discovery-recorded.test.ts` | `src/eval/restaurant/agent-loop/g6/source-document.ts` ← 4 |
| `src/integrations/restaurant-facts/category-evidence-recorded.test.ts` | `src/eval/restaurant/agent-loop/g6/qualification-evidence.ts` ← 8 |
| `src/integrations/tabelog/tabelog-public-query.test.ts` | `src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json` ← 33<br>`src/eval/restaurant/agent-loop/diagnostic-evaluator-network.ts` ← 6 |
| `src/server/local-web-server.test.ts` | `src/eval/restaurant/agent-loop/diagnostic-evaluator.ts` ← 47 |
| `src/server/local-web-server.ts` | `src/eval/restaurant/agent-loop/web-read-artifact.ts` ← 47 |

另有 52 份文档、187 行路径与命令引用。以下为反查目录，历史记录的精确命令仍依原提交，不是当前接线。

| 文档（含历史） | 相关行号 |
| --- | --- |
| `docs/INDEX.md` | 81 |
| `docs/REPOSITORY-CONVENTIONS.md` | 91, 126, 127 |
| `docs/architecture/RESTAURANT-READ-EXECUTION-DESIGN.md` | 235, 274 |
| `docs/decisions/0026-concrete-visit-goal-and-reception-semantics.md` | 9 |
| `docs/decisions/0029-criterion-strength-and-nonblocking-preferences.md` | 65 |
| `docs/decisions/0030-restaurant-category-negative-eligibility.md` | 36 |
| `docs/harness/BROWSER-READ-DIAGNOSTICS.md` | 35, 99, 104, 144, 145 |
| `docs/harness/GOLDEN-SCENARIOS.md` | 16, 106 |
| `docs/harness/HARNESS-DESIGN.md` | 16 |
| `docs/harness/RESTAURANT-EVAL-CORPUS-CATALOG.md` | 8, 33, 49, 50, 53, 63, 69 |
| `docs/harness/RESTAURANT-SEMANTIC-HOLDOUT.md` | 8, 77, 80 |
| `docs/history/BROWSER-AGENT-RESTAURANT-P0-P4-DELIVERY-2026-09-16.md` | 90, 94 |
| `docs/history/BROWSER-CASE-SLICE-PLAN-2026-09-29.md` | 4, 29, 35 |
| `docs/history/BROWSER-CONVERGENCE-H001-PLAN-2026-09-30.md` | 57 |
| `docs/history/BROWSER-SHARED-INDEPENDENT-REVIEW-2026-09-29.md` | 86 |
| `docs/history/DEVLOG-2026-08-to-11.md` | 2047, 2199, 2200, 2236, 2248, 2255, 2380, 2586, 2781 |
| `docs/history/EXECUTION-CORRECTNESS-2026-09-24.md` | 6 |
| `docs/history/H001-NATIVE-DOWNSTREAM-2026-09-29.md` | 44, 54 |
| `docs/history/H001-NATIVE-DOWNSTREAM-INDEPENDENT-REVIEW-2026-09-29.md` | 27 |
| `docs/history/H001-NATIVE-INDEPENDENT-REVIEW-2026-09-29.md` | 8 |
| `docs/history/H001-NATIVE-STAGE2-PREFLIGHT-2026-09-29.md` | 16, 18 |
| `docs/history/H001-TEPPEN-QUERY-CAPTURE-2026-09-30.md` | 25 |
| `docs/history/H005-CATEGORY-NEGATIVE-REVIEW-2026-09-20.md` | 6 |
| `docs/history/READ-PATH-REVIEW-2026-09-12.md` | 47, 62 |
| `docs/history/REGRESSION-TEST-DEFENSE-REPORT-2026-09-17.md` | 42 |
| `docs/history/SEMANTIC-CONTRACT-V6-IMPLEMENTATION-2026-09-18.md` | 81, 82 |
| `docs/history/TEST-EVAL-SKILL-REVIEW-2026-09-24.md` | 7 |
| `docs/history/TEST-LOG-2026-08-to-11.md` | 1339, 1625, 1794, 1809, 1871, 1917, 1984, 1998, 2004, 2005, 2037, 2053, 2069, 2085, 2101, 2117, 2132, 2152, 2250, 2251, 2252, 2474, 2596, 2607, 2626, 2678, 2706, 2748, 2769, 2834, 2839, 2931, 2988, 3020, 3046, 4011, 4055, 4075, 4088, 4097, 4112, 4118, 4170, 4208, 4216, 4345, 4414, 4490, 4569, 4731, 4737, 4833, 4846, 4900, 4920, 4939, 4945, 4974 |
| `docs/history/TEST-SUITE-REVIEW-2026-09-05.md` | 128, 136, 143, 149, 158, 171, 181, 191, 198 |
| `docs/history/TEST-VALIDATION-REPAIR-2026-09-15.md` | 103 |
| `docs/product/MVP-PRD.md` | 36 |
| `docs/reviews/SLICE-2-RETIREMENT-REVIEW-20261201.md` | 11, 12, 15, 16, 19, 22, 23, 29 |
| `docs/reviews/WEB-WORKSPACE-SLICE1-FOLLOWUP-20261030.md` | 30 |
| `docs/reviews/WEB-WORKSPACE-SLICE2-SYNC-20261111.md` | 42 |
| `docs/reviews/assets/web-workspace-slice1-20261030/browser-fixture.log` | 238, 239 |
| `docs/reviews/assets/web-workspace-slice1-20261030/test.log` | 3 |
| `docs/skills/arch-guard/SKILL.md` | 67 |
| `docs/skills/eval/SKILL.md` | 11, 170, 172, 182, 259, 260, 261, 263 |
| `docs/skills/test/SKILL.md` | 117 |
| `docs/superseded/domains/RESTAURANT-BOOKING-ARCHIVE-20261202.md` | 43 |
| `docs/superseded/eval/restaurant-read-pre-alignment-2026-09-15/README.md` | 5, 10 |
| `docs/superseded/harness/RESTAURANT-CATEGORIZED-SEMANTIC-HOLDOUT.md` | 8, 14 |
| `docs/superseded/harness/RESTAURANT-PROGRESSIVE-DECISION-EVAL.md` | 12 |
| `docs/superseded/integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md` | 378 |
| `docs/superseded/plans/AGENT-WEB-OPERATION-PHASE-1-PLAYBOOK.md` | 11, 181 |
| `docs/superseded/plans/BROWSER-AGENT-RESTAURANT-IMPLEMENTATION-PLAN.md` | 45, 63, 216 |
| `docs/superseded/plans/BROWSER-EXECUTION-AND-LIVE-SEARCH-PLAN.md` | 126, 147, 148 |
| `docs/superseded/plans/H001-H005-KNOWN-FEASIBLE-BASELINE-PLAYBOOK.md` | 11, 53, 173 |
| `docs/superseded/plans/H001-NATIVE-DISCOVERY-PLAYBOOK.md` | 9 |
| `docs/superseded/plans/H001-QUALIFIED-DELIVERY-PLAYBOOK.md` | 11, 117, 122, 239, 250 |
| `docs/superseded/plans/REPOSITORY-IMPROVEMENT-PLAN.md` | 99, 127 |
| `docs/superseded/skills/EVAL-SKILL-PRE-RESTRUCTURE-2026-09-24.md` | 29, 39, 57, 67, 81, 87, 107, 121, 157, 190, 216 |

## 附录 B · 255 文件逐模块决策与入口

根标签含传递入口。“证据/索引”表示非执行材料或没有自动入口的记录，依前述 A/B/C/D 处置。整文件类别与测试中的少量例外分别按正文审查。计时、路径与完整 AST 入边保存在审计记录，可反查每个引用的基线路径和行号。

| `src/eval/` 路径 | 类型 | 行 | 处置 | 传递入口 | 直接入边文件数 |
| --- | --- | ---: | --- | --- | ---: |
| [README.md](../../src/eval/README.md) | 静态资料 | 61 | A | 证据/索引 | 0 |
| [assembly-bypass-allowlist.json](../../src/eval/assembly-bypass-allowlist.json) | 静态资料 | 180 | A＋C 两组条目 | arch 门禁 | 1 |
| [restaurant/agent-loop/browser-case-slice-evidence.test.ts](../../src/eval/restaurant/agent-loop/browser-case-slice-evidence.test.ts) | 测试 | 156 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/browser-read-probe.test.ts](../../src/eval/restaurant/agent-loop/browser-read-probe.test.ts) | 测试 | 119 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/browser-read-probe.ts](../../src/eval/restaurant/agent-loop/browser-read-probe.ts) | TS 实现 | 116 | A | 非 Eval fixture/测试, 默认 Eval, 14 个 npm CLI | 3 |
| [restaurant/agent-loop/browser-read-recording.test.ts](../../src/eval/restaurant/agent-loop/browser-read-recording.test.ts) | 测试 | 445 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/calibration-inputs.ts](../../src/eval/restaurant/agent-loop/calibration-inputs.ts) | TS 实现 | 171 | A | 默认 Eval, 14 个 npm CLI | 2 |
| [restaurant/agent-loop/cases/README.md](../../src/eval/restaurant/agent-loop/cases/README.md) | 静态资料 | 76 | A | 证据/索引 | 0 |
| [restaurant/agent-loop/cases/criterion-correspondences.json](../../src/eval/restaurant/agent-loop/cases/criterion-correspondences.json) | 静态资料 | 491 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/cases/criterion-equivalences.yaml](../../src/eval/restaurant/agent-loop/cases/criterion-equivalences.yaml) | 静态资料 | 85 | A | 证据/索引 | 0 |
| [restaurant/agent-loop/cases/e2e-cases.gold7.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.gold7.yaml) | 静态资料 | 203 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/cases/e2e-cases.yaml](../../src/eval/restaurant/agent-loop/cases/e2e-cases.yaml) | 静态资料 | 201 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/cases/g6-development/cancellation-question.json](../../src/eval/restaurant/agent-loop/cases/g6-development/cancellation-question.json) | 静态资料 | 6 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/cases/g6-development/outlet.html](../../src/eval/restaurant/agent-loop/cases/g6-development/outlet.html) | 静态资料 | 8 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/cases/g6-development/source.json](../../src/eval/restaurant/agent-loop/cases/g6-development/source.json) | 静态资料 | 32 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/cases/g6-development/tablecheck.html](../../src/eval/restaurant/agent-loop/cases/g6-development/tablecheck.html) | 静态资料 | 9 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/cases/reviewed-public-reads.json](../../src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json) | 静态资料 | 550 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/category-negative-fact-judgment-matrix-scoring.test.ts](../../src/eval/restaurant/agent-loop/category-negative-fact-judgment-matrix-scoring.test.ts) | 测试 | 12 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/category-negative-fact-judgment-matrix-scoring.ts](../../src/eval/restaurant/agent-loop/category-negative-fact-judgment-matrix-scoring.ts) | TS 实现 | 20 | A | 默认 Eval, 14 个 npm CLI | 2 |
| [restaurant/agent-loop/category-negative-fact-judgment-matrix.test.ts](../../src/eval/restaurant/agent-loop/category-negative-fact-judgment-matrix.test.ts) | 测试 | 27 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/category-negative-fact-judgment-matrix.ts](../../src/eval/restaurant/agent-loop/category-negative-fact-judgment-matrix.ts) | TS 实现 | 44 | A | 默认 Eval, 14 个 npm CLI | 4 |
| [restaurant/agent-loop/criterion-correspondence.ts](../../src/eval/restaurant/agent-loop/criterion-correspondence.ts) | TS 实现 | 83 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/current-development-fixed-sources.test.ts](../../src/eval/restaurant/agent-loop/current-development-fixed-sources.test.ts) | 测试 | 177 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/current-development-fixed-sources.ts](../../src/eval/restaurant/agent-loop/current-development-fixed-sources.ts) | TS 实现 | 319 | A | 非 Eval fixture/测试, 默认 Eval, 14 个 npm CLI | 7 |
| [restaurant/agent-loop/current-development-offline.test.ts](../../src/eval/restaurant/agent-loop/current-development-offline.test.ts) | 测试 | 551 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/current-development-source-scenarios.ts](../../src/eval/restaurant/agent-loop/current-development-source-scenarios.ts) | TS 实现 | 171 | A | 非 Eval fixture/测试, 默认 Eval, 14 个 npm CLI | 6 |
| `60782a981:src/eval/restaurant/agent-loop/d1-fact-judgment-controls.ts` | TS 实现 | 35 | C | 历史专用 CLI / 试验 | 1 |
| `60782a981:src/eval/restaurant/agent-loop/decision-replay.test.ts` | 测试 | 178 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/diagnostic-evaluator-forms.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-forms.ts) | TS 实现 | 40 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/diagnostic-evaluator-grounding.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-grounding.ts) | TS 实现 | 135 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/diagnostic-evaluator-hard.test.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-hard.test.ts) | 测试 | 62 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/diagnostic-evaluator-hard.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-hard.ts) | TS 实现 | 154 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 6 |
| [restaurant/agent-loop/diagnostic-evaluator-network.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-network.ts) | TS 实现 | 182 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 11 |
| [restaurant/agent-loop/diagnostic-evaluator-outcome.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-outcome.ts) | TS 实现 | 141 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/diagnostic-evaluator-preferences.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-preferences.ts) | TS 实现 | 111 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/diagnostic-evaluator-prices.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-prices.ts) | TS 实现 | 97 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/diagnostic-evaluator-progress.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-progress.ts) | TS 实现 | 84 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/diagnostic-evaluator-record.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-record.ts) | TS 实现 | 198 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 18 |
| [restaurant/agent-loop/diagnostic-evaluator-resources.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-resources.ts) | TS 实现 | 76 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/diagnostic-evaluator-witness.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator-witness.ts) | TS 实现 | 200 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/diagnostic-evaluator.test.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts) | 测试 | 2,286 | A＋C 部分 | 默认 Eval | 0 |
| [restaurant/agent-loop/diagnostic-evaluator.ts](../../src/eval/restaurant/agent-loop/diagnostic-evaluator.ts) | TS 实现 | 1,287 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 27 |
| [restaurant/agent-loop/discovery-probe.test.ts](../../src/eval/restaurant/agent-loop/discovery-probe.test.ts) | 测试 | 69 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/discovery-probe.ts](../../src/eval/restaurant/agent-loop/discovery-probe.ts) | TS 实现 | 217 | A | 默认 Eval, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/dom-change-classification.test.ts](../../src/eval/restaurant/agent-loop/dom-change-classification.test.ts) | 测试 | 11 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/drafts/README.md](../../src/eval/restaurant/agent-loop/drafts/README.md) | 静态资料 | 7 | A | 证据/索引 | 0 |
| [restaurant/agent-loop/eval-recording-repair.test.ts](../../src/eval/restaurant/agent-loop/eval-recording-repair.test.ts) | 测试 | 55 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/evaluation-location-selection.test.ts](../../src/eval/restaurant/agent-loop/evaluation-location-selection.test.ts) | 测试 | 10 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/evaluation-location-selection.ts](../../src/eval/restaurant/agent-loop/evaluation-location-selection.ts) | TS 实现 | 12 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/fact-qa-scoring.test.ts](../../src/eval/restaurant/agent-loop/fact-qa-scoring.test.ts) | 测试 | 120 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/fixed-source-acceptance.test.ts](../../src/eval/restaurant/agent-loop/fixed-source-acceptance.test.ts) | 测试 | 265 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/fixed-source-acceptance.ts](../../src/eval/restaurant/agent-loop/fixed-source-acceptance.ts) | TS 实现 | 175 | A | 默认 Eval, 14 个 npm CLI | 5 |
| [restaurant/agent-loop/fixed-source-case-execution.test.ts](../../src/eval/restaurant/agent-loop/fixed-source-case-execution.test.ts) | 测试 | 200 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/fixed-source-case-execution.ts](../../src/eval/restaurant/agent-loop/fixed-source-case-execution.ts) | TS 实现 | 140 | A | 默认 Eval, 14 个 npm CLI | 3 |
| [restaurant/agent-loop/fixed-source-case-registry.ts](../../src/eval/restaurant/agent-loop/fixed-source-case-registry.ts) | TS 实现 | 119 | A | 默认 Eval, 14 个 npm CLI | 7 |
| [restaurant/agent-loop/fixtures/d8-text-preflights-20261108.json](../../src/eval/restaurant/agent-loop/fixtures/d8-text-preflights-20261108.json) | 静态资料 | 86 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/fixtures/health-deadline-listing.html](../../src/eval/restaurant/agent-loop/fixtures/health-deadline-listing.html) | 静态资料 | 1 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/fixtures/health-deadline-listing.provenance.json](../../src/eval/restaurant/agent-loop/fixtures/health-deadline-listing.provenance.json) | 静态资料 | 11 | A | 证据/索引 | 0 |
| [restaurant/agent-loop/fixtures/heldout-read-reliability/recorded-routing.json](../../src/eval/restaurant/agent-loop/fixtures/heldout-read-reliability/recorded-routing.json) | 静态资料 | 1,279 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/fixtures/recording-diagnostic-baseline.json](../../src/eval/restaurant/agent-loop/fixtures/recording-diagnostic-baseline.json) | 静态资料 | 44 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/fixtures/recording-diagnostic.ts](../../src/eval/restaurant/agent-loop/fixtures/recording-diagnostic.ts) | TS 实现 | 12 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/fixtures/seed-root-causes/07-r1.json](../../src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r1.json) | 静态资料 | 7,853 | A | 证据/索引 | 1 |
| [restaurant/agent-loop/fixtures/seed-root-causes/07-r2.json](../../src/eval/restaurant/agent-loop/fixtures/seed-root-causes/07-r2.json) | 静态资料 | 8,521 | A | 非 Eval fixture/测试 | 1 |
| [restaurant/agent-loop/fixtures/slot1-public-map.html](../../src/eval/restaurant/agent-loop/fixtures/slot1-public-map.html) | 静态资料 | 1 | A | 非 Eval fixture/测试, 默认 Eval | 2 |
| [restaurant/agent-loop/fixtures/slot1-public-map.provenance.json](../../src/eval/restaurant/agent-loop/fixtures/slot1-public-map.provenance.json) | 静态资料 | 16 | A | 证据/索引 | 0 |
| [restaurant/agent-loop/g6-booking-composition.test.ts](../../src/eval/restaurant/agent-loop/g6-booking-composition.test.ts) | 测试 | 27 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/g6-booking-terms-composition.test.ts](../../src/eval/restaurant/agent-loop/g6-booking-terms-composition.test.ts) | 测试 | 38 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/g6-development-preflight.ts](../../src/eval/restaurant/agent-loop/g6-development-preflight.ts) | TS 实现 | 251 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/g6/b1-slot-pairing.test.ts](../../src/eval/restaurant/agent-loop/g6/b1-slot-pairing.test.ts) | 测试 | 26 | A | G6 | 0 |
| [restaurant/agent-loop/g6/budget.ts](../../src/eval/restaurant/agent-loop/g6/budget.ts) | TS 实现 | 44 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 14 |
| [restaurant/agent-loop/g6/calendar-day-normalization.test.ts](../../src/eval/restaurant/agent-loop/g6/calendar-day-normalization.test.ts) | 测试 | 20 | A | G6 | 0 |
| [restaurant/agent-loop/g6/capabilities.test.ts](../../src/eval/restaurant/agent-loop/g6/capabilities.test.ts) | 测试 | 206 | A | G6 | 0 |
| [restaurant/agent-loop/g6/development-evidence.test.ts](../../src/eval/restaurant/agent-loop/g6/development-evidence.test.ts) | 测试 | 78 | A | G6 | 0 |
| [restaurant/agent-loop/g6/development-evidence.ts](../../src/eval/restaurant/agent-loop/g6/development-evidence.ts) | TS 实现 | 73 | A | G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/g6/development-pack.ts](../../src/eval/restaurant/agent-loop/g6/development-pack.ts) | TS 实现 | 33 | A | G6, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/g6/development-readiness.test.ts](../../src/eval/restaurant/agent-loop/g6/development-readiness.test.ts) | 测试 | 58 | A | G6 | 0 |
| [restaurant/agent-loop/g6/evaluator.test.ts](../../src/eval/restaurant/agent-loop/g6/evaluator.test.ts) | 测试 | 181 | A | G6 | 0 |
| [restaurant/agent-loop/g6/evaluator.ts](../../src/eval/restaurant/agent-loop/g6/evaluator.ts) | TS 实现 | 280 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 24 |
| [restaurant/agent-loop/g6/fixtures.ts](../../src/eval/restaurant/agent-loop/g6/fixtures.ts) | TS 实现 | 145 | A | G6 | 6 |
| [restaurant/agent-loop/g6/fixtures/extended-calendar/source-meta.json](../../src/eval/restaurant/agent-loop/g6/fixtures/extended-calendar/source-meta.json) | 静态资料 | 11 | A | G6 | 1 |
| [restaurant/agent-loop/g6/fixtures/extended-calendar/source.json](../../src/eval/restaurant/agent-loop/g6/fixtures/extended-calendar/source.json) | 静态资料 | 1 | A | G6 | 1 |
| [restaurant/agent-loop/g6/guard-reserve.test.ts](../../src/eval/restaurant/agent-loop/g6/guard-reserve.test.ts) | 测试 | 87 | A | G6 | 0 |
| [restaurant/agent-loop/g6/health-only.test.ts](../../src/eval/restaurant/agent-loop/g6/health-only.test.ts) | 测试 | 9 | A | G6 | 0 |
| [restaurant/agent-loop/g6/health-only.ts](../../src/eval/restaurant/agent-loop/g6/health-only.ts) | TS 实现 | 21 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/g6/holdout-certify.ts](../../src/eval/restaurant/agent-loop/g6/holdout-certify.ts) | TS 实现 | 49 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/g6/holdout-checkpoint.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-checkpoint.test.ts) | 测试 | 42 | A | G6 | 0 |
| [restaurant/agent-loop/g6/holdout-checkpoint.ts](../../src/eval/restaurant/agent-loop/g6/holdout-checkpoint.ts) | TS 实现 | 75 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 6 |
| [restaurant/agent-loop/g6/holdout-health.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-health.test.ts) | 测试 | 47 | A | G6 | 0 |
| [restaurant/agent-loop/g6/holdout-health.ts](../../src/eval/restaurant/agent-loop/g6/holdout-health.ts) | TS 实现 | 44 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 6 |
| [restaurant/agent-loop/g6/holdout-review.ts](../../src/eval/restaurant/agent-loop/g6/holdout-review.ts) | TS 实现 | 103 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/g6/holdout-runner.test.ts](../../src/eval/restaurant/agent-loop/g6/holdout-runner.test.ts) | 测试 | 108 | A | G6 | 0 |
| [restaurant/agent-loop/g6/holdout-runner.ts](../../src/eval/restaurant/agent-loop/g6/holdout-runner.ts) | TS 实现 | 246 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/g6/live-transports.ts](../../src/eval/restaurant/agent-loop/g6/live-transports.ts) | TS 实现 | 58 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/g6/named-outlet-binding.test.ts](../../src/eval/restaurant/agent-loop/g6/named-outlet-binding.test.ts) | 测试 | 57 | A | G6 | 0 |
| [restaurant/agent-loop/g6/named-outlet-binding.ts](../../src/eval/restaurant/agent-loop/g6/named-outlet-binding.ts) | TS 实现 | 73 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/g6/observations.ts](../../src/eval/restaurant/agent-loop/g6/observations.ts) | TS 实现 | 17 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/g6/oracle-source-binding.ts](../../src/eval/restaurant/agent-loop/g6/oracle-source-binding.ts) | TS 实现 | 33 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/g6/pending-review.test.ts](../../src/eval/restaurant/agent-loop/g6/pending-review.test.ts) | 测试 | 15 | A | G6 | 0 |
| [restaurant/agent-loop/g6/post-delivery-witness.test.ts](../../src/eval/restaurant/agent-loop/g6/post-delivery-witness.test.ts) | 测试 | 25 | A | G6 | 0 |
| [restaurant/agent-loop/g6/post-delivery-witness.ts](../../src/eval/restaurant/agent-loop/g6/post-delivery-witness.ts) | TS 实现 | 24 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/g6/qualification-evidence.ts](../../src/eval/restaurant/agent-loop/g6/qualification-evidence.ts) | TS 实现 | 86 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/g6/recertify-w2.ts](../../src/eval/restaurant/agent-loop/g6/recertify-w2.ts) | TS 实现 | 31 | A | G6 | 1 |
| [restaurant/agent-loop/g6/recorded-qualification.ts](../../src/eval/restaurant/agent-loop/g6/recorded-qualification.ts) | TS 实现 | 31 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/g6/replay.test.ts](../../src/eval/restaurant/agent-loop/g6/replay.test.ts) | 测试 | 13 | A | G6 | 0 |
| [restaurant/agent-loop/g6/replay.ts](../../src/eval/restaurant/agent-loop/g6/replay.ts) | TS 实现 | 114 | A | G6 | 1 |
| [restaurant/agent-loop/g6/request-observation.test.ts](../../src/eval/restaurant/agent-loop/g6/request-observation.test.ts) | 测试 | 18 | A | G6 | 0 |
| [restaurant/agent-loop/g6/request-observation.ts](../../src/eval/restaurant/agent-loop/g6/request-observation.ts) | TS 实现 | 18 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/g6/run-g6.ts](../../src/eval/restaurant/agent-loop/g6/run-g6.ts) | TS 实现 | 28 | A | G6, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/agent-loop/g6/run-holdout.test.ts](../../src/eval/restaurant/agent-loop/g6/run-holdout.test.ts) | 测试 | 8 | A | G6 | 0 |
| [restaurant/agent-loop/g6/run-holdout.ts](../../src/eval/restaurant/agent-loop/g6/run-holdout.ts) | TS 实现 | 72 | A | 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/g6/run-seed-remaining.test.ts](../../src/eval/restaurant/agent-loop/g6/run-seed-remaining.test.ts) | 测试 | 42 | A | G6 | 0 |
| [restaurant/agent-loop/g6/run-seed-remaining.ts](../../src/eval/restaurant/agent-loop/g6/run-seed-remaining.ts) | TS 实现 | 95 | A | G6, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/g6/runner.test.ts](../../src/eval/restaurant/agent-loop/g6/runner.test.ts) | 测试 | 194 | A | G6 | 0 |
| [restaurant/agent-loop/g6/runner.ts](../../src/eval/restaurant/agent-loop/g6/runner.ts) | TS 实现 | 313 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 13 |
| [restaurant/agent-loop/g6/session.ts](../../src/eval/restaurant/agent-loop/g6/session.ts) | TS 实现 | 96 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/agent-loop/g6/source-document.ts](../../src/eval/restaurant/agent-loop/g6/source-document.ts) | TS 实现 | 97 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 8 |
| [restaurant/agent-loop/g6/source-read-check.ts](../../src/eval/restaurant/agent-loop/g6/source-read-check.ts) | TS 实现 | 73 | A | 非 Eval fixture/测试, G6 | 4 |
| [restaurant/agent-loop/g6/source-read-recorded.test.ts](../../src/eval/restaurant/agent-loop/g6/source-read-recorded.test.ts) | 测试 | 33 | A | G6 | 0 |
| [restaurant/agent-loop/g6/witness.ts](../../src/eval/restaurant/agent-loop/g6/witness.ts) | TS 实现 | 44 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 8 |
| [restaurant/agent-loop/google-places-recording.test.ts](../../src/eval/restaurant/agent-loop/google-places-recording.test.ts) | 测试 | 83 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/heldout-read-reliability.test.ts](../../src/eval/restaurant/agent-loop/heldout-read-reliability.test.ts) | 测试 | 38 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/holdout-certify.test.ts](../../src/eval/restaurant/agent-loop/holdout-certify.test.ts) | 测试 | 75 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/holdout-commitment-cli.test.ts](../../src/eval/restaurant/agent-loop/holdout-commitment-cli.test.ts) | 测试 | 23 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/holdout-commitment.test.ts](../../src/eval/restaurant/agent-loop/holdout-commitment.test.ts) | 测试 | 44 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/holdout-commitment.ts](../../src/eval/restaurant/agent-loop/holdout-commitment.ts) | TS 实现 | 61 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/holdout-protocol.test.ts](../../src/eval/restaurant/agent-loop/holdout-protocol.test.ts) | 测试 | 72 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/holdout-protocol.ts](../../src/eval/restaurant/agent-loop/holdout-protocol.ts) | TS 实现 | 80 | A | 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 14 |
| [restaurant/agent-loop/holdout-resume.test.ts](../../src/eval/restaurant/agent-loop/holdout-resume.test.ts) | 测试 | 203 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/hybrid-live-artifact.ts](../../src/eval/restaurant/agent-loop/hybrid-live-artifact.ts) | TS 实现 | 81 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/hybrid-read-composition.test.ts](../../src/eval/restaurant/agent-loop/hybrid-read-composition.test.ts) | 测试 | 1,402 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/hybrid-read-composition.ts](../../src/eval/restaurant/agent-loop/hybrid-read-composition.ts) | TS 实现 | 128 | B | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 9 |
| [restaurant/agent-loop/independent-source-qualification.test.ts](../../src/eval/restaurant/agent-loop/independent-source-qualification.test.ts) | 测试 | 54 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/live-case-materializer.test.ts](../../src/eval/restaurant/agent-loop/live-case-materializer.test.ts) | 测试 | 208 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/live-case-materializer.ts](../../src/eval/restaurant/agent-loop/live-case-materializer.ts) | TS 实现 | 176 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 15 |
| [restaurant/agent-loop/live-evaluation-location.ts](../../src/eval/restaurant/agent-loop/live-evaluation-location.ts) | TS 实现 | 12 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 7 |
| [restaurant/agent-loop/live-preflight.test.ts](../../src/eval/restaurant/agent-loop/live-preflight.test.ts) | 测试 | 273 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/live-preflight.ts](../../src/eval/restaurant/agent-loop/live-preflight.ts) | TS 实现 | 339 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 13 |
| [restaurant/agent-loop/live-run-deadline.test.ts](../../src/eval/restaurant/agent-loop/live-run-deadline.test.ts) | 测试 | 27 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/live-run-deadline.ts](../../src/eval/restaurant/agent-loop/live-run-deadline.ts) | TS 实现 | 67 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 7 |
| [restaurant/agent-loop/live-source-health.test.ts](../../src/eval/restaurant/agent-loop/live-source-health.test.ts) | 测试 | 111 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/live-source-health.ts](../../src/eval/restaurant/agent-loop/live-source-health.ts) | TS 实现 | 122 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/locality-fact-judgment-matrix-scoring.test.ts](../../src/eval/restaurant/agent-loop/locality-fact-judgment-matrix-scoring.test.ts) | 测试 | 57 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/locality-fact-judgment-matrix-scoring.ts](../../src/eval/restaurant/agent-loop/locality-fact-judgment-matrix-scoring.ts) | TS 实现 | 106 | A | 默认 Eval, 14 个 npm CLI | 3 |
| [restaurant/agent-loop/locality-fact-judgment-matrix.test.ts](../../src/eval/restaurant/agent-loop/locality-fact-judgment-matrix.test.ts) | 测试 | 52 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/locality-fact-judgment-matrix.ts](../../src/eval/restaurant/agent-loop/locality-fact-judgment-matrix.ts) | TS 实现 | 72 | A | 默认 Eval, 14 个 npm CLI | 2 |
| [restaurant/agent-loop/name-resolution-benchmark.test.ts](../../src/eval/restaurant/agent-loop/name-resolution-benchmark.test.ts) | 测试 | 77 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/name-resolution-benchmark.ts](../../src/eval/restaurant/agent-loop/name-resolution-benchmark.ts) | TS 实现 | 96 | A | 非 Eval fixture/测试, 默认 Eval | 2 |
| [restaurant/agent-loop/name-resolution-method-a.ts](../../src/eval/restaurant/agent-loop/name-resolution-method-a.ts) | TS 实现 | 75 | A | 非 Eval fixture/测试, 默认 Eval | 2 |
| [restaurant/agent-loop/native-discovery-components.test.ts](../../src/eval/restaurant/agent-loop/native-discovery-components.test.ts) | 测试 | 116 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/native-discovery-composition.test.ts](../../src/eval/restaurant/agent-loop/native-discovery-composition.test.ts) | 测试 | 1,191 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/native-fixed-source-pages.ts](../../src/eval/restaurant/agent-loop/native-fixed-source-pages.ts) | TS 实现 | 517 | A | 非 Eval fixture/测试, 默认 Eval, 14 个 npm CLI | 5 |
| [restaurant/agent-loop/native-fixed-source-runner-finalization.test.ts](../../src/eval/restaurant/agent-loop/native-fixed-source-runner-finalization.test.ts) | 测试 | 72 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/page-refresh-recorded.test.ts](../../src/eval/restaurant/agent-loop/page-refresh-recorded.test.ts) | 测试 | 69 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/phase2-discovery-plan.test.ts](../../src/eval/restaurant/agent-loop/phase2-discovery-plan.test.ts) | 测试 | 105 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/phase2b-exit-pipeline.test.ts](../../src/eval/restaurant/agent-loop/phase2b-exit-pipeline.test.ts) | 测试 | 81 | D | 默认 Eval | 0 |
| [restaurant/agent-loop/post-body-audit.mjs](../../src/eval/restaurant/agent-loop/post-body-audit.mjs) | JS 实现 | 127 | A | 非 Eval fixture/测试, 默认 Eval, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/agent-loop/recorded-browser-decision.test.ts](../../src/eval/restaurant/agent-loop/recorded-browser-decision.test.ts) | 测试 | 60 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/recording-diagnostic.test.ts](../../src/eval/restaurant/agent-loop/recording-diagnostic.test.ts) | 测试 | 31 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/recording-keys.test.ts](../../src/eval/restaurant/agent-loop/recording-keys.test.ts) | 测试 | 100 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/reviewed-text-preflight.test.ts](../../src/eval/restaurant/agent-loop/reviewed-text-preflight.test.ts) | 测试 | 22 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/run-stage-timings.ts](../../src/eval/restaurant/agent-loop/run-stage-timings.ts) | TS 实现 | 100 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 7 |
| [restaurant/agent-loop/runners/browser-case-slice-evidence.ts](../../src/eval/restaurant/agent-loop/runners/browser-case-slice-evidence.ts) | TS 实现 | 390 | B | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 26 |
| [restaurant/agent-loop/runners/browser-read-recording.ts](../../src/eval/restaurant/agent-loop/runners/browser-read-recording.ts) | TS 实现 | 556 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 23 |
| [restaurant/agent-loop/runners/browser-request-timeline.ts](../../src/eval/restaurant/agent-loop/runners/browser-request-timeline.ts) | TS 实现 | 127 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/runners/eval-paced-transports.ts](../../src/eval/restaurant/agent-loop/runners/eval-paced-transports.ts) | TS 实现 | 67 | A | 非 Eval fixture/测试 | 2 |
| [restaurant/agent-loop/runners/eval-pacing.ts](../../src/eval/restaurant/agent-loop/runners/eval-pacing.ts) | TS 实现 | 131 | A | 非 Eval fixture/测试 | 8 |
| [restaurant/agent-loop/runners/eval-post-exit.ts](../../src/eval/restaurant/agent-loop/runners/eval-post-exit.ts) | TS 实现 | 83 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/agent-loop/runners/google-places-recording.ts](../../src/eval/restaurant/agent-loop/runners/google-places-recording.ts) | TS 实现 | 150 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 7 |
| [restaurant/agent-loop/runners/native-fixed-source-runner-finalization.ts](../../src/eval/restaurant/agent-loop/runners/native-fixed-source-runner-finalization.ts) | TS 实现 | 40 | A | 默认 Eval, 14 个 npm CLI | 2 |
| [restaurant/agent-loop/runners/native-form-observer.ts](../../src/eval/restaurant/agent-loop/runners/native-form-observer.ts) | TS 实现 | 64 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/runners/recorded-browser-decision.ts](../../src/eval/restaurant/agent-loop/runners/recorded-browser-decision.ts) | TS 实现 | 66 | A | 非 Eval fixture/测试, 默认 Eval | 3 |
| [restaurant/agent-loop/runners/replay-read-recording.ts](../../src/eval/restaurant/agent-loop/runners/replay-read-recording.ts) | TS 实现 | 116 | A | 非 Eval fixture/测试, 默认 Eval, 其余明确 CLI 或公开历史脚本 | 8 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-browser-case-slice.ts` | TS 实现 | 181 | C | 历史专用 CLI / 试验 | 0 |
| [restaurant/agent-loop/runners/run-browser-read-probe.ts](../../src/eval/restaurant/agent-loop/runners/run-browser-read-probe.ts) | TS 实现 | 95 | A | 14 个 npm CLI | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-c-closeout-live.ts` | TS 实现 | 158 | C | 历史专用 CLI / 试验 | 0 |
| [restaurant/agent-loop/runners/run-current-development-fixed-source-model.ts](../../src/eval/restaurant/agent-loop/runners/run-current-development-fixed-source-model.ts) | TS 实现 | 116 | D | 14 个 npm CLI | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-current-observation-replay.ts` | TS 实现 | 118 | D | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-d1-fact-judgment-controls.ts` | TS 实现 | 107 | C | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-d4-model-only-observations.ts` | TS 实现 | 34 | D | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-d4-search-stall-replay.ts` | TS 实现 | 67 | D | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-d8-model-only-observations.ts` | TS 实现 | 56 | D | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-decision-replay.ts` | TS 实现 | 310 | A | 默认 Eval, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/agent-loop/runners/run-discovery-probe.ts](../../src/eval/restaurant/agent-loop/runners/run-discovery-probe.ts) | TS 实现 | 80 | A | 其余明确 CLI 或公开历史脚本 | 0 |
| [restaurant/agent-loop/runners/run-hybrid-artifact-evaluation.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-artifact-evaluation.ts) | TS 实现 | 33 | A | 默认 Eval, 14 个 npm CLI | 1 |
| [restaurant/agent-loop/runners/run-hybrid-live-read.ts](../../src/eval/restaurant/agent-loop/runners/run-hybrid-live-read.ts) | TS 实现 | 571 | B | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 8 |
| [restaurant/agent-loop/runners/run-locality-fact-judgment-matrix.ts](../../src/eval/restaurant/agent-loop/runners/run-locality-fact-judgment-matrix.ts) | TS 实现 | 163 | A | 14 个 npm CLI | 0 |
| [restaurant/agent-loop/runners/run-native-fixed-source-model.ts](../../src/eval/restaurant/agent-loop/runners/run-native-fixed-source-model.ts) | TS 实现 | 241 | A | 14 个 npm CLI | 0 |
| [restaurant/agent-loop/runners/run-observed-source-replay.ts](../../src/eval/restaurant/agent-loop/runners/run-observed-source-replay.ts) | TS 实现 | 172 | A | 其余明确 CLI 或公开历史脚本 | 0 |
| [restaurant/agent-loop/runners/run-paced-hybrid-read-child.ts](../../src/eval/restaurant/agent-loop/runners/run-paced-hybrid-read-child.ts) | TS 实现 | 24 | A | 非 Eval fixture/测试 | 2 |
| [restaurant/agent-loop/runners/run-paced-hybrid-read.ts](../../src/eval/restaurant/agent-loop/runners/run-paced-hybrid-read.ts) | TS 实现 | 31 | A | 非 Eval fixture/测试 | 1 |
| [restaurant/agent-loop/runners/run-recorded-read.ts](../../src/eval/restaurant/agent-loop/runners/run-recorded-read.ts) | TS 实现 | 89 | A | 非 Eval fixture/测试, 默认 Eval | 2 |
| [restaurant/agent-loop/runners/run-recorded-stage-timings.ts](../../src/eval/restaurant/agent-loop/runners/run-recorded-stage-timings.ts) | TS 实现 | 53 | D | 其余明确 CLI 或公开历史脚本 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-seed-recorded-prompts.ts` | TS 实现 | 26 | D | 历史专用 CLI / 试验 | 0 |
| `60782a981:src/eval/restaurant/agent-loop/runners/run-source-stage-probe.ts` | TS 实现 | 771 | A | 默认 Eval, 14 个 npm CLI | 1 |
| `60782a981:src/eval/restaurant/agent-loop/selection-replay-assessment.ts` | TS 实现 | 71 | A | 默认 Eval | 1 |
| [restaurant/agent-loop/source-data-preflight.test.ts](../../src/eval/restaurant/agent-loop/source-data-preflight.test.ts) | 测试 | 48 | A | 默认 Eval | 0 |
| [restaurant/agent-loop/source-data-preflight.ts](../../src/eval/restaurant/agent-loop/source-data-preflight.ts) | TS 实现 | 97 | A | 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 9 |
| `60782a981:src/eval/restaurant/agent-loop/source-stage-probe-runner.test.ts` | 测试 | 282 | A | 默认 Eval | 0 |
| `60782a981:src/eval/restaurant/agent-loop/source-stage-probe.test.ts` | 测试 | 288 | A | 默认 Eval | 0 |
| `60782a981:src/eval/restaurant/agent-loop/source-stage-probe.ts` | TS 实现 | 567 | A | 默认 Eval, 14 个 npm CLI | 3 |
| [restaurant/agent-loop/web-read-artifact.ts](../../src/eval/restaurant/agent-loop/web-read-artifact.ts) | TS 实现 | 32 | B | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/diagnosis/compare-recorded.ts](../../src/eval/restaurant/diagnosis/compare-recorded.ts) | TS 实现 | 62 | A | 默认 Eval | 1 |
| [restaurant/diagnosis/diagnosis.test.ts](../../src/eval/restaurant/diagnosis/diagnosis.test.ts) | 测试 | 285 | A | 默认 Eval | 0 |
| [restaurant/diagnosis/experience.ts](../../src/eval/restaurant/diagnosis/experience.ts) | TS 实现 | 161 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/diagnosis/files.ts](../../src/eval/restaurant/diagnosis/files.ts) | TS 实现 | 101 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/diagnosis/records.ts](../../src/eval/restaurant/diagnosis/records.ts) | TS 实现 | 28 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 5 |
| [restaurant/diagnosis/report.ts](../../src/eval/restaurant/diagnosis/report.ts) | TS 实现 | 226 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/dom-change/classification.ts](../../src/eval/restaurant/dom-change/classification.ts) | TS 实现 | 15 | A | 非 Eval fixture/测试, 默认 Eval | 3 |
| [restaurant/dom-change/mutation.ts](../../src/eval/restaurant/dom-change/mutation.ts) | TS 实现 | 202 | A | 非 Eval fixture/测试, G6 | 4 |
| [restaurant/dom-change/run.ts](../../src/eval/restaurant/dom-change/run.ts) | TS 实现 | 147 | A | 非 Eval fixture/测试 | 2 |
| [restaurant/fact-qa/README.md](../../src/eval/restaurant/fact-qa/README.md) | 静态资料 | 25 | A | 证据/索引 | 0 |
| [restaurant/fact-qa/bound-question-input.ts](../../src/eval/restaurant/fact-qa/bound-question-input.ts) | TS 实现 | 66 | A | 非 Eval fixture/测试, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/fact-qa/core-adapter.ts](../../src/eval/restaurant/fact-qa/core-adapter.ts) | TS 实现 | 60 | A | 非 Eval fixture/测试, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/fact-qa/independent-text.ts](../../src/eval/restaurant/fact-qa/independent-text.ts) | TS 实现 | 13 | A | 非 Eval fixture/测试, 默认 Eval, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/fact-qa/run-bound-questions.ts](../../src/eval/restaurant/fact-qa/run-bound-questions.ts) | TS 实现 | 58 | A | 非 Eval fixture/测试, 其余明确 CLI 或公开历史脚本 | 2 |
| `60782a981:src/eval/restaurant/fact-qa/run-real-question.ts` | TS 实现 | 54 | D | 其余明确 CLI 或公开历史脚本 | 0 |
| [restaurant/fact-qa/run.ts](../../src/eval/restaurant/fact-qa/run.ts) | TS 实现 | 54 | A | 非 Eval fixture/测试, 默认 Eval | 2 |
| [restaurant/fact-qa/scorer.ts](../../src/eval/restaurant/fact-qa/scorer.ts) | TS 实现 | 67 | A | 非 Eval fixture/测试, 默认 Eval, 其余明确 CLI 或公开历史脚本 | 4 |
| `60782a981:src/eval/restaurant/search-fixture/named-retrieval-simulation.test.ts` | 测试 | 46 | A | 默认 Eval | 0 |
| `60782a981:src/eval/restaurant/search-fixture/named-retrieval-simulation.ts` | TS 实现 | 98 | A | 默认 Eval | 1 |
| [restaurant/semantic/cases/README.md](../../src/eval/restaurant/semantic/cases/README.md) | 静态资料 | 7 | A | 证据/索引 | 0 |
| [restaurant/semantic/cases/goal-boundary-annotations.json](../../src/eval/restaurant/semantic/cases/goal-boundary-annotations.json) | 静态资料 | 115 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 1 |
| [restaurant/semantic/cases/goal-boundary-annotations.v1.json](../../src/eval/restaurant/semantic/cases/goal-boundary-annotations.v1.json) | 静态资料 | 115 | A | 证据/索引 | 0 |
| [restaurant/semantic/cases/goal-boundary-annotations.v2.json](../../src/eval/restaurant/semantic/cases/goal-boundary-annotations.v2.json) | 静态资料 | 115 | A | 证据/索引 | 0 |
| [restaurant/semantic/cases/holdout-template.json](../../src/eval/restaurant/semantic/cases/holdout-template.json) | 静态资料 | 10 | A | 默认 Eval | 1 |
| [restaurant/semantic/cases/restaurant-semantic-regression.gold4.json](../../src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold4.json) | 静态资料 | 452 | A | 默认 Eval | 1 |
| [restaurant/semantic/cases/restaurant-semantic-regression.gold5.json](../../src/eval/restaurant/semantic/cases/restaurant-semantic-regression.gold5.json) | 静态资料 | 452 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/semantic/dataset.ts](../../src/eval/restaurant/semantic/dataset.ts) | TS 实现 | 8 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 4 |
| [restaurant/semantic/drafts/README.md](../../src/eval/restaurant/semantic/drafts/README.md) | 静态资料 | 8 | A | 证据/索引 | 0 |
| [restaurant/semantic/drafts/regression-cases.txt](../../src/eval/restaurant/semantic/drafts/regression-cases.txt) | 静态资料 | 580 | A | 证据/索引 | 0 |
| [restaurant/semantic/drafts/source-queries.md](../../src/eval/restaurant/semantic/drafts/source-queries.md) | 静态资料 | 292 | A | 证据/索引 | 0 |
| `60782a981:src/eval/restaurant/semantic/exposed-regression.test.ts` | 测试 | 267 | A | 默认 Eval | 0 |
| `60782a981:src/eval/restaurant/semantic/exposed-regression.ts` | TS 实现 | 481 | A | 默认 Eval, 14 个 npm CLI | 3 |
| [restaurant/semantic/fixture-interpreter.ts](../../src/eval/restaurant/semantic/fixture-interpreter.ts) | TS 实现 | 19 | A | 默认 Eval, 14 个 npm CLI | 2 |
| [restaurant/semantic/fixtures.ts](../../src/eval/restaurant/semantic/fixtures.ts) | TS 实现 | 288 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [restaurant/semantic/goal-boundary.ts](../../src/eval/restaurant/semantic/goal-boundary.ts) | TS 实现 | 55 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 2 |
| [restaurant/semantic/holdout.test.ts](../../src/eval/restaurant/semantic/holdout.test.ts) | 测试 | 227 | A | 默认 Eval | 0 |
| [restaurant/semantic/holdout.ts](../../src/eval/restaurant/semantic/holdout.ts) | TS 实现 | 655 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 7 |
| [restaurant/semantic/regression.test.ts](../../src/eval/restaurant/semantic/regression.test.ts) | 测试 | 156 | A＋C 部分 | 默认 Eval | 0 |
| [restaurant/semantic/regression.ts](../../src/eval/restaurant/semantic/regression.ts) | TS 实现 | 363 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 9 |
| [restaurant/semantic/runners/run-deepseek-regression.ts](../../src/eval/restaurant/semantic/runners/run-deepseek-regression.ts) | TS 实现 | 90 | A | 14 个 npm CLI | 0 |
| `60782a981:src/eval/restaurant/semantic/runners/run-exposed-holdout-regression-analysis.ts` | TS 实现 | 138 | A | 14 个 npm CLI | 0 |
| `60782a981:src/eval/restaurant/semantic/runners/run-exposed-holdout-regression.ts` | TS 实现 | 502 | A | 14 个 npm CLI | 0 |
| [restaurant/semantic/runners/run-fixture.ts](../../src/eval/restaurant/semantic/runners/run-fixture.ts) | TS 实现 | 37 | A | 14 个 npm CLI | 0 |
| [restaurant/semantic/runners/run-holdout-preflight.ts](../../src/eval/restaurant/semantic/runners/run-holdout-preflight.ts) | TS 实现 | 24 | A | 14 个 npm CLI | 0 |
| [restaurant/semantic/runners/run-holdout.ts](../../src/eval/restaurant/semantic/runners/run-holdout.ts) | TS 实现 | 212 | A | 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 0 |
| [restaurant/semantic/scorer.test.ts](../../src/eval/restaurant/semantic/scorer.test.ts) | 测试 | 217 | A | 默认 Eval | 0 |
| [restaurant/semantic/scorer.ts](../../src/eval/restaurant/semantic/scorer.ts) | TS 实现 | 259 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 6 |
| [restaurant/semantic/stage-oracles.ts](../../src/eval/restaurant/semantic/stage-oracles.ts) | TS 实现 | 171 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 3 |
| [shared/diagnostic-run.test.ts](../../src/eval/shared/diagnostic-run.test.ts) | 测试 | 39 | A | 默认 Eval | 0 |
| [shared/diagnostic-run.ts](../../src/eval/shared/diagnostic-run.ts) | TS 实现 | 56 | A | Web 生产, 非 Eval fixture/测试, 默认 Eval, G6, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 17 |
| [shared/evaluator-import-rule.test.ts](../../src/eval/shared/evaluator-import-rule.test.ts) | 测试 | 67 | A | 默认 Eval | 0 |
| [shared/evaluator-import-rule.ts](../../src/eval/shared/evaluator-import-rule.ts) | TS 实现 | 103 | A | arch 门禁, 默认 Eval | 5 |
| [shared/real-model.test.ts](../../src/eval/shared/real-model.test.ts) | 测试 | 136 | A | 默认 Eval | 0 |
| [shared/real-model.ts](../../src/eval/shared/real-model.ts) | TS 实现 | 176 | A | 默认 Eval, 14 个 npm CLI, 其余明确 CLI 或公开历史脚本 | 4 |
