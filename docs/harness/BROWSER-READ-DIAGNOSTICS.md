# Browser Read Diagnostics

- Status: Accepted
- Document revision: 0.21
- Last updated: 2026-11-07
- Source of truth for: 单页浏览器只读诊断操作与证据范围
- Related ADRs: [ADR-0015](../decisions/0015-supported-source-search-evidence.md)、[ADR-0016](../decisions/0016-local-eval-browser-profile-lifecycle.md)

当前Recorder为`browser-read-recording@6`：NETWORK保留值为空的资源类型、预检事实及独立外层POST的body哈希/字段类型/请求绑定；NETWORK_RESOURCE_TYPES分别保存CDP Network、Fetch原始类型和采用路径。Playwright原始类型随普通route记录，未按URL/顺序将两个事件流伪配对。fetch/xhr属于同一页面脚本读取类，非脚本类型仍独立。CORS只证明握手投影；缺未来POST body或完整录制时仍未知／NOT_REPLAYABLE。历史录制原字节保留，不写回升级。[ADR补充](../decisions/0036-script-request-types-and-preflight-draft.md)。

## 当前切片

2026-10-07 Playbook Phase1使用[ADR-0036](../decisions/0036-generic-public-read-network-policy.md)
的隔离只读 context：路由、WebSocket 阻断与 source-owned 公共读取规则在第一
个 page 前安装，Service Worker 被禁用。**网络边界阻断诊断**只保存稳定码、
origin/path、method、resource type 与公共字段名，不保存 query 值、body、Cookie、
token 或原始异常；既有脱敏 DOM/控件证据仍可保留允许的日期、人数和时段绑定。
TableCheck/Tabelog和Google-listed官网路径共用Guard。Generic档允许非敏感同源
公开GET/HEAD，Reviewed档补精确公开查询grammar；已安装边界才开放共享控件操作，
敏感操作、凭据／PII、普通POST及未准入跳转仍阻断。
**历史边界缺口（P1-F冻结版本；2026-10-12真实Chromium复现）：** 公开跳转只重验第一跳。Guard用
`route.fetch({maxRedirects: 0})`取回3xx后原样交给浏览器，之后的重定向由浏览器自行
跟随，Playwright不为这些请求调用route handler，因此从第二跳起既不经Guard校验，也不
进入录制。两跳即可到达未准入来源或敏感路径。依据见
`.eval-artifacts/p1-f-20261011/review-p1f-eval-test-p0-20261012.md`；按用户决定，
P1-F沿用冻结版本，结束后首先修复，且必须在任何预约相关工作之前完成。Guard单测中
模拟"跳转后重新进入handler"的假对象不反映真实行为，修复时一并替换为真实浏览器测试。
**P2-0起点（2026-10-15）：** 976baaa安装CDP Fetch，在识别到的重定向请求发出前重新准入并逐跳录制，原放行规则不变；上述首跳限制仅描述历史冻结版本。P2-0真实Chromium本地Fixture14/14通过，当时完整套件仍有两项dynamic Fixture失败。P2-0已独立复核通过，h001追加见证后的改判以[独立复核](../../.eval-artifacts/p2-0-hardening-20261015/independent-review.md)为准。

**T1当前实现（全离线）：** CDP所有Request阶段暂停均检查既有origin／方法／资源类型策略，不再把缺redirectedRequestId／目标标记当成跳过检查的理由。Fetch把worker入口报Other时，按相同networkId读取Network.requestWillBeSent权威类型（与Playwright route一致）；缺证据仍拒绝，不新增Other或来源放行规则。正常worker必须实际读取脚本，其跨源fetch仍阻断。八种Location规范化写法未复现原生跳转漏识别，保留为未复现，不冒充漏洞复现；另隔离普通route、用真实CDP和本地接收端证实未知初始请求的origin／POST／资源类型三反例先红后绿。两条dynamic Fixture在T1-2修复并全绿；全部命令、范围和最后门禁见[T1报告](../../.eval-artifacts/t1-assembly-20261015/report.md)。本地Fixture不证明当前外站兼容性、真实模型或Web Live。
未知GET副作用是已接受的限制。

### 分阶段来源探针

`probe:restaurant:source-stage -- --manifest <冻结JSON> --no-proxy`只落计划；
`source-stage-probe@5`的`--execute`复用生产Discovery、Availability及官网Facts入口；
Identity通过同一Availability provider读取来源身份，身份结论与后续库存结论分别验收。
Manifest冻结Pack、意图／已解析位置、LOCAL_CHROMIUM或KITESURF、数据集SHA及预算：
预算以对应冻结Manifest为准；10月8日续轮样本≤60s／4模型调用、矩阵≤30min／50调用，
同问题最多3轮，阶段150调用含前轮6次；整单500s／50调用未增加。该续轮不能报告为
与前轮2调用样本相同预算的改善。失败、超预算与未运行样本保留分母，评价／验收独立落盘。
`--resolve-named-location`仅允许冻结样本的公开位置label，经Google预检后单次读取。
单页探针的`--no-proxy`也传入同一有效环境；两个入口均不改.env或系统网络配置。

前轮三次Tabelog矩阵未达标；全国列表误报被root独立审查拒绝。续轮当前分区／查询、
原半径内候选、预算及Guard误拦由原页面与请求逐项审查，不以列表或命令退出判通过。
直接provider阶段不具备完整Hybrid状态，六维Evaluator不适用；独立阶段验收仍必需。
旧Teppen HAR未恢复日历的NO_COVERAGE保留，不能由新的成功回放覆盖。

### 可选Record与本地Replay

既有Hybrid Runner加`--record-browser`，将每次观察的脱敏HTML、内容遮盖的布局PNG、
完整targets、网络请求形状与动作wire投影写入`.eval-artifacts/recordings/<run>/`。
wire保留合同字段和被拒字段路径，reason遮盖；不是完整原始模型JSON。网络阻断
诊断始终只保存形状，Record的可回放响应另按允许格式脱敏；Cookie／token不保存。

本地Runtime通过`openSession({ replayHarPath, networkPolicy })`读取录制HAR，仍安装
同一Guard，未录入请求直接abort，不能回退真实网络。Cloudflare明确不支持HAR Replay。
允许的是有大小上限的安全GET/HEAD HTML、JSON、文本及部分JS／CSS与查询字段；未知
query、POST body、媒体或不安全内容标记NOT_REPLAYABLE，不能作为通过证据。最终DOM
静态重放不等于原动态失败回放；只有所需响应、脚本和状态保留时才签收对应行为。
自动生成的`reviewedReads`仅为待人工审核草案，不自动安装。

Stage Replay冻结原始HAR与trace SHA、Pack、原请求和位置context，经同一生产入口执行。
模型动作只消费原脱敏wire，并在当前观察中按语义指纹重新绑定唯一目标；缺失请求、
目标或动作为NO_COVERAGE，不调用新模型、不补网络。真实模型调用记0，原动作消费另记；
`REPLAYABLE`仅表示录制格式资格，须比较原控件状态与结果才能签收。公开重定向保留
原状态及准入Location；JSON-LD保留数值坐标，敏感字段脱敏；审核过的公共CDN脚本
按字节保留。缺失动态响应／依赖、不安全或超限文档仍不具备回放资格。

Phase1真实本地Chromium受控capture→Replay验证HTTP503、隐藏CSS及外部脚本状态，
零额外receiver到达；该证据与真实来源失败语料分开。9,537ms的单来源真实探针确认
Generic初始日历查询可读，未操作日期人数、不产出库存或Offer。真实失败矩阵待Phase3。

TableCheck 的单页诊断把 `Venue Availability` 视为唯一当前库存区域：区域内
`skeleton`、`CalendarSkeleton` 或 `aria-busy=true` 存在时，即使同页还有精确
预约链接也只报告未完成观察；区域外的预约入口同样不能补成库存。fixture 正常
对照要求区域内已就绪、同门店/日期/人数/时段绑定的结果。该规则防止错误成功，
不把 `UNKNOWN` 当作当前无位或 Live 验收通过。

2026-09-30 Stage 1/2 浏览器收口：等待投影把可见控件的
`value`、`aria-selected`、`disabled` 与 checkbox `checked` 作为重新读取的
触发条件；`type=hidden` 或 `visibility:hidden` 字段变化不触发。触发只说明
页面值得重新观察，不能自行接受选中结果或库存。真实本地 Chromium fixture
通过同一 Executor 与 TableCheck Adapter 在两种顺序完成滚动人数控件：
`PARTY→NEXT→SCROLL→TEN→DATE` 和
`NEXT→DATE→PARTY→SCROLL→TEN`。fixture 直接核对页面拥有的日期、人数与
请求链接；不将 `10+` 作为精确十人，也不代表当前来源页面或库存已经验证。
详情与全套离线门禁见[Stage 1/2 计划及验证记录](../history/BROWSER-CONVERGENCE-H001-PLAN-2026-09-30.md)。

2026-09-30 Tabelog目标日期限制回归复用保存的Teppen日历与真实本地Chromium Adapter：加载→受限后，同一可见月份的30日`closed`返回`UNKNOWN / TABELOG_REQUEST_DATE_CLOSED_ON_CALENDAR`、零Offer且不启动模型动作；同页29日电话状态、28日`full`各保留独立只读分类，隐藏的10月可选日期不得冒充当前查询面。修前同一目标断言为笼统`TABELOG_VISIBLE_QUERY_CONTROLS_RESTRICTED`，修后通过；该回归不是当日完整原DOM Replay，也不证明19:00精确无位。[当前只读采证及界限](../history/H001-TEPPEN-TARGET-DATE-2026-09-30.md)。

2026-09-16 P1 将共享观察/动作 strict wire 升为`browser_read_action@2`：control snapshot 增加 checkbox、range、可滚动 region、selected options 与 active modal 对背景目标的遮挡状态。Executor 仍只使用同一 Playwright session 和不透明`dom:`引用；新增动作只能明确设置勾选状态、让滑条移动一个键盘步进或滚动已观察容器。动作后会重新观察控件状态，避免把 URL/文本未变化误作失败，也不会把滚动位置当成查询或地图语义成功。已观察的公开新标签链接会在同一context成为新active page，旧页引用被废弃并必须重新观察。真实 Chromium 本地 Fixture 当前为13/13，覆盖 modal 阻挡、selected≠options、checkbox、range、region scroll、来源许可的 Update/reopen/reset、公开新标签页和既有 Local/Cloudflare-session 引用解析；不访问真实站点，不证明当前平台兼容性或库存。

2026-09-15新增控件回归：真实H003暴露本地session将`SELECT_AUTHORITATIVE`的`dom:`引用误当CSS选择器，3个已达HIGH身份的TableCheck候选未能设置人数；相同接线缺陷也存在于Cloudflare session的fill/select。当前两者与click一致，先从本次观察的Playwright控件注册表解析引用。Executor继续绑定权威日期/人数，并在动作后重新观察，没有扩大可执行动作或外部写权限。

既有`browser-read-fixture.test.ts`增加一份参数化场景，分别运行真实Local和Cloudflare session；后者仅将CDP连接替换成本地Chromium，所有网络拦截为合成HTML。实际BrowserTaskExecutor先选择人数、再填写日期，独立可见结果必须同时显示正确日期/人数。修复前两条新增场景失败、原5条通过；修复后7/7。此项不是Cloudflare服务Live、真实来源Replay或实际预约空位通过。当前Live证据与剩余缺口见[STATUS](../STATUS.md)和[TEST-LOG](../history/TEST-LOG.md)。

入口`probe:restaurant:browser:read`复用Runtime Factory，只接受TableCheck或Tabelog的HTTPS单URL。一次运行一个Session、一次导航、最多60秒；允许snapshot与有界ready-selector等待，不点击、不填写、不提交、不刷新挑战页。无需Semantic、Agent或Google调用。页面可读仅表示`CONTENT_OBSERVED`，不生成Task、Offer或预约成功结论。

```bash
KEENWAY_ALLOW_LIVE_RESTAURANT_READ=1 KEENWAY_ALLOW_BROWSER_RUN=1 \
KEENWAY_BROWSER_ENGINE=LOCAL_CHROMIUM KEENWAY_LOCAL_CHROMIUM_INTERACTIVE=1 \
npm run probe:restaurant:browser:read -- --url 'https://www.tablecheck.com/实际公开入口' --network-path DIRECT --timeout-ms 20000
```

本地Chromium的测试分流由显式环境配置控制，通过Playwright原有proxy/bypass同时应用于浏览器原生请求和Guard的Node `route.fetch`。默认不配置时保持原网络路径；不改变系统代理、VPN/TUN、证书、Guard准入、传输方式或时限，不重试/回退。

```dotenv
KEENWAY_BROWSER_ENGINE=LOCAL_CHROMIUM
KEENWAY_LOCAL_CHROMIUM_PROXY_SERVER=http://127.0.0.1:10808
KEENWAY_LOCAL_CHROMIUM_DIRECT_HOSTS=localhost,127.0.0.1
KEENWAY_GOOGLE_API_PROXY_SERVER=http://127.0.0.1:10808
KEENWAY_DEEPSEEK_API_PROXY_SERVER= # DeepSeek直连
```

当前本机测试配置只在应用层绕过本地回环；公网站点、CDN和API全部先进入现有xray10808，由其现有规则决定direct/proxy，不修改系统或xray规则。若以后明确选择应用层直连，可将对应域名加入名单；名单只接受逗号分隔主机名，同时匹配本域及其子域，不接受URL、路径、端口或通配符。不要把需要xray分流的CDN加入应用直连名单，否则会在进入xray前被绕过。Google API仍使用服务端显式代理；DeepSeek代理留空、保持直连，两者不受浏览器名单影响。所有请求仍须通过各自原有权限/授权检查。

普通Web/诊断运行器从同一有效环境读配置；D8 closeout自定义浏览器工厂也复用该网络配置并记录代理是否配置及直连名单。直接构造Local运行时时使用`proxyServer`和`directHosts`。网络预检按目标域名采用同一分流，直连的餐厅目标不因无关浏览器代理不可用而失败；Google仍检查其代理；DeepSeek按直连检查。支持`--no-proxy`的标准诊断入口会在副本环境同时清除三种代理及直连名单，不改.env；自定义冻结D8编排消费其显式提供的Node环境，不额外声明CLI开关。

“直连”只表示按应用代理 bypass 选择 DIRECT，不能证明系统 DNS、路由或 VPN/TUN 不参与。已审核静态资源的原生 Chromium 请求与 document/Fetch/XHR 的 Node route.fetch 请求是不同网络客户端；HTML 200 不能证明脚本已解析、连接并下载。直连失败不会自动回退到代理。连接诊断需区分配置意图、当前本地路由行为和历史逐连接证据；单次成功不关闭间歇网络故障，当前 DNS 查询也不能重建旧浏览器的 DNS/连接状态。[2026-11-08诊断范围与证据](../../.eval-artifacts/phase3b/network-path-diagnosis-20261108/report.md)。


配置存在于当前工作区私有.env；Node入口需按现有命令加载，例如`node --env-file-if-exists=.env ...`（npm现有开发/真实诊断命令已带此参数）。离线测试不加载.env、不调用真实服务。重跑前仍须按既有流程冻结环境/编排并核对额度；配置成功与本地分流通过不等于来源页面已完整加载。

示例URL必须替换为实际公开入口。`--network-path DIRECT|PROXY|UNKNOWN`是操作者报告，工具不检测系统TUN。可按页面证据添加`--ready-selector`；不得猜测选择器后把超时认作网站不可用。可选`--outlet-name`、`--address`、`--phone`提供对照身份；`--date YYYY-MM-DD`与`--party-size`必须一起提供。工具观察已有页面参数，不操作日期人数控件。手工输入不充当Google Discovery证据。`--capture-controls`可保留脱敏控件投影；不透明`dom:`引用只属于本次观察，不是后续动作授权。

## 实验顺序与停止点

1. 使用用户已能访问的准确URL。保持浏览器模式不变，分别记录网络条件；关闭VPS加无痕同时变化只能证明该组合可访问，不能归因单一变量。
2. 先观察入口/挑战/来源不可用，再核对门店身份、日期人数与slot。出现403或challenge保留失败记录，停止当前运行；不要通过无限重试扩大实验。
3. 必须依据真实页面观察才修改Adapter。诊断入口通过后再按原始H001要求验证完整链路，不注入手工成功结果或降低HIGH/HARD门槛。

本地interactive单开关使用临时profile。双开关启用持久eval profile及其保留政策见ADR-0016；单页探针本身没有终端人工恢复流程，现有Hybrid Tabelog路径才提供该流程。恢复后仍重验页面与业务证据。不要使用日常Chrome个人profile。

## 证据与验证映射

每次启动写独立`.started.json`，正常结束写独立`.result.json`，位于`.eval-artifacts/restaurant-browser-probe`；Hybrid使用自己的目录。异常保留稳定错误码；强杀可留下未完成start记录。URL日志移除凭证、query与hash，不保存原始HTML或Cookie。不要在公开URL路径中放入敏感信息。

`slotsDetected`只表示解析发现；`controlOperation=NOT_ATTEMPTED`、`availabilityConclusion=NOT_ESTABLISHED`明确未验证的范围。只读代码约束不冒充实际副作用计数，计数为`NOT_MEASURED`。Hybrid记录阶段与已执行事件；Semantic失败不能解释为下游Provider失败。

| 测试入口 | 模式 | 证明范围 |
|---|---|---|
| `src/eval/restaurant/agent-loop/browser-read-probe.test.ts` | Mock | URL限制、challenge优先、总deadline与晚到session清理 |
| `src/eval/shared/diagnostic-run.test.ts` | 本地文件测试 | 开始/结果记录独立、不覆盖、脱敏 |
| `src/harness/browser/browser-read-fixture.test.ts` | 真实Chromium + 本地Fixture | 异步更新后读取新slot；同页模拟接管后身份重验；缺少ready标记超时；不调用站点Adapter方法的受控观察→动作→重观察路径 |
| 原始H001 Hybrid | Live Read-only + 真实模型 | 尚待完整链路重验，不由本地Fixture替代 |

没有新增真实响应Replay；本地Fixture不证明Tabelog或TableCheck当前控件兼容性。人工Golden Set与既有artifact不在本次变更范围。

## Tabelog英文搜索路径回归

2026-09-06诊断明确旧`/rstLst/?sk=...`与英文`/en/rstLst/?sw=...`在本机当前网络的challenge差异。新的Adapter Contract在既有`src/integrations/tabelog/tabelog-browser-availability.test.ts`中验证实际导航英文URL与编码后的餐厅名、过滤评论/图片链接、同页challenge接管不重新导航、诊断URL保留`sw`并移除challenge token。未新增独立测试文件或自动化数量。

Live Read-only对照包括：用户提供的英文地区查询200；同query只加`/en/`200；英文关键词Ginza有餐厅、无匹配测试词零餐厅；修复后默认headless 200且5个解析结果均为餐厅详情链接。原始页面HTML未落盘，故不是Replay。没有改动控件操作，本轮未重跑真实浏览器本地控件Fixture；搜索页结果不替代门店identity、日期人数、slot或H001验证。临时诊断脚本当前通过`node --import tsx .eval-artifacts/tabelog-network-diagnostic/probe.mjs --fixed-smoke`复现最后一次搜索观察（运行真实网络需用户授权）。

## TableCheck公开发现回归

TableCheck Adapter不再从店名派生guide或reservation slug。`src/integrations/tablecheck/tablecheck-browser-availability.test.ts`覆盖名称加坐标的公开搜索URL、只收集渲染结果中的guide链接、同名分店中精确电话匹配的选择、没有HIGH时fail closed、真实reservation链接/嵌入Availability结构的解析，以及`TABLECHECK_DISCOVERY_NO_RESULT`、`TABLECHECK_PAGE_UNAVAILABLE`和`TABLECHECK_PARSE_FAILED`的分离。搜索结果排序不作为身份或空位证据。

2026-09-06本机Local Chromium只读观察确认带Google坐标的`Sushi Inase`搜索返回真实`/en/sushiinase`与同名Shinjuku分店，并出现真实`/reserve/landing`链接；Sushisho Issekisancho也在同一结果集合中。该观察未保存原始HTML，不是Replay，也没有读取slot。随后一次H001仍在动态搜索的既有25秒Browser deadline结束，未到详情或reservation页面；这不是HIGH identity或availability通过证据。

## 2026-09-07 受控浏览器与Live边界

`BrowserTaskExecutor`把TableCheck与Tabelog纳入同一来源链会话：父级Abort会阻止新动作并关闭会话，且Router等待该收束；每个候选限制24次浏览器操作、6次模型动作，整次H001限制12次模型动作和300秒自动阶段。模型只接收代码生成的观察引用；终止动作即使strict wire携带当前引用占位，转换回canonical action时也会丢弃它，伪造引用和权威字段仍拒绝。4/4真实本地Chromium Fixture只证明这些机制，不代表来源兼容。

当日单页TableCheck探针为`CONTENT_OBSERVED`、没有控件操作。最终H001 artifact为`.eval-artifacts/restaurant-hybrid-live-read/2026-09-07T03-07-31-815Z-e7b534bb-1e13-4e2a-aab2-befc6e8c1ea2.result.json`：Google与Tabelog详情已实际可读，Sushisho Isseki Sancho通过规范化`+81`号码取得HIGH；但Tabelog需要外部预约Provider，TableCheck动态搜索页为`TABLECHECK_PAGE_UNAVAILABLE`。没有日期/人数回读、slot或Offer，故不是H001成功。

后续修复把TableCheck的`PAGE_UNAVAILABLE`收紧为title或primary heading的明确错误文档，并记录精确命中信号；普通正文数字、结果文案或任意`not found`不再终止来源。若当前搜索页可读却没有抽取到guide链接，executor在同一session中记录`HANDOFF`（原因、title、脱敏可见文本、已观察目标），记录模型动作，并在每次动作后记录`POST_ACTION_VERIFIED`。本地Fixture证明该路径可点击只读“显示结果”并重观察；它不代表真实网站已发生接管。

2026-09-07随后一次原始H001 artifact为`.eval-artifacts/restaurant-hybrid-live-read/2026-09-07T07-25-17-542Z-8a9de9b6-9b94-4788-a1bf-21dc41d31953.result.json`：三个真实TableCheck搜索页直接出现可解析guide链接，故本次**没有**TableCheck模型接管；Sushisho Issekisancho与Sushi Inase均以exact phone达到HIGH，随后在嵌入Availability页面因`REQUEST_SELECTION_UNCONFIRMED`停止。没有slot、Offer或`PRESENT_RESULTS`，不是H001成功。


## 2026-09-16 Review repair coverage (Synthetic real-browser)

The existing Chromium Harness now verifies check/uncheck/check for a source-permitted query control, live native and ARIA slider values in both directions, fixed/native and nested/hidden dialog target filtering, and refusal of an unclassified consent checkbox through strict-wire Decision → Executor. These are local synthetic pages, not source Replay or Live compatibility. `permitQueryControl` is source-code-owned; absent permission denies SET_CHECKED and ADJUST_RANGE. TableCheck/Tabelog now grant no production checkbox/range permission; only the synthetic fixture supplies a known-control contract. The strict-wire negative fixture uses Japanese consent text. The expanded eight-transition filter fixture uses a 52-operation test budget; the production 24-operation default remains unchanged. See [repair evidence](../history/BROWSER-AGENT-TERRA-REVIEW-2026-09-16.md).

## 2026-09-16 本轮新增行为覆盖

Chromium fixture 增补 Web refresh 当前条款/来源一致性，以及 TableCheck Budget 的真实来源结构契约（slider→Update，consent 拒绝）；Executor 单测覆盖模型 COMPLETE 但 completion=false 返回 MODEL_HANDOFF。Live 与 fixture 独立汇报，参见 [验证记录](../history/BROWSER-AGENT-VALIDATION-2026-09-16.md)。Hybrid runner 可用 `--max-model-calls`、`--max-google-requests`、`--max-browser-operations`、`--timeout-ms` 降低既有上限；必须在运行前固定预算。

### 2026-09-16 control readiness and empty-result regressions

Local Chromium tests enter the actual Tabelog Adapter and exercise delayed calendar rendering, source hints, shared Executor actions and grounding in LOCAL and Cloudflare session implementations. Time choices alone do not produce Offers. The TableCheck Adapter fixture waits for skeleton removal and grounds exact-query empty results without model inference. Unit regressions reject wrong requests, broad time windows, cross-region/duplicate widgets, and wrong-date MODEL_HANDOFF evidence. [Live scope and preserved failures](../history/BROWSER-AGENT-VALIDATION-2026-09-16.md).

### 2026-09-16 inventory, dropdown and memory regressions

Current local Chromium fixtures cover Tabelog passive response binding (merchant/date/party/time), query invalidation and late response isolation, source-normalized date/guest controls, and TableCheck read-only ARIA combobox/options inside a POST form. Disabled selected dates remain evidence but cannot be acted on; actual native submit controls remain denied. Both Session implementations are exercised locally; this is not Cloudflare service Live validation.

Existing Adapter/fact tests cover returning to the resolved branch after search-result inspection, phone-bound translated discovery names, cross-page commercial facts with separate source citations, partial observation retention, and shared model-call accounting. Actual model malformed-action feedback has a failing-before/passing-after regression. Current live comparison inputs and new merchants were registered under `.eval-artifacts/browser-final-2026-09-16/`; earlier failures are preserved, including an invalidated cross-branch Maru result. [Run review and limitations](../history/BROWSER-AGENT-FINAL-REVIEW-2026-09-16.md).

Final follow-up regression covers complete disabled half-hour window evidence, with missing/loading/stale/duplicate counterexamples and a saved real-page Replay. A real Chromium Web fixture also reproduces and fixes late initial case-list responses overriding New case; cancelled old-case runs are not fresh-case acceptance. Final offline result: 368 tests and 23 Chromium fixtures pass, with typecheck/arch/build; raw final logs and current Live outcomes are indexed in the final review above.


2026-10-10 C3稳定判定补充：共享等待在无未完成请求、无可见busy标记时，允许DOM静默300ms，或可见文字及可交互状态相隔至少300ms采样相同，作为两条稳定路径；上限仍4秒/原deadline。轮播只改属性不阻断已有结果，文字分批追加或可见skeleton仍PENDING。Hybrid每次成功/失败/取消结果摘要导出`resourceUsage.pageStillLoadingWithinBound`和`postActionWaitTotalMs`；后者累加ASYNC_WAIT的实际waitMs，包含导航、动作后及显式WAIT，不使用累计executor elapsedMs。两个数只表示等待行为，不是库存或来源完成证据。


### 2026-10-10 同状态动作重放拦截

每个读取以当前 URL、可见文字和可交互状态形成指纹，目标使用稳定控件标识，不使用模型 targetRef 或 session id。已经从该状态执行过的同类型、同目标动作再次提出时不执行，记录 `REPEATED_FROM_SAME_STATE` 到诊断、最近六步 history 与 progress；连续两次这种拒绝结束为 `NO_SAFE_ACTION`。一次其他拒绝会中断连续计数；页面或控件状态变化后的分页仍可执行。状态集合在读取边界清空。该机制不改变来源网络边界、动作资格或结果资格。

### 2026-10-10 C3b 数据与绑定结果稳定

网络 readiness 只计未超过3秒的 document/xhr/fetch；其他类型及长连接仍按类型和最久挂起时间诊断。导航先作700ms readiness采样；已完成的来源结果在至少500ms间隔的两张快照上，由同一个来源完成谓词及 resultKey 核验。来源可给出当前结果的 resultBusy（例如当前查询/库存组件）；未给出的调用方仍由整页可见 busy 阻断。相关结果忙碌、绑定变化、部分结果或 skeleton 不得完成。短导航采样尚未产出完整结果时，决策前仍给原有4秒有界等待；动作及显式等待保留4秒上限和共享deadline。readiness不是身份、HARD或库存证据。

超时诊断保存实际页面URL、全部未完成资源类型计数、最久挂起毫秒、阻断的数据请求数、可见busy标记及文字变化。C3b的12公开URL只读加载探测仅证明本次加载/解析；无点击、填写、模型或下一步操作，原始失败和最终数字见 `.eval-artifacts/p1-c3b-20261010/C3b/probe-summary.json`，不替代整单Live。


### 2026-10-10 公共 CSS 录制范围

Guard 的已准入响应回调携带真实 `resourceType`，不改变准入规则或页面运行。所有实际加载的 `stylesheet`、成功 `text/css` 响应均可保存，不再限定为 Pack 复核静态资源；继续检查公开 URL、敏感 query、有效 UTF-8、字节上限和凭据字面值。CSS 的 UTF-8 BOM 原样保留以通过字节一致性校验。仅录制器为已保存 CSS 保留快照中的来源 URL 和缓存参数，未改变 Runtime/Guard Policy。

C3b 探测收到的 CSS 在新目录离线验证保存：53/53（按页面去重后计文件，跨页面同一 URL 可重复），各域名数量见 `.eval-artifacts/p1-c3b-20261010/Recorder/probe-stylesheets-final-summary.json`。这是既有实际响应的离线保存验证，不是新一轮页面访问；原始录制与响应文件不改。
