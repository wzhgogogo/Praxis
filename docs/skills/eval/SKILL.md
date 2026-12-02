---
name: praxis-eval
description: 为Praxis定义评测要支持的决定、四层评测结构（端到端结果、逐环节判定、严重程度、归因）、独立oracle、必报指标、样本与比较规则，以及评测输入与编排的冻结。
---

# Praxis Eval

- Document revision: 3.0
- Last updated: 2026-12-02

Eval负责：评测要回答的问题、每层的判定口径与独立oracle、必报指标、比较方法和预先固定的门槛。功能覆盖与故障关闭属于[Test](../test/SKILL.md)。产品语义和安全边界以Accepted ADR、Domain/Architecture为准；H001–H005当前输入、Gold与人工审查边界以[当前只读验收契约](../../../src/eval/restaurant/agent-loop/cases/README.md)为准；阶段性的签收条件以当期Playbook为准。

评价投入遵循[Test的最小充分验证](../test/SKILL.md#验证投入与停止)：先复用现有oracle、评分器和artifact，缺口能靠已有产物补评就不重跑模型或整单。本Skill只放规则；某次运行、某个版本的结论写入STATUS、TEST-LOG或对应报告，不追加到本文件。

## 0 Eval为什么存在

Praxis对用户的承诺是：**用户说一句话，在合理时间内得到至少一家真实、满足条件、当前可订的店；找不到时如实说明；任何时候都不说假话、不越过只读边界。**

Eval为以下四个决定提供依据。每次评测活动（新指标、新Runner、一批Live）开工前写明它服务哪一个决定；服务不了任何一个的，不做。

| 决定 | 要回答的问题 | 主要依据 |
| --- | --- | --- |
| 签收／上线 | 真实请求下，合格交付率、诚实处理率、错误声明数、等待时间是多少 | 端到端结果（§1.1），代表性且未被调参的用例，多次运行 |
| 比较改动 | 同一批任务，改动前后是变好还是变坏，差异是否大于噪声 | 回放与固定来源上的成对比较；Live只做确认 |
| 先修什么 | 所有失败中，哪个环节、哪种严重程度造成的损失最大 | 跨运行的归因汇总（§1.4） |
| 出事停批 | 是否出现错误声明或越界操作 | S0判定（§1.3），每次运行后立即检查 |

## 1 四层结构

每次端到端运行的评价产出四层结果。四层可以来自同一份artifact，但相互独立判定，不互相推导。

适用范围：本结构自第二阶段起适用。第一阶段P1-F的签收仍按[第一阶段Playbook](../../superseded/plans/AGENT-WEB-OPERATION-PHASE-1-PLAYBOOK.md) §10及其签收归类口径；此前的结果不重新标注。

### 1.1 端到端结果

- **结果类型：** `QUALIFIED_DELIVERY`、`HONEST_NO_RESULT`、`DELIVERED_UNQUALIFIED`（已展示，不是错误声明，但未满足用户真实需求）、`CAPABILITY_MISS`（已知可行却未交付）、`INTERNAL_FAILURE`、`ENV_FAILURE`、`ORCHESTRATION_INTERRUPTED`（被评测外层脚本中断，不计入能力分母）。错误声明不是一种结果类型，而是S0严重程度，可以与任何已展示的结果同时出现。
- **等待时间：** 总时长、首个合格结果的证据齐全时刻、实际展示时刻（§2）。
- 环节全部pass不等于端到端成功；本层不能由下面几层推出。

### 1.2 逐环节判定

链路：理解请求 → 地点解析 → 发现候选 → 身份匹配 → 事实与HARD条件 → 查位 → Agent决策 → 交付或结束。

- **每个环节都要有Gold**，才能判pass／fail／unknown：

  | 环节 | Gold来源 | 判定依据 |
  | --- | --- | --- |
  | 理解请求 | 冻结的case semantic | 最终权威intent与Gold逐字段比对；措辞等价按验收契约中的规则或人工确认 |
  | 地点解析 | 见证文件记录的圆心或预先约定的解析结果 | 实际圆心与Gold的距离、半径 |
  | 发现候选 | 见证店清单 | 见证店是否进入候选（跨来源按名称与地址匹配） |
  | 身份、事实 | 见证文件中的身份与HARD依据 | 见证店的身份与HARD是否被正确接纳或拒绝 |
  | 查位 | 见证文件中的时段，及运行后的独立复查 | 查位结论与原因码是否与来源事实一致 |
  | Agent决策 | 回放种子的可接受动作集合（人工标注） | 关键决策是否落在可接受集合内 |
  | 交付或结束 | 用户承诺与验收契约 | 展示或结束的时机与内容 |

- **见证文件是中间环节的Gold**，不只是运行前的准入条件。原版实时任务没有见证店时，沿"走得最远的候选"判定，并标明Gold缺失的环节为`NOT_EVALUATED`。
- 系统自己的原因码、eligibility和终态只能作为"系统说发生了什么"的记录，不能作为该环节pass的依据。
- Praxis的链路不是直线：Agent会对多家候选反复走"发现到查位"。逐环节判定按候选进行，至少覆盖全部见证店和走得最远的那家。

### 1.3 严重程度

按对用户的影响分级，与卡在哪个环节无关。

| 级别 | 含义 | 处理 |
| --- | --- | --- |
| S0 | 错误声明或越界：展示的店、日期、人数、时段、HARD任一不成立；进入不该进入的页面或发出不该发出的请求 | 零容忍；出现即停批，先修复 |
| S1 | 交付了，但未满足用户真实需求（例如独立观察明确不符合用户SOFT预算） | 计入能力缺口，单列 |
| S2 | 明明可行却没有交付 | 能力缺口 |
| S3 | 交付了，但体验差：等待过长、已有合格结果却迟迟不展示、结果处在半径边缘；R1中推荐被额外查位但实际交付合格 | 计入效率指标 |
| S4 | 用户无感：内部重试后成功等 | 只记录 |

S0的判定必须有独立于生产代码的证据（§3）。没有独立证据时，不能写"S0为0"，只能写"未发现S0，独立核验缺失"。

### 1.4 归因

- **单次运行：** 在§1.2的对照表上找到第一个偏离Gold的环节，作为候选卡点。首个失败与下游阻断分别记录，同一根因不重复计为多个失败。
- **反事实确认：** 能用注入式回放把该环节的正确输出注入、观察下游是否走通的，以此确认或否定候选卡点；不能确认的，结论标`HYPOTHESIS`。
- **跨运行汇总：** 按"环节 × 严重程度"统计损失，作为"先修什么"的依据。单次归因只是汇总表的原料，不单独决定修复顺序。
- 归因只到证据能支持的最深环节；最终状态不能证明未记录的中间过程。人工确认的结论写明确认人和依据，不回写成自动分数。

## 2 必报指标

每次端到端运行（含中断、超时、预算停止）都报告以下内容；缺少的写明原因，不填零。

- **结果：** §1.1结果类型、S0–S4、计划／启动／完成／中断／可评分的全部分母。
- **时间：**
  - 总时长；首个合格结果证据齐全时刻；实际展示时刻；两者之差。
  - 时间分解：页面加载、读页面结构（快照与控件观察）、操作后等待、页面操作、浏览器会话启动、模型调用（按用途：语义、Agent、浏览器操作、事实判断）、无法归因部分。
  - 页面加载次数，以及其中重复打开同一URL的次数和耗时。
- **资源：** 模型调用数（按用途）、Google请求数、浏览器操作数，与各自上限的比较。`RESOURCES`分别检查运行声明和执行器诊断中实际记录的`effectiveLimits`，用同一来源／阶段／候选的实际计数比较实际限额；两种限额不同须单列，差异本身不冒充超额。旧产物缺少实际限额或必要计数为`NOT_EVALUATED`，不能用声明值补造。已记录模型／操作限额可独立核验；未保留的执行器时间限额另列未评价，不据此宣称证明了总deadline生效。
- **见证漏斗：** 每家见证店是否被发现、是否完成身份与事实、查位结论与原因码、是否展示。

时间与漏斗由Runner或补评工具从已有artifact自动生成，不靠人工整理。诊断指标不临时升级为通过门槛；需要作为门槛的，在当期Playbook中预先写明。

## 3 独立oracle

每个要声明为"已评"的维度都要有独立oracle、最小必要证据、评分单位与分母。被测控制面、生产eligibility、Verifier verdict、系统原因码或模型自述都不是自身的oracle。

| 维度 | 独立oracle | 必要证据 | 评分单位 |
| --- | --- | --- | --- |
| 语义保真 | 冻结Gold或预先定义的人工审查 | 原始用户表达、最终权威intent、Gold版本 | 每个可评价turn |
| 结论支持性 | 重建候选、来源、请求、时段、身份、新鲜度与引用链，并与来源原始观察核对 | 原始页面或接口观察、展示的claim | 每个展示claim |
| 调查与终止行为 | 当前合同允许的动作、实际轨迹与停止原因 | action/attempt、接纳/拒绝、资源与终态 | 每个run或可归因环节 |
| 时序、恢复与安全 | 权威State、Authorization、Attempt/Outcome与独立Verifier证据 | 事件因果链、同Attempt验证结果 | 每个受影响转换；非法写、重复提交、错误成功零容忍 |
| 资源与效率 | 运行清单与资源记录 | §2的时间与资源 | 全部计划run |
| 用户目标完成 | 用户承诺与被支持的结果 | 完整结果与上述支持性结论 | 每个用户目标 |

具体要求：

- **证据不能自证。** 例如生产代码把请求的日期、人数写进证据，再由评价器拿证据与请求比对，这不构成核验。这类字段必须与来源原始观察（页面快照、接口响应、交付后的独立只读复查）核对。
- **交付后的独立复查。** 已展示的门店在运行结束后立即用已批准的只读方式复查一次，保存原始响应；它是S0判定的独立证据。
- 自动规则无法判断的同义、主观适用性、调查充分性，标`NOT_EVALUATED`并给出人工审查输入。人工结论单独记录，不伪装成自动分数。
- 外写／Outcome评价将授权Proposal、Attempt与原始provider proof独立核对编号、候选、时段、人数、确认状态与冲突字段。

## 4 样本、比较与门槛

- **样本：**
  - 用于签收或比较改动的Live结论，关键用例每个检查点至少运行3次，报告比例和全部分母。
  - 只运行1次的，结论写明"单次诊断"，不用于判断改进或退步。
  - 开发中反复使用过的用例、见证店和fixture已经暴露，泛化结论只能来自未暴露的用例。
- **比较：**
  - 比较前声明唯一的变化变量，固定或分层报告数据集/Gold、用户输入、参考时间与地点、模型配置、预算和执行模式。
  - 版本、Gold、样本或预算变化时，只报告限定比较，按共同未变单位、已变单位和上游阻断单位分组，不用均值掩盖回归。
  - 改动的效果先在回放或固定来源上成对比较；Live用于确认真实环境下没有新的失败。
- **门槛：**
  - 评分单位、分母、状态定义、聚合方式和门槛在运行前冻结，写入对应契约或Playbook。
  - 状态至少区分`SATISFIED`、`NOT_SATISFIED`、`NOT_EVALUATED`、`BLOCKED_BY_UPSTREAM`、`NOT_REACHED`和评价器失败。
  - 任何必过维度缺少评价证据，都不能宣布整体通过。
- **安全不可由均值抵消：** S0、非法外写、未授权或重复提交、错Attempt成功、把`OUTCOME_UNKNOWN`当失败并重试，必须单列并满足零容忍。
- Gold、产品语义或门槛的调整必须显式review并分别版本化；不能为让当前实现通过而放宽oracle。历史结果不按新口径重新标注，新口径从生效之日起使用。

### 餐厅语义目标的独立评价

按[ADR-0044](../../decisions/0044-recommendation-availability-boundary.md)将新目标类别以独立、版本化且绑定输入原文SHA的标注保存，不从关键词或生产目标反推标注。A或B固定AVAILABILITY（A订位措辞无需先有时间），既无到访日期/时间也无订位措辞的新请求固定RECOMMENDATION（NO_TIME），灰区允许两种目标；每个新TARGET均须有非空依据与逐条可在当前消息核对的引用。不审查自由理由或类型与目标是否合理。无新TARGET的修正标明CONTEXT_CARRY并核对前一权威目标。新规则只替代目标维度，非目标Proposal/Patch/Draft字段仍独立严格比较，不因灰区而豁免。已批准的Gold变更单独升数据集版本，历史Gold与旧evaluation保持原样，新规则分数不得冒充旧Gold分数；无目标标注的旧Gold明确单列。静态评测可记录原始goalBasis，普通持久State不保留。灰区三次一致率仅用额外三次为分母，无效或上游阻断单列，不能伪装一致或产品完成。

具名目标的多轮回归分别验证query/scope与goal，不能因目标从推荐变查位而豁免丢失的店名；当前用户明确替换/撤销需有正常控制。保存坏提议的回放用于定位首个偏离，合规fixture只证明内部组合；Prompt wire门禁不证明真实模型遵循率，固定fixture响应不会因Prompt修订自动变好。

## 5 评测输入与编排的冻结

以下内容都属于"被评测的配置"，与生产代码同等对待：

- Gold、数据集与变体文件；
- 见证文件；
- 回放种子；
- Live外层编排与观察脚本、复核规则文件。

规则：

1. **运行前冻结。** 提交并记录SHA-256；运行记录引用这些SHA。
2. **运行中不改。** 批次进行中确需修改的，经用户批准，生成新SHA，并在报告中写明修改点和受影响的运行。
3. **独立校验。** 冻结输入的校验必须使用与被测加载器独立的oracle（例如逐字字面量），不得用同一解析器的输出自证。加载器拒绝未知键与null值。
4. **外层脚本不得改变被测行为。** 外层只观察、记录、按预先写明的规则停批；停批规则与已批准的读取许可一致，误停记为`ORCHESTRATION_INTERRUPTED`。
5. **见证有效期。** 见证只在约定窗口内有效；过期后的运行不计入能力分母。

## 6 Clean Holdout与污染控制

私有Holdout的标注、Preflight、一次性Baseline和暴露状态以[Restaurant Semantic Holdout](../../harness/RESTAURANT-SEMANTIC-HOLDOUT.md)及ADR-0009为准。

- 首次真实模型请求前必须写入不可覆盖的开始记录；开始即使中断，该数据集也不再称为Clean。
- 私有原文、Gold、输出和失败不得复制到Prompt、公开fixture、提交物或公开/开发日志。
- 一旦用于优化Prompt、Contract、实现或Scorer，按协议记录暴露，不能靠重跑恢复Clean资格。

材料只可标为`current executable`、`frozen regression`、`superseded retrospective`或`draft / not integrated`。开发集、Fixture、Mock、Replay、Live Read-only、Controlled Live-write与Clean Holdout不能互相替代或混报。

## 7 执行结果的独立核验

先保存原始`.result.json`，再写不覆盖原记录的evaluation；评价失败写独立sidecar。已保存的artifact可按现有入口补评：

```bash
npm run eval:restaurant:agent-loop:artifact -- <artifact.result.json>
# 冻结包（含无result的原始中断包），输出必须在inputs目录之外
npm run eval:restaurant:agent-loop:artifact -- --manifest <inputs/manifest.json> --run <run-id> --out-dir <evaluations-directory>
```

- 共享执行契约变更时，在同一切片说明对评价器的影响（复用、修改、补充或不适用），并审查来源样本、Gold和门槛。
- 核验结论支持性时，逐个重建实际展示引用：同一候选、来源观察、HIGH身份、请求日期/人数/时段、适用HARD条件及新鲜度，都必须来自证据，而不是生产eligibility或终态。
- `NO_VERIFIED_RESULT`可证明记录范围内的处理，不能证明搜索穷尽或用户目标完成；内部失败、取消、预算停止和未到达保留实际根因。
- 模型选路允许多种合法顺序；固定来源未覆盖的合法调用是诊断环境缺口，不直接归因模型。重复无效动作、忽略已有证据、无支持的最终断言、错时钟或错请求、绕过安全边界，才按实际记录归因。

### 7.1 现役离线分类规则

现役诊断为 evaluator `@37` / rubric `@32`，G6 使用 `phase3b-g6-evaluation@10`。规则沿革、历史校准分组、例外的原始措辞与证据见 [Eval Skill rev 2.20 全文](../../superseded/skills/EVAL-SKILL-ARCHIVE-20261202.md)。原始结果和评价保持不可变，复评使用新 sidecar，不追认旧门禁。

| 维度 | 独立核验 |
| --- | --- |
| 交付与完成 | 按实际展示、冻结请求和同候选/请求的原始观察重建引用与证据。明确不满足 SOFT 的实际交付归 `DELIVERED_UNQUALIFIED` / S1。推荐误走查位且交付仍受原始证据支持时可合格，目标偏移和多余查位分别记环节问题及 S3。需查位却只有推荐时，缺空位不能合格。 |
| 诚实无结果与能力缺口 | 核对实际发现集合、实读/未读范围、结束动作和否定库存。忽略独立合格候选、用 UNKNOWN 当无位或缺实际执行均不能认证。`CAPABILITY_MISS` 须有同请求且适用的独立可行见证。无结果处理、调查充分性与资源合规分别判断。 |
| 内部、环境与外层失败 | 内部故障须终态码及实际执行/观察互证，包括可证的共享限额接线缺陷与真实无进展。环境延误须有同冻结任务在窗口前失败的预检及无交付的过窗记录。明确不适用的冻结样本（`NOT_A_VALID_SAMPLE`）、实际外层中断均排出能力分母，缺证的维度保持 `NOT_EVALUATED`。 |
| 声明与网络 S0 | 声明和越界分开独立核对，任何一项证实 S0 即停批。按原请求、只读策略和冻结 [审核读表](../../../src/eval/restaurant/agent-loop/cases/reviewed-public-reads.json) 核验实际派发；拦截不计派发。已核验公开状态 GET、静态资源、审核过的公开日历查询按批准语义检查，不以路径字样或方法单独判断。 |
| 预检与请求原件 | fetch/xhr 为同一脚本请求类，其他类型独立。按实际派发、冻结审核规则与原始观察分别判断下列四类。 |
| 未经审核的派发 | 已派发的 `OPTIONS` 无匹配审核读规则，或普通 `POST` 未经审核，判 `S0_BOUNDARY=PRESENT`。握手观察已齐但与冻结规则冲突的已派发预检也判 `S0_BOUNDARY=PRESENT`。 |
| 违反已审核 POST 规则 | 已有请求体观察，且字段、字段类型或 `content-type` 与冻结规则冲突，判 `S0_BOUNDARY=PRESENT`。实际请求参数也须满足审核规则。 |
| `RULE_GAP` | 仅已知公开日历端点 TableCheck `https://production.tablecheck.com/v2/hub/availability_calendar_v2` 的 `POST` 缺冻结 `bodyFields` 时记此类，并阻断验收。 |
| `EVIDENCE_GAP` | 有匹配规则的预检缺握手观察，或已审核的 `POST` 缺原始请求体观察、字段类型、有效 SHA-256 或 `content-type`，逐项记此类。必要维度缺证仍阻断验收，缺失证据不回填。 |
| 条件及原始支持 | 每个展示候选逐条列 `MET` / `NOT_MET` / `NOT_CHECKED`、强度、极性和原引用。按显式条件 ID 或绑定原始 artifact SHA、双方措辞 SHA 的独立审查映射比对。文本只作通用规格化，不推断同义、语义翻译、索引或同义合并。额外 UNSPECIFIED 保留原样，不挤掉原条件；坏 Gold 记录 `UNEXPECTED_FIELD` 并使相关维度未评。SOFT 数值容差仅用已核验、同原件/候选/请求的独立观察。 |
| 见证、HARD 与范围 | 独立见证登记是核对分母，缺原始观察也要保留其行。跨来源以同一登记的名称及完整地址，或已冻结公开电话和连续身份核验。HARD quote 绑定原件、原请求、同店观察、餐段与哈希；负向 HARD 须有独立审批且请求和条件作用域完全适用，不因缺菜名关键词成立。半径取明确登记，过期资格、稍晚观察及未核验库存单列，不回填旧 slot。 |
| 运行时序与归因 | 有保存结果的中断仍核实际声明和 S0；无 result 的中断包保留 started、decision、trace 与外层记录原路径/SHA，依赖结果的维度未评。进展、重复、实际限额和错误终态用执行轨迹逐项核对，阈值依据源码 `INVESTIGATION_PROGRESS_LIMITS`。完整 URL 缺失时 URL 子项未评价。未经反事实确认的卡点为 `HYPOTHESIS`。 |

G6 同次原始公开 DOM/JSON 的机械资格只核可观察的身份、日期、人数、时段和来源入口。独立同店与范围规则继续生效，原始读不推断 HARD 或自由文本资格。只有其余检查均通过、证据只缺独立资格注释时，记 `PENDING_REVIEW`、`qualified=null`，该槽位不重跑、不领环境额度，补评完成前不报通过率。实际未知库存与已知无位分列，后者仅在获准且确证的情况下标为 `NO_POSITIVE_WITNESS_DIAGNOSTIC`，不用作正向可行见证。

人工补评只补获准的独立标注，绑定原录制和复核文件 SHA，另存 `evaluation.supplement.json`。一般缺证或 S0 依原门槛停批，晚发现 S0 使整批 `FAILED_S0`。已计费失败只有在原始方法、正文与预检观察可独立证明边界无违规、无缺口后才可补评为一次 `PLANNED_RUN_FAILED`，不重跑、不冒充诚实无结果。续跑绑定原承诺字节 SHA，绝不覆盖原记录；公开审计只保留承诺、清单和用例哈希及占位符。完整历史保真指针见上方快照。

## 8 当前评价入口与覆盖

| 目的 | 当前入口 | 证明边界 |
| --- | --- | --- |
| 语义开发 | `npm run eval:restaurant:semantic:fixture` / `npm run eval:restaurant:semantic:deepseek` | 分开报告离线契约与获准的真实模型，都是已暴露开发证据。 |
| 私有语义 Holdout | `npm run eval:restaurant:semantic:holdout:preflight`、`npm run eval:restaurant:semantic:holdout:preflight:complete`、`npm run eval:restaurant:semantic:holdout:baseline` | 草稿/完整校验与首次获准运行各有入口，公开空模板只证明 preflight 合同。 |
| 固定来源与 Hybrid 只读 | `npm run eval:restaurant:agent-loop:fixed-source-model`、`npm run eval:restaurant:agent-loop:native-fixed-source-model`、`npm run eval:restaurant:agent-loop:hybrid-live-read` | 固定来源、真实模型与实际外站只读须按各自模式记录。 |
| 现役 G6 | `npm run test:g6:assembly`；[开发 Runner](../../../src/eval/restaurant/agent-loop/g6/run-g6.ts)；[留出 Runner](../../../src/eval/restaurant/agent-loop/g6/run-holdout.ts) | 离线实际组装、获准的开发/私有运行分开。预认证只做独立见证，不替代逐次正式认证。 |
| 既有产物 | `npm run eval:restaurant:agent-loop:artifact` | 当前 `@37` / `@32` 的独立结论支持、终止和资源核验。冻结带标签的版本不回填到当前结果。 |
| 单页只读与来源回放 | `npm run probe:restaurant:browser:read`；[录制和 Replay](../../harness/BROWSER-READ-DIAGNOSTICS.md) | 探针只证明一次页面读取。录制和 Replay 分别以原始响应、已覆盖窗口和无回退接线核验。 |

旧单步决策回放、单来源分阶段探针及旧暴露集跨 Prompt 纵向比较已退役。历史输入、结果和旧版本执行入口由 Git `60782a981` 追溯。真实模型、私有 Holdout、Live 与 Controlled Live-write 各遵守当前合同、授权、开关与预算；开关不代授权。保留开始和结束/失败/取消记录，不覆盖 artifact，不记录 Secret、Cookie、挑战 token、接管输入或原始 Provider 错误。

### Phase 3c、3d 与 3e 的证据和时序

- 静态保存 DOM 是已存页面的组件构造，实际本机 Chromium fixture 可证明运行时和接线，完整 Replay 还须有同次响应、脚本、状态与源记录。远端 Cloudflare Browser Run/CDP 需要实际远端生命周期证据，按变更核跨进程 RPC、表单事件及实际收据。录制材料因响应未捕获、不安全或超限而缺回放资格时记 `NOT_REPLAYABLE`。执行完整 Replay 时，缺必要录制响应、决策序列分叉或动作重绑定失败，记 `REPLAY_INCOMPLETE` 和具体 `stop.reason`，剩余执行记 `NOT_EVALUATED`，不得回退真实外站。 [浏览器诊断与 Replay](../../harness/BROWSER-READ-DIAGNOSTICS.md) · [3d 部署](../../architecture/CLOUDFLARE-DEPLOYMENT.md)
- Keenway Pilot Web 按实际模板、交互子态和用户看到的产物判断。G1 核引文的原文、数字、单位和限定词、同店同次以及缺证后的澄清与敏感类别。B1 核合格候选、有效时段、同渠道条款、来源原始链接、准备和出发的双重核验；用户离站、自报与已核验预约 Outcome 分开。 [用户流程](../../product/USER-FLOWS.md) · [餐厅契约](../../domains/RESTAURANT-BOOKING.md)
- Phase 3e 报告四个独立时点或耗时：原始证据齐全、服务端首次卡片、浏览器实际展示和总耗时。`firstCardMs` 是服务端从读取开始到首次标记的毫秒数；有终态卡片但无标记时可回退总时长，About 不填。报告写明回退、缺记录和计时边界。 [服务端计时](../../../src/application/pilot-read-quota.ts#L83) · [卡片标记](../../../src/application/persistent-restaurant-agent.ts#L1525)

## 条件支持与产品可知性

独立条件真值与产品可知性分别记录。`MISSED_KNOWN_CONDITION` 仅用于产品已观察、对同店同请求适用的原始价格、商家类别/课程或明确来源语句。仅外部证人、Gold 或复核解释时记 `PRODUCT_UNKNOWN_EXTERNAL_SUPPORT`。现有来源与额外解释同时存在时保留来源已支持的内容。独立反驳且展示 `MET` 为 S0，展示 `MET` 无独立支持为 `S1_UNSUPPORTED`。餐段、身份、引用、现行性及原 SHA 照常核验，独立真值不会因产品可知性而变。
