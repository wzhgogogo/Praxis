# Repository Naming and Version Conventions

- Status: Accepted
- Document revision: 1.12
- Last updated: 2026-12-01
- Source of truth for: Git branch/tag、版本标识、目录、文件、Eval数据和文档命名
- Related ADRs: [ADR Index](decisions/README.md)
- Related documents: [Documentation Index](INDEX.md), [Agent Instructions](../AGENTS.md)

## 职责与边界

本文件是仓库命名与版本治理的唯一Source of Truth。`AGENTS.md`只保留必须遵守的摘要和本文件入口；`arch-guard`只保护架构、安全、状态权威和执行边界，不承载Git或文件命名规则。

命名治理不改变Accepted ADR的技术决策。历史ADR、Dev Log、Test Log、Git提交和已生成Artifact保留当时使用的名称，不为追求表面一致而重写历史。

Keenway 是对外产品品牌，运行变量、Cookie 与自定义头分别沿用 `KEENWAY_*`、`keenway_`、`x-keenway-`，仓库内部工程代号和历史 ADR、分支命名沿用 Praxis 与 `codex/*`。

## 版本轴

禁止使用没有所属对象的裸`vN`描述“当前系统”，也不再使用`Restaurant vN`作为产品、架构、分支、State、Prompt和Eval的总版本。每个版本必须说明自己属于哪个对象。

| 对象 | 规范标识 | 何时变化 | 不用于 |
|---|---|---|---|
| 产品发布 | `praxis-v0.2.0` | 形成经过验证、可交付的产品Release | 普通开发分支、ADR迭代 |
| 架构决策 | `ADR-0013` | 接受或替代架构决策 | Schema、Prompt或Dataset版本 |
| 持久State | `restaurant-state@12` | 持久结构或语义不兼容变化 | 分支名、产品Release |
| Contract/Schema | `restaurant-semantic-proposal@3` | 机器契约不兼容变化 | Prompt实验、文档修订 |
| Prompt | `restaurant-semantic-prompt@10` | Prompt文本或行为口径变化 | State或Dataset版本 |
| Dataset | `restaurant-semantic-holdout@2` | Case集合或Gold语义变化 | Evaluator实现版本 |
| Evaluator/Scorer | `restaurant-semantic-scorer@3` | 评分语义或归因口径变化 | Dataset版本 |
| 文档 | `Document revision: 1.0` | 文档结构或说明显著变化 | 产品、架构或代码版本 |

机器字段已有更窄上下文时可以只保存数值，例如`schemaVersion: "3"`；状态摘要、PR、提交说明和文档正文必须写出所属对象。历史Artifact中的`v4`、`v5`等值保持不变，以免破坏审计链。

## Git分支与Tag

继续同一任务优先复用原工作树。新 chat、新一轮 eval、补证据都可以继续使用原树：分别保存批次输出、冻结所需代码/输入 SHA，不因这些操作自动复制项目或创建工作树。只有并行修改代码或隔离验证另一个代码版本，才需要新树。

新工作树唯一入口是 `npm run create:worktree -- <path> --branch codex/<purpose>`，默认基于本地 `main`，支持暂不推送的本地集成；需要远端或历史快照时显式传 `--ref origin/main` 或 `--detach --ref <commit>`。入口不自动 fetch、不复制 `.env`/`node_modules`，先 no-checkout、再只配置新树稀疏规则、最后首次检出代码与必需样本。不得以裸 `git worktree add`、复制项目或先全量检出再删除代替；不重配其他 chat 的树或共享配置。按需历史取回与限制见 [Worktree Creation](WORKTREE-CREATION.md)。

测试缺少历史文件时只按当前 HEAD 的精确路径补齐文件与实际导入闭包，禁止关闭稀疏检出、全选历史或复制整份档案。旧分支调用本机 local-main 的绝对路径入口，不为获取新指引修改冻结代码；具体命令与保护边界见 [Worktree Creation](WORKTREE-CREATION.md)。

开发分支表达“正在完成的工作”，不承担版本归档职责：

```text
codex/adr-<number>-<slug>
codex/feat-<slug>
codex/fix-<slug>
codex/docs-<slug>
codex/chore-<slug>
```

示例：

```text
codex/adr-0010-restaurant-agent-loop
codex/fix-semantic-holdout-runner
codex/docs-repository-conventions
```

- 分支名使用小写ASCII kebab-case；除固定`codex/`前缀外不增加层级。
- 分支名不包含产品Release、State、Schema、Prompt、Dataset或Evaluator版本。
- 不兼容Schema或架构变化通过对应Schema常量、ADR和迁移说明表达，不为此创建`-vN`分支。
- 从第三阶段起，`main`是唯一主线。所有新工作分支均从同步后的最新`main`创建；完成验证且复核通过后合并回`main`。除非需并行维护多个已发布版本，否则默认不建立长期 Release branch。
- `codex/feat-live-restaurant-read-path`保留为第二阶段历史指针，对应`phase2-signoff`；不再提交新内容或合入新工作，不随`main`前移，也不再作为新工作分支的起点。
- 用户于2026-10-23决定保留全部远端分支，不删除任何分支；此前第二阶段的分支删除提案关闭。已合并、已打tag或已退役均不构成自动清理的依据。
- 历史检查点使用不可移动的annotated tag，例如`checkpoint/adr-0010`；产品交付使用`praxis-v<semver>`。Tag只能指向已验证提交。
- 旧`codex/restaurant-decision-v14`至`v17`分支是历史指针，不继续承载新工作，也不据此推导当前能力。

## Migration与开发数据重置

- 已进入`POSTGRES_MIGRATIONS`的Migration ID及其SQL语义不可原地修改。修复Schema必须追加新的Migration；即使当前只有本地开发库，也不得改写已经被其他开发环境应用的历史ID。
- `restaurant-state@7`、`restaurant-state@8`、`restaurant-state@9`、`restaurant-state@11` 是早于 Pilot 的不兼容历史开发 State，只可能存在于当时的本地开发数据中，绝不自动转换、重放或在应用启动时删除。当前持久 State 以 [TaskDefinition 中的 schemaVersion](../src/domains/restaurant/task-definition.ts) 和文末 [restaurant-state@25 边界](#2026-11-03-named-outlet-intent-boundary) 为准。
- 如需继续使用同一台本机开发数据库，先备份所需调试信息，再显式执行`KEENWAY_ALLOW_DEV_RESTAURANT_STATE_RESET=1 npm run reset:dev:restaurant-state`。该命令只接受localhost `DATABASE_URL`，且只删除schema version为`7`、`8`或`9`的`restaurant.booking` Task及其级联本地记录。
- 该重置命令不是迁移工具，不得用于Pilot、staging、production或任何含真实进行中Task的数据。出现这类数据时，必须先设计并接受专门的迁移/保留方案。

## 目录与文件

### 源码

- TypeScript目录和文件使用小写kebab-case；测试与实现同名并使用`.test.ts`。
- 文件名描述当前职责，不保留已被替代的架构角色；例如Action Validator不得继续命名为`decision-kernel.ts`。
- 不在源码目录名中写架构、分支、Prompt或Schema版本。
- 禁止空格、无扩展名、`final`、`new`、`latest`、`old`等相对状态词。

### Eval

Eval先按Domain，再按评测对象组织：

```text
src/eval/
├── restaurant/
│   ├── semantic/
│   │   ├── cases/
│   │   ├── drafts/
│   │   └── runners/
│   ├── agent-loop/
│   │   └── drafts/
│   └── search-fixture/
└── shared/
```

- 代码目录不带版本；Dataset与Evaluator版本写在Manifest或导出的版本常量中。
- 只有多个不可变Dataset必须同时存在时，才允许`datasets/<dataset-id>/v2/`。
- JSON必须是合法单一JSON文档，JSONL必须一行一个完整JSON值，YAML使用`.yaml`，Markdown使用`.md`。
- Case ID使用稳定的有界前缀，例如`SEM-REG-001`、`SEM-HOLD-001`、`AGENT-E2E-001`；cohort、session和turn分别存字段，不把全部语义编码进文件名。
- Eval材料必须标记为`current executable`、`frozen regression`、`superseded retrospective`或`draft / not integrated`。当前Runner输入放`cases/`；尚未接入Runner/Scorer的Plan、Case候选和Rubric放`drafts/`，不得混入默认命令。
- 历史Eval Plan、Annotation Guide、Golden/Regression Set、Manifest、评分口径和结果证据保留或归档；私有Clean Holdout原文只留在Git忽略的安全位置。已替代的可执行代码、兼容路径和重复测试由Git历史恢复，不为回顾目的与当前路径并存。

### 文档

- 根入口保留约定名：`README.md`、`AGENTS.md`、`docs/INDEX.md`、`docs/STATUS.md`、`docs/roadmap.md`。
- 当前产品、架构、Domain、Integration和Harness设计沿用大写kebab-case，例如`AGENT-ORCHESTRATION.md`。
- ADR使用四位编号加小写kebab-case，例如`0010-restaurant-agent-loop-action-validation.md`。
- Skill目录使用小写kebab-case，入口固定为`SKILL.md`。
- 文档页头使用`Document revision`，不使用容易被误解为产品版本的通用`Version`。
- Superseded文档不出现在当前阅读主链；需要高频追溯时移入Archive，否则由Git历史保留。
- `docs/brainstorming/`保留历史思考，`docs/history/`保留追加式实施与验证日志，`docs/superseded/`保留仍有Review价值但不再生效的Plan、Golden与设计；三者都不是当前能力Source of Truth。
- 月度历史导航位于`docs/history/monthly/YYYY-MM.md`（摘要）与`YYYY-MM-index.md`（逐条索引），入口为`docs/history/README.md`。按原记录标题日期分月，保留原始日志、重复记录和原锚点；摘要不替代执行artifact、evaluation或当前STATUS。新记录同步本月索引，已结束月份仅因新证据或导航错误修订。

## 命令

npm脚本按`动作:domain:对象:模式`命名：

```text
eval:restaurant:semantic:fixture
eval:restaurant:semantic:holdout:preflight
```

命令名不包含当前架构版本；历史命令只在历史日志中保留。

## 交付检查

创建分支、提交或交付前确认：

1. 分支名描述当前工作且不含混合版本；
2. 新文件无空格、有正确扩展名且职责与名称一致；
3. 每个版本号都能明确回答“谁的版本”；
4. 当前事实只在`STATUS.md`汇总，README和Roadmap不复制完整状态；
5. 历史ADR、日志和Artifact未被机械改写；
6. 本地commit、当前branch、tag和远端push结果分别如实报告。

### 2026-11-03 named-outlet intent boundary

User-approved restaurant-state@25 / TaskDefinition@23 allow persistent SearchIntent.area to be absent only for an explicit named outlet. This is incompatible with the State@24 complete-intent area requirement. SQL schema/migrations do not change, and the implementation performs no automatic snapshot conversion, deletion or database reset. Existing State@24 task data remains historical; any actual data handling follows the explicit existing preservation/reset authorization process. Semantic Proposal@4 / Prompt@26 / Intent Draft@3 are unchanged.
