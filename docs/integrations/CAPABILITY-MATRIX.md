# Integration Capability Matrix

- Status: Accepted
- Document revision: 2.3
- Last updated: 2026-12-19
- Source of truth for: 现役平台能力、用途和边界
- Related ADRs: [ADR-0046](../decisions/0046-observed-actions-and-source-quoted-answers.md) · [ADR-0048](../decisions/0048-tabelog-calendar-response-evidence.md) · [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md) · [ADR-0051](../decisions/0051-observed-actions-and-get-form-provenance.md)
- Related documents: [Restaurant Domain](../domains/RESTAURANT-BOOKING.md) · [部署](../architecture/CLOUDFLARE-DEPLOYMENT.md) · [内测账号](../architecture/PILOT-ACCOUNTS.md)
- Evidence status: 各能力的实跑环境、验收与剩余缺口见 [STATUS](../STATUS.md)。

历史来源探测、八至十一月演变补丁及逐次验证原文见[封存全文](../superseded/integrations/CAPABILITY-MATRIX-ARCHIVE-20261202.md)。现役来源计划以 [Source Pack](../../src/integrations/restaurant-search/source-packs.ts) 为准。

## 按平台与用途查阅

| 平台 | 现役用途 | 权限与证据边界 |
| --- | --- | --- |
| DeepSeek | 服务端语义解释、约束内 Agent 决策、浏览器观察建议、事实与 G1 问答 | 模型输出是建议。确定性校验、权威 State、执行许可与来源证据由各自层负责。 进行中的外部取消记为不可重试的 `CANCELLED`。 |
| Google Places | 地点解析、结构化餐厅发现及同店资料。适用时使用同一读取预算的反向地理查询 | 结果参与发现和身份。库存、时段和取消条款须由对应该结论的来源证据支持。 |
| Google Photos | 已绑定候选的照片，经服务端代理展示，官网公开照片可按来源规则补充 | 候选绑定、内容与来源安全独立校验。保留 Google Maps 及完整作者署名。 |
| Tabelog | 当前页面观察引导的公开发现、同店事实、已审核日历响应查位 | 禁止自动进入预约提交工作流。用户 B1 仅使用绑定同店和时段的审核 `form_course` 响应链接。 |
| TableCheck | 公开目录、guide、同店事实与审核过的公开库存读取 | 自动浏览拒绝 `/reserve` 路径段。用户 B1 可以自行打开经双重核验的同店 `/reserve` 入口。 |
| Cloudflare Browser Run | 部署端远端 Chromium CDP，只读、批量观察和来源会话隔离 | 继续使用相同 Guard。页面变化和传输异常按阶段分类。 |
| 本地 Playwright Chromium | 明确选择的本机只读入口、Fixture 与录制回归 | 和 Cloud 部署证据分开记录。登录、预约、支付和远端接管没有自动权限。 |
| Resend + Turnstile | 正式 Pilot 邮箱挑战、服务端防滥用核验 | Turnstile 在发码前校验。Resend 仅发送获授权的挑战邮件。 |
| Google OAuth | 正式 Pilot 的身份验证 | 身份 Cookie、state、PKCE 与邮箱证明由服务端核验。第三方非托管邮箱按 Pilot 规则另证。 |
| Hot Pepper／其他服务 | 按当前 Source Pack、已批准合同和明确启用的入口判断 | 历史发现原型不构成默认来源、已验库存或写权限。 |

## 通用观察与网络准入

- Tabelog 和 TableCheck 使用现有来源槽位。排队受等待上限、候选和整单截止约束，实际排队只从来源操作时钟扣除。诊断区分排队失败、建连或初始化失败与用户取消。建连取消会关闭对应 worker，已建立的会话沿用整单生命周期。
- Google Places 可在同一次读取中用已观察的发现结果重新核实同店条件与营业时间。显式刷新和其他读取轮次仍按预算请求 Place Details。
- 导航和下一步操作依据当前页面的可见结构、语义、候选动作与来源反馈。优先在 [通用 Browser Skill](../../web-skills/browser-read/SKILL.md)、[Tabelog Skill](../../web-skills/tabelog/SKILL.md) 或 [TableCheck Skill](../../web-skills/tablecheck/SKILL.md) 完善引导。
- 固定操作序列、私有 CSS/testid 或模板拼接 URL 不得替代当前观察。空白会话可使用已配置的来源入口。来源提供的确切网址可直接打开，例如 Places `websiteUri`、绑定的 native detail URI 或本次读取实际观察到的 `href`。仍经过 Guard、同店与请求范围核验。规则见 [ADR-0051](../decisions/0051-observed-actions-and-get-form-provenance.md)。
- 每次动作与重定向仍受来源协议和网络 Guard 约束。公开 GET 表单核验原生表单归属及值来源。仅运行已准入的只读网络语法，审核过的公开库存请求不能扩张到通用 POST 或副作用执行。
- 同店身份、搜索范围、请求参数、绑定时段和证据新鲜度分别验证。已审核响应格式发生变化时发出 `SOURCE_STRUCTURE_CHANGED`，缺少相应可信证据时保持未知。
- 查位优先复用本店在当前时刻已有唯一身份依据的 Tabelog 或 TableCheck 门店页，来源独占规则优先。开放搜索可以直达已核实的 TableCheck 门店页。Google 提供的 Tabelog 门店页一旦通过本页身份核验，即用同一观察和会话开始查位。缺少同店路径时，TableCheck 仍按既有区域条件决定是否做名称搜索。Tabelog 以实际到达的门店和本页读取的身份字段复核，只交接通过复核的同店时段。
- Tabelog 开放查位搜名使用完整原名，必要时使用同一 Google Place ID 提供的不同日文名。指定店查位另外允许经过校验的片段搜索。同店身份和库存仍各自核实。
- 发现阶段只精简模型视图内不可操作的选项，保留控件引用、当前值和原始表单。Tabelog 搜名在当前 GET 回执已绑定、页面稳定且无挑战或冲突时，可对唯一回显原词的明确空态省去确认。有结果时还需原词与生效筛选项完全一致，完整计数、排名和可见店名逐一吻合。建议改写保留确认。完成搜名不证明门店身份或库存。
- Google 列出的多电话官网，仅接纳能以本店电话和完整地址独立核实的最小门店区块。该片段不交给 G1 整页问答。
- 每个查位批次最多两家同时读取。同一次调查内，每一路跨批复用同一来源的健康会话，Tabelog 响应、TableCheck 可见链接和源站店名仍分别绑定到对应店铺。两路共用本次调查的来源冷却和预算。过期卡定向刷新只读取所选店的库存，指定店铺的条款缺失或过期时才补读。[ADR-0059](../decisions/0059-parallel-availability-and-visit-revisions.md)
- G1 只回答已绑定的当前门店。依据来源原文和阅读时间校验引文，保存敏感问答边界与未核实状态。详细合同见 [ADR-0046](../decisions/0046-observed-actions-and-source-quoted-answers.md)。

## 公开读取与用户外跳

### Tabelog

- 观察到 Tabelog 主文档或数据请求返回 429 后，当前调查停止新的 Tabelog 读取并记录诊断。后续调查仍遵守原有来源冷却。
- 原生英文目录发现从完成首页启动后给首轮列表交互最多 45 秒。启动和首轮列表合计限 60 秒，目录累计限 70 秒，预留 10 秒核验详情。超时保留已准入门店。
- 地区联想沿用产品公开只读防护与可见控件。填词后仅当有新准入且仍在途的同源联想请求、剩余预算充足时，等待 650 毫秒再观察一次。命名地区以列表当前地区为先，缺少该字段时核对结果标题或地区标识。输入值、菜单、单店名称无法证明地区。菜系、模型确认、详情坐标与门店身份分别核验。英语 locality 采用有上级行政信息的来源名称及 City 后缀变体。详情复合地址在同店、同上级行政区前提下核对完整行政区尾部名称。
- 英文公开目录覆盖日本 47 个都道府县。现有地区、公开列表及门店 GET 查询规则按路径和字段匹配。预约命名空间只接受逐条审核的只读日历请求。[ADR-0058](../decisions/0058-japan-restaurant-scope-boundary.md)
- 公开目录或来源给出的同店详情支持发现与事实读取。私有 class 只可提示导航。日期级状态和时段库存必须来自与店、日期、人数匹配的已审核响应。[ADR-0048](../decisions/0048-tabelog-calendar-response-evidence.md)
- 自动化浏览禁止进入预约性质的 `/reserve` 与提交、登录、支付及管理工作流。公开只读日历/库存端点由 [Tabelog 网络合同](../../src/integrations/tabelog/tabelog-public-query.ts) 指定。
- B1 使用已审核响应中绑定同店、日期、人数和时段的 `/en/booking/form_course/new` 链接。仅用户去来源操作。来源链接准备与出发复核见 [B1 实际校验](../../src/domains/restaurant/booking-handoff.ts)。

- 三个已审核的日历读取端点同时接受有、无尾斜杠的路径。仍限原域名、GET、fetch/xhr 和规定参数。浏览器预算退出和人工协助分别记录失败码，人工协助仍无已核实空位。
- Tabelog 已结算的空日历响应仅在确切绑定同店、日期和人数后结束查位循环。只有同时看到当前查询的明确无位提示，才报告无位。 已审核的 `initial_vacancy` 与 `find_vacancy` 使用相同的时段和交接链接核对，以最新响应为准。检索卡片的已知都道府县与地址明确冲突时，不打开该详情页。

### TableCheck

- 自动化浏览只访问来源准入的公开搜索、guide 及只读库存请求。禁止自动打开 `/reserve` 及预约提交路径，不能以发现到同店入口为由放开。[TableCheck 网络合同](../../src/integrations/tablecheck/tablecheck-public-query.ts)
- 用户 B1 可打开已观察且身份绑定的同店 `/reserve` 或 `/reserve/landing`。从该入口按受审参数绑定日期、时刻、人数，服务端在交付时和出发时核验。拒绝 `review`、`payment`、`account` 等非准入路径。缺少合格证据则不交付链接。 分开读取和组合读取均绑定当前页面 URL 与所观察的控件，仍在加载且没有控件时清除该页旧观察。
- 合法 B1 链接只有用户主动点击才会出发。Keenway 不替用户提交、确认、付款、取消或管理预约。返回自报按 [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md) 和 [ADR-0054](../decisions/0054-per-departure-booking-feedback-prompt.md)。

## 运行与限流

- Cloud 采用 Worker 和单协调容器。Browser Run 连接远端 CDP，生产配置和公开入口探针见 [Cloudflare 部署](../architecture/CLOUDFLARE-DEPLOYMENT.md)。本地 Chromium、远端会话均须有界关闭、隔离用户和读任务。
- Tabelog 与 TableCheck 各有默认两个同时活跃读取的上限。来源主文档或已准入只读请求的 429 触发各自的进程级冷却，队列中的读取按预算和信号有界退出。来源响应归属的判定独立于准入许可。
- 冷却接受秒值或 HTTP 日期形式的 `Retry-After`。查位最多一次有界重试，冷却超过 5 秒时本次不等待重试，保留完整上游冷却。已有可信子结果与未查来源分别保存。细节见 [来源限流源码](../../src/infrastructure/browser/source-rate-limit.ts)。
- 原生发现按实际提供方归因。Tabelog 采用上述目录预算。TableCheck 原生发现及共享检索词规划沿用 60 秒预算。连续两次身份核验无进展提前收尾，保留限时内已核实的门店，未检查入口维持未知。
- 账号和平台配额与来源冷却各自判定。取消或进程重启释放在途槽位。发码预算、验证码、Google 邮箱证明和态势日志由 [Pilot 账号运维](../architecture/PILOT-ACCOUNTS.md) 管理。

## 照片、身份与观测边界

- Places/Photos 凭据仅服务端持有。Google photo 引用经授权 Case/candidate 端点交付。官网图片须来自允许来源并通过 URL、响应和内容校验。保留署名，不因照片失败改写搜索、G1 或 B1 状态。 [照片展示规范](../product/VISUAL-DIRECTION.md#cards-conditions-and-photos)
- 卡片只请求封面（`cover`），About 或全屏打开时才请求相册（`gallery`）。Google Places 照片严格按需加载，不预热。仅官网图可在当前图加载成功后预热下一张。单次展示的请求上限为 `googleDetails: 1 / googleMedia: 20 / websitePages: 2 / websiteImages: 10`。 [浏览器加载](../../src/web/browser/photos.ts) · [服务端请求预算](../../src/integrations/restaurant-photos/display-photos.ts)
- Turnstile 密钥只在服务端。邮箱发送须通过发送授权并按挑战幂等。Google OAuth 不共用发码的 Turnstile 通行结果。PILOT 不接受旧 Fixture 登录。
- 诊断记录失败阶段、允许字段和原因码。不得记录邮箱、Cookie、授权头、OAuth 参数、验证码、邀请码或无关 PII。读取调试产物与实际生产展示分开。

## 结果证据与接口职责

| 要判断的事实 | 依赖的边界 |
| --- | --- |
| 目录确实匹配本次查询 | 当前列表的可见查询范围、原生表单反馈或来源证据，单卡文案只能支持单卡。 |
| 候选同店 | 绑定来源的门店身份和证据接纳。仅同名或模型标签不足以确认分店。 |
| 空位可用 | 匹配请求的审核库存证据和确定性资格。网页结构漂移或库存缺失保持未知。 |
| G1 事实或条款 | 同店原文、阅读时间与当前证据范围。价格、单位、限定词各与引文逐项对应。 |
| B1 可以出发 | 经准备和出发两次校验的当前链接。预约结果仍由用户自报。 |

平台新增或能力边界改变时同步本表和对应 Harness。记录验证模式与未覆盖范围，区分本地 Fixture、录制、实际来源和现实写入的证据。[验证矩阵](../skills/test/SKILL.md#验证矩阵)

## 尚待单独验证

- Phase 3e 独立运行容器内来源入口探针，核对实际出口、阶段耗时、403/429、重连及退役边界。
- 复核 `OTHER` 来源长尾、两张卡已交付后继续查第三张、跨洋 CDP 观察密度及 `firstCardMs`。
- 分开验收规模化 Live Read-only、瞬时模型网络故障与明确失败的用户恢复，以及另行授权的 Controlled Live-write。已部署和某次手工通过的证据范围见 [STATUS](../STATUS.md#验收证据)。
