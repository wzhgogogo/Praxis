---
name: praxis-arch-guard
description: Praxis编码前架构守卫；只保护长期依赖、状态权威、执行权限和Outcome边界。
---

# Praxis Arch Guard

- Document revision: 2.0
- Last updated: 2026-12-02

任何业务代码改动前必须读取本文件。版本职责、Prompt和具体Eval流程分别以Accepted ADR、Eval Skill和Test Skill为准，不在这里重复。

## 长期权威边界

- Runtime拥有权威Task State；所有变化经过`Event → Reducer → State + Commands`。
- LLM只产生不可信Proposal或解释，不直接写State、Event、Authorization、Outcome，也不直接执行Tool。
- Domain拥有业务语义；Core不得依赖Concrete Domain，Domain之间不得直接依赖。
- Semantic Compiler是Domain-owned纯确定性代码，不依赖模型、Live Data、Policy、Tool或Adapter。
- Restaurant Action Validator只读取Authoritative State与Trusted Evidence，只产生`ALLOWED` / `REJECTED` / `REQUIRES_AUTHORIZATION` verdict，不选择下一步、不写State或调用Tool。Agent Action仍是不可信Proposal。
- Policy拥有副作用许可；Tool Call、模型建议和UI操作都不是Authorization。
- Verifier拥有现实Outcome解释权；提交后结果不明进入`OUTCOME_UNKNOWN`，不得盲目重试。
- Web/client不得持有Provider Secret、权威业务状态或直接依赖Provider实现。
- Conversation、Session、Activity与Artifact是交互或Projection，不得成为第二套Task State。
- **来源证据与因果顺序。** 站点私有 DOM/CSS/testid 仅作导航提示，用户评论和模型自评标签（如 `verified*`）不得充当权威事实。资格、空位、条款和问答须按结论类型及对应 ADR 核对来源、身份、请求范围、允许缓存边界和新鲜度。[ADR-0048](../../decisions/0048-tabelog-calendar-response-evidence.md) 要求 Tabelog 日期级日历状态绑定已审核数据响应，无对应响应为 `UNKNOWN`。[ADR-0046](../../decisions/0046-observed-actions-and-source-quoted-answers.md) 要求 G1 问答绑定同店原文，缓存复用受 `readRunId` 约束。实际核验过的页面未说明为 `NOT_STATED`，页面未完成或身份、引文核验失败为 `UNVERIFIED`。不得将未核实状态伪装为已核实或未说明。状态替代和引用因果以事件及步号为准，不以墙钟时间戳比较。
- **前端投影。** Web 只展示服务端已核验的当前业务投影，如可见候选的 B1 来源链接和距离基准。具名点选不得擅自替店，不将未展示候选、未核验链接或临时 UI 状态提升为业务权威。

## 依赖方向

```text
web → server/application contracts
application → core/domain ports
domains/* → core contracts
infrastructure/integrations → core/domain ports

core ─X→ domains/* / infrastructure/*
domain A ─X→ domain B
web ─X→ provider/adapter implementations
semantic compiler ─X→ model gateway / tool / adapter
action validator ─X→ model gateway / tool / adapter
LLM ─X→ authoritative state / execution
```

## 执行与安全

- 外部写入必须经过最新PolicyDecision与有效Authorization，并具备幂等和Outcome验证。
- 登录、验证码、支付、3DS、CAPTCHA和新增高风险条款进入Human Takeover；恢复后重新核验门店、请求条件和必要Evidence，接管不扩大Authorization。
- 模型可以提出受约束的操作建议，校验后由执行层执行；未按 Accepted ADR 与现有契约启用的模型观察或写能力不得视为已启用。页面等待、重新观察、失败重试与重复提交分别处理；副作用按现实效果判断，不只看HTTP方法或按钮名称。
- **站点通用性与防写死。** 禁止以固定操作序列、私有 CSS/testid 选择器或构造/拼接 URL 代替当前页面观察。站点交互优化优先使用通用页面观察机制与 `web-skills/` 站点 Skill。代码可直接打开来源已提供的确切网址，如 Google `websiteUri`、来源绑定的 native detail URI 或本次读取实际观察到的页面 `href`，也可打开空白会话的初始来源入口。继续遵守安全 Guard、来源协议、已审核数据响应绑定、权威核验、`SOURCE_STRUCTURE_CHANGED` 告警与 B1 双重核验。[ADR-0046](../../decisions/0046-observed-actions-and-source-quoted-answers.md) · [ADR-0051](../../decisions/0051-observed-actions-and-get-form-provenance.md)
- **浏览器生命周期。** 产品本地浏览器按用户、Task/Attempt 隔离，并在终态销毁临时 profile。本地 eval 持久化仅适用 [ADR-0016](../../decisions/0016-local-eval-browser-profile-lifecycle.md) 的窄例外，不自动推广到产品。远端 CDP 会话按用户及每次读取隔离，在终态有界关闭，`Browser.close` 等待须有上界。因超时、导航中断或上下文失效而成为死会话时立即退役，禁止复用给后续候选。普通可恢复控件错误不得误杀健康会话。
- **远端与跨进程执行。** 跨网络或进程边界禁止按 DOM 元素逐个发 RPC，观察和投影须批处理并释放句柄。跨进程错误须保真传递结构化失败阶段与白名单原因码，不得被首行截断掩盖。外部只读操作及导航须受有界截止时间和[收尾预留](../../decisions/0045-bounded-read-conclusion-reserve.md)约束。凭证采集遵循事件因果，不得在导航暂停后反查旧页。
- **线上 Pilot。** 生产 `PILOT` 访问私有资源须验服务端会话和资源归属，包括用户与 Case 归属，浏览器写请求按适用边界校验同源 Origin，应用表启用 RLS。拒绝旧 Fixture 令牌，不暴露公网管理员写路由。每次逻辑读取原子预留额度，后台模型和来源调用共享预留，照片、缓存换批、B1 出发与反馈不占读取额度。失败、取消或单协调实例重启时须释放在途读取槽位。邮件发送单独授权，幂等键绑定挑战，结果不明不自动重发且不退已耗日额。必需安全和外部依赖配置须在接流量前 fail-fast 校验，已要求连库前检查的配置（如 Turnstile 密钥对）须维持该顺序。禁止静默降级或回退 Fixture。[Pilot 账号与配额](../../architecture/PILOT-ACCOUNTS.md)
- **脱敏。** Secret 只存在服务端环境或 Secret Manager。日志、Artifact 与告警 Webhook 不得保存或发送 Secret、其他凭据、OAuth 回调参数、邀请码或无关 PII。
- Mock、Replay、Live Read-only与Controlled Live-write必须分开运行和汇报。
- **线上兼容。** 需要保留的生产数据、进行中现实任务、外部消费者，以及已进入线上 Pilot 的 DB Migration、RLS、Auth/Session 与公开接口不得直接破坏。须保持向后兼容或先获批数据迁移/重置方案，已上线的 Migration 不得原地修改。该保护不作为长期保留旧代码的理由。
- **内部退役。** 未对外发布的内部接口、Schema、代码路径和开发 Harness，以及已替代的旧 Runner/Adapter 与冗余或墓碑测试，默认不保留向后兼容。更新所有调用方和 Fixture、通过验证后直接删除旧路径，不建立兼容层或长期保留旧实现。

## 自动与人工检查

运行：

```bash
npm run arch:check
```

`arch:check` 用正则识别相对路径的静态 `import`、`export … from`，以及使用单引号或双引号字符串字面量的 `import()` 和 `require()`。检查 Core 逆向依赖、跨 Domain 依赖、Web 到 Provider 实现、Restaurant Compiler/Action Validator 到模型或 Adapter。另检查生产代码对评测见证或探针的依赖，以及诊断 Evaluator 对生产判定模块的值导入。

对 `src/eval/**` 下的 TS 和 MJS 文件，禁止值导入已确认的能力核心。TS 纯类型导入及 `src/eval/assembly-bypass-allowlist.json` 按文件与核心模块登记的例外除外，失效登记会使检查失败。该检查不覆盖非字面量动态路径、完整传递依赖或所有组装入口。

人工审阅项包括以下内容。

1. 是否改变Accepted ADR或权威职责；
2. 模型输出是否被误当作语义正确、用户确认或可信Evidence；
3. Decision是否绕过Runtime/Policy成为直接Tool Call；
4. 是否新增副作用、授权、Outcome或数据保留风险；
5. 是否引入没有当前使用者的抽象、fallback、重试或网络往返。
6. 是否破坏线上 Pilot 的 DB Migration 不可变性、服务端归属校验/RLS、读取槽位释放或接流量前配置 fail-fast 校验。
7. 跨网络、远端 CDP 或异步边界是否引入逐元素 RPC、死会话复用、无界等待或错误阶段丢失。

违反边界时停止编码并说明冲突；确需改变架构时先新增ADR。
