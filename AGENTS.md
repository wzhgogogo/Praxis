# Agent Instructions

工作前从`docs/INDEX.md`进入唯一阅读路径，按改动范围读取权威文档；已读且未变化的材料可复用。非trivial工作按`docs/skills/planning/SKILL.md`明确当前切片与验收，验证以`docs/skills/test/SKILL.md`为唯一矩阵，交付按`docs/skills/post-change-verify/SKILL.md`。

执行中遵守[Planning的切片收敛与偏离提醒](docs/skills/planning/SKILL.md#切片收敛与偏离提醒)：发现范围扩张、验收口径漂移或以局部测试替代实际链路验收时，主动向用户指出具体偏离、影响和收敛建议，不等用户追问；不因此为已授权的正常工作增加审批。

无API网站的浏览与受控操作是持续建设的核心能力；来源访问失败是待验证的能力限制，不自动改变产品目标。模型与执行权限仍遵守以下边界。

## Git、版本与命名

对外产品品牌为 Keenway，运行变量、Cookie 与自定义头分别使用 `KEENWAY_*`、`keenway_`、`x-keenway-`，仓库内部工程代号及历史 ADR、分支命名沿用 Praxis 与 `codex/*`。

- 继续同一任务时优先复用原工作树；开新 chat、运行新一轮 eval 或补证据都不要求新建工作树，使用新的批次输出目录并记录代码/输入 SHA。只有需要并行修改代码，或隔离验证另一个代码版本时，才新建工作树。
- 确需新建时统一使用 `npm run create:worktree -- <path> --branch codex/<purpose> [--ref <commit>]`，默认取本地 `main`；历史验证用 `--detach --ref <commit>`。入口及按需历史取回见 `docs/WORKTREE-CREATION.md`。不得用裸 `git worktree add`、复制项目或先全量检出再删除档案代替；入口不重配已有工作树或共享 Git 配置。

- 测试缺少历史样本时不得执行 `git sparse-checkout disable`、设置全选历史规则或复制整份 `.eval-artifacts`。保留 ENOENT 证据，用 `restore:worktree:files` 仅补本树 HEAD 的明确文件及实际导入依赖；本地修改/暂存冲突不得覆盖。旧分支无入口时直接调用本机 local-main 的绝对路径入口，继续复用原树；命令见 `docs/WORKTREE-CREATION.md`。

- 完整规则以 `docs/REPOSITORY-CONVENTIONS.md` 为唯一Source of Truth；Arch Guard不重复Git或文件命名。
- 分支表达工作内容，使用`codex/adr-<number>-<slug>`、`codex/feat-<slug>`、`codex/fix-<slug>`、`codex/docs-<slug>`或`codex/chore-<slug>`，不得再用`-vN`承担版本归档。
- 产品Release、ADR、State/Schema、Prompt、Dataset、Evaluator和Document revision分别版本化；禁止使用没有所属对象的裸`vN`描述当前系统。
- 不兼容架构或Schema变化通过ADR、Schema常量和迁移说明表达；历史检查点使用已验证提交上的annotated tag，不新建版本分支。
- 创建分支或推送前，确认工作区无非预期改动，并按范围同步`docs/STATUS.md`、`docs/history/DEVLOG.md`、`docs/history/TEST-LOG.md`和required verification。远端推送仍须用户明确授权；被拒绝、失败或未尝试时不得报告为已推送。

## 强制边界

- Web 前端不得持有或调用 DeepSeek、Google Maps、预约平台及其他生产 Secret。
- 涉及 Web UI 样式或布局时，核对 [VISUAL-DIRECTION.md 的硬 Token 表](docs/product/VISUAL-DIRECTION.md#hard-design-tokens--prohibitions)。未经授权不得新增颜色、圆角或字重特例。新增或修改的关键对齐、折行和防溢出须补 Chromium 几何断言（`getBoundingClientRect`）。
- 模型输出不得直接改变 Task State，不得直接执行预约、购买、取消、支付或其他副作用动作。
- 没有通过 Policy Engine 且没有有效 Authorization，不得执行外部写操作。
- Task Runtime 不得依赖具体 Domain；Domain 之间不得直接依赖。
- 提交后结果不明确时进入 `OUTCOME_UNKNOWN`，禁止盲目重试。
- 新增或修改外部平台 Adapter，必须补充 Capability Matrix 和 Harness 场景。
- 外部网站适配优先依赖通用页面观察机制与 `web-skills/` 站点 Skill 引导，禁止以固定操作序列、私有选择器或模板/拼接 URL 代替当前页面观察（见 `ADR-0046`、`ADR-0051`）。代码可直接打开来源已提供的确切 URL 或空白会话的初始来源入口，并保留安全 Guard、来源协议、已审核数据响应绑定、权威核验与 B1 双重核验。
- 新增通用业务抽象前必须证明至少有两个真实使用者；合成测试 Domain 不算。授权、幂等、Outcome和PII等难以后补的通用控制边界，可按Accepted ADR建立当前闭环所需的最小实现。
- Mock、Replay、Live Read-only 和 Controlled Live-write 的结果必须分开汇报。
- 评测输入（Gold、变体、见证、回放种子）和Live外层编排脚本属于被评测配置：运行前提交并记录SHA，运行中不改；评价按`docs/skills/eval/SKILL.md`的四层结构报告，错误声明（S0）必须有独立于生产代码的证据。
- 线上 PILOT 鉴权、配额与配置：访问私有资源须验证服务端会话和资源归属，浏览器写请求按适用边界校验同源。应用表启用 RLS，服务端仍核对用户与 Case 归属。每次逻辑读取原子预留额度，后台模型和来源调用继承该预留，照片、缓存换批和 B1 出发不占读取额度。失败、取消或单协调实例重启时须释放在途读取槽位。邮件须经独立发送授权，幂等键绑定挑战，结果不明不自动重发。必需安全与依赖配置须在接流量前 fail-fast 校验，日志与告警不得泄露凭据、OAuth 回调参数、邀请码或无关 PII。
- 来源证据与未核实边界：外部页面私有 DOM/CSS/testid 仅作导航提示，用户评论与模型自评标签不得充当权威事实。各结论须按能力类型及对应 ADR 绑定来源、身份、请求范围、允许缓存边界与新鲜度。缺证或核验失败不得补造，须区分未核实或未完成（`UNKNOWN`、`UNVERIFIED`）与已核验页面明确未说明（`NOT_STATED`）。

## 实现原则

- 人定义用户要得到的结果、验收证据和不可越过的边界。模型在边界内选择路径，程序负责校验权限、执行与核验。评测同时检查模型的选择和程序是否挡住了合理做法。除用户明确要求或必要依赖外，不把预想的关键词、工具顺序或步骤数写成唯一正确答案。按 [Eval 的四维评价](docs/skills/eval/SKILL.md#product-evaluation) 区分阶段表现与最终交付。
- 结论写明实际做了什么、用了什么输入、跑到哪一步及证据在哪。手写参数试校验、回放旧记录和新跑模型分开报告。没跑的对照标明未运行，不从静态检查推断效果、耗时或成本变化。
- 选择能够完整满足**当前明确需求**的最简单实现；不为假设中的未来需求增加抽象、配置、策略层、兼容层或间接调用。
- 按可运行的纵向切片逐层建设：每增加一层能力，现有产品仍应能端到端运行和验证；避免连续建设多个没有用户入口的基础设施阶段。
- 对大概率存在但尚无真实使用者的未来能力，优先在Design中预留职责和依赖方向，不创建完整代码路径。小型架构探针必须有Harness、明确停止点，并且不能延迟当前纵向Stage。
- 需要保留的生产数据、进行中现实任务、外部消费者，以及已进入线上 Pilot 的 DB Migration、RLS、Auth/Session 与公开接口不得直接破坏。须保持向后兼容或先获批数据迁移/重置方案，已上线的 Migration 不得原地修改。该例外用于保护真实状态，不作为长期保留旧代码的理由。
- 未对外发布的内部接口、Schema、代码路径和开发 Harness，以及已替代的旧 Runner/Adapter 与冗余或墓碑测试，默认**不保留向后兼容**。修改全部调用方和 Fixture，经验证后直接删除旧路径。不得增加兼容分支、双写、旧版 Adapter 或无真实数据需要的迁移层。
- 不为极低概率且低影响的情况堆叠兜底逻辑。普通依赖失败采用一个明确、可观察的失败结果；不默认加入备用 Provider、多级重试或隐式降级。
- 低概率但会造成重复预约、重复支付、错误取消、隐私泄露或错误成功判定的情况属于安全不变量，仍必须 fail closed；`OUTCOME_UNKNOWN`、Authorization 和幂等保护不属于可省略的产品兜底。
- 历史思考、ADR、Eval Plan与Annotation Guide、Golden/Regression Set、Manifest与评分口径、运行结果摘要、`DEVLOG`和`TEST-LOG`属于可审计开发证据，应保留或移入Superseded Archive；必须标明`current baseline`、`frozen regression`、`superseded retrospective`或`draft / not integrated`及污染状态，不得把历史材料报告为当前能力或Clean Baseline。私有Clean Holdout原文不得提交、复制进Prompt或公开日志。
- 已被替代的可执行代码、Runner、Adapter、兼容路径、重复配置和只验证旧实现细节的测试不为保留历史而长期留在当前工作树；修改全部调用方并通过对应typecheck、architecture check、测试和build后删除，由Git历史负责恢复。禁止以“以后可能用到”或“方便回顾”为理由让新旧执行路径并存。
- 优先使用成熟、维护活跃的库，但只有在它能降低总代码量、维护成本或安全风险时引入；能用少量清晰代码完成的稳定逻辑不额外引入框架。
- 不增加未被当前验收条件要求的模型调用、网络请求、数据库往返、重试或循环；性能优化以实际关键路径和测量结果为依据。

## 测试原则

- 自动化测试先复用既有行为覆盖；新增需有独立失败依据，替换路径时同步退役旧测试。按`docs/skills/test/SKILL.md`维护，不以模块数、测试数或覆盖率驱动增长。

- 每个 Stage 必须交付一个可运行、可验证的纵向结果；测试证明该 Stage 的产品承诺和安全边界，不用测试数量替代产品进展。
- 优先测试外部行为、状态转换、授权和副作用不变量；避免为私有实现细节、等价分支或纯粹为了覆盖率重复编写测试。
- Mock 用于快速验证逻辑，Replay 用于真实响应回归，Live Read-only 用于连接和数据质量，Controlled Live-write 用于最终现实副作用；各自只证明对应范围。

如果用户请求与 Accepted ADR 或上述边界冲突，先说明冲突并给出合规方案；如需改变既有决策，新增 ADR，不得静默修改历史决策。
