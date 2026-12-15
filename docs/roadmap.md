# Praxis Roadmap

- Status: Accepted
- Document revision: 4.5
- Last updated: 2026-12-16
- Source of truth for: 产品纵向阶段、进入条件、范围和退出标准。
- Related documents: [STATUS](STATUS.md) · [MVP PRD](product/MVP-PRD.md) · [ADR 索引](decisions/README.md) · [历史路线图](superseded/ROADMAP-BEFORE-REPOSITORY-REVIEW.md)

## 已完成的阶段

| 阶段 | 收尾范围 |
| --- | --- |
| Phase 1 | Restaurant Domain 与最小执行控制面，Mock 验证权限、幂等、Outcome 和恢复。 |
| Phase 2 | 可恢复工作区、跨会话 Case 与用户隔离，以及单路径真实只读诊断。 |
| Phase 3a | 受审查的来源读取、网络边界、公开控件与页面观察。 |
| Phase 3b | 同店身份、条件和空位证据的只读调查，来源交接与诊断验证。 |
| Phase 3c | 响应式选店工作区、About 与相册、条件调整、来源问答和 B1 交接。 |
| Phase 3d | Keenway 单协调容器部署、PILOT 认证与配额、来源限流及远端 CDP 只读链路。 |

完成状态按各阶段已验证的范围签收。测试分母、人工走查与仍未验证的能力见 [STATUS](STATUS.md)。旧阶段的计划、取舍和验收背景见 [历史归档](superseded/README.md)。

## Phase 3e · 运行与只读质量验证

方向是部署后的稳定性、可观察性和规模化 Live Read-only 验证。具体批次、预算、样本与签收门槛在开始前另行确定。Controlled Live-write 仍需独立授权、真实回执和清理验证。

| 切片 | 发布状态与范围 |
| --- | --- |
| 3e-1 / 3e-1.1 | 首批止损、失败重试、TableCheck B1、首卡计量及模型取消。 |
| 3e-2 | 日本餐厅范围门禁和 47 都道府县目录。 |
| 3e-3a / 3e-3a.1 | 双路查位、单店刷新、访次编辑候选复用、核实门店直达和当前批优先。 |
| 3e-3b-1 | 跨批复用浏览器、收敛发现与刷新开销、稳定三个模型前缀。 |
| 3e-3b-2 | Tabelog 四人查询、查位顺序和 Find more、决策输入压缩与 Handoff。 |
| 3e-3b-3 | 前端硬规范、样式拆分、输入框和过期卡刷新反馈。 |
| 公开攻略 | 日本餐厅订位、团体与亲子、无麸质与纯素三篇和 Guides 目录。 |
| [3e-4](#phase-3e-4) | 已发布于 `main@33a2d6fd7`。语义 Prompt 瘦身、饮食安全方案 B、发现会话复用与单店刷新绑定。 |
| 3e-4.1 | 已发布。发布代码 `8cc21c3f9`，冻结源码 `787c28078`。[生产 SHA 与版本](../.eval-artifacts/local/phase-3e-4-1-release-20261210/release.json)。复用已核实门店页、补强明确钟点与推断人数的语义、修正列表确认反馈及固定源评测入口。补齐 Tabelog 默认查位响应、缺日期早停与搜名跨县跳过。[收尾验收](history/TEST-LOG.md#phase-3e-4-1-final-20261210) |

<a id="phase-3e-4"></a>

### Phase 3e-4 · 语义 Prompt 瘦身（已发布）

语义 Prompt v32 保持静态前缀。把 Round 28 十句和限定星期回放纳入默认测试。非医疗饮食选项允许严格蕴含。医疗与过敏采用方案 B，要求商家明文核实才标 Confirmed，已知冲突拦截，有来源但无法确认的候选显示 Not verified 及订位前确认提示。健康发现会话可交给查位 worker 复用，日常验证保持离线，明确授权时使用 `verify:live:journey`。

保留三条 Gold5 验收：

- `SR05-T01`：禁烟硬条件以 `NEGATIVE + HARD + "smoking"` 保存。
- `SR01-T02`：改为 3 人并移除 `yakiniku`，最终 `target.query` 清除 `for two`。
- `SR09-T02`：地点改为 `near our office`，最终 `target.query` 清除酒店描述。

<a id="phase-3e-5"></a>

### Phase 3e-5 · 真实用户语义与店规抽取

采用切法 1，安排在连续日期之前。沿用现有 Runtime、权限层与 Browser Agent 操作面，使用现有搜索 Provider。

- **A1 · 语义小补丁**。把 `verified ...` 等对助手的核实要求与餐厅条件分开，避免将其升为 `HARD`。`without Japanese phone` 按订位渠道偏好处理。支持 USD、EUR、GBP 预算，按透明的参考汇率换算为日元上限，并说明所用汇率与换算结果。
- **A2 · 多地点简化处理**。跨城市请求沿用现有澄清流程，询问先查哪座城市。一个任务按确认的城市执行。同城多个商圈取检索并集，多菜系 `OR` 均衡召回各菜系。
- **A3 · 现成店规抽取**。从已打开的 Tabelog / TableCheck 门店页摘取儿童政策、桌席与包间、吸烟政策、营业时间和 L.O.（最后点单时间），额外浏览器会话为 0。沿用 3e-4 方案 B 准入。明确冲突时拦截，明文支持时标 `Confirmed`，未写明时标 `Not verified` 并提示订前确认。

补齐开放式无关键词召回与搜名收敛。没有正向菜系词时，`nearby:restaurant` 容易召回不接受在线预约的快餐和排队连锁。Tabelog 首页搜名缺少区域条件时会消耗多轮预算。随本切片的召回优化验证并收敛。

外测待验证事项

- 对明显非供人食用的核心诉求，例如 `dog food`，澄清用户意图或说明无法满足。避免静默转成泛餐厅推荐。
- 改进 `nearby:restaurant` 的开放式推荐候选过滤。以 McDonald's、Saizeriya 等泛连锁的外测结果检验策略。

验收使用 40 条真实 Reddit 用例，其中 25 条为开发回归集，15 条封存于 `.eval-private/` 用于闭卷验收。结合种子朋友内测的真实数据确定最终优先级。

<a id="phase-3e-6"></a>

### Phase 3e-6 · 连续日期

交付连续多日查询 `3e-dev-08`。长区间先澄清并等待确认 `3e-dev-08-guard`。开工前确定区间上限与前端日期展示。

<a id="phase-3e-7"></a>

### Phase 3e-7 · 遗留提速与模型底座

处理多 HARD 先查位后查事实的漏斗倒挂 `3e-dev-01`，在发现和查位时附带有证据的人均价，评估 Postgres 静态实体缓存和第 4 处 KV Cache。解耦 `ModelGateway` 的 `TOOL_CALLS` 结束语义与按 `purpose` 的模型路由。

<a id="phase-3e-8"></a>

### Phase 3e-8 · 浏览器执行与校验

分批 A、B 去除浏览器执行和校验硬编码。两批均须通过 Fixture 与 G2 DOM 变异。

- TableCheck 日文页显示「選択した時間帯に空きがありません」时，无关区域的 `.SkeletonCell` 阻塞了无位早停。补验已绑定请求的明确无位证据。
- Cloudflare 远端 CDP 的 `PlaywrightObservedGetForms.withNode` 曾观察到 `DOM.describeNode` 约 3–10 秒抖动，可能耗尽共享填词预算。上轮远端 FILL 仅成功 1/3，直达门店页点选不经过该填词路径。[远端探针](history/TEST-LOG.md#phase-3e-4-1-browser-closeout-20261210)

<a id="phase-3e-9"></a>

### Phase 3e-9 · 发布哨兵与正式基线

建立每日线上哨兵，完成全站 10 屏视觉体检和 CSS 原语收敛。执行归档容器只读探针 `source-connectivity-probe.js 3`。补验 TableCheck 非两人及跨月、G1 六题和 `3e-dev-03` 赤羽串炸，刷新正式成本、延迟和质量基线。

后续预约提交、跟进和 Pilot 仍遵守现行权限、证据、隐私与 Outcome 合同。第二个真实 Domain 有明确需求后再提取共享业务抽象。
