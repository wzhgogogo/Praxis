# ADR-0058 · 日本餐厅服务范围

- Status: Accepted for Phase 3e-2
- Document revision: 1.0
- Last updated: 2026-12-07

## Context

Keenway 的计划入口和单店问答都接收自由文本。餐厅名称、菜系和位置参照可能包含其他行业或外国地名。以东京为中心的来源限制也会错过大阪、京都和札幌的日本餐厅。

## Decision

- 主对话复用 `restaurant_semantic_interpret`，使用 Prompt v30 和 Proposal Schema 5。结构字段为 `scope`、`scopeReason` 和 `facts`。范围内的 `scopeReason` 为 null。越界时使用 `NON_RESTAURANT`、`OUTSIDE_JAPAN` 或 `UNSUPPORTED_ACTION`，代码要求 `facts` 为空。明确要求其他服务的混合指令整体拒答。菜系、店名和地标不改变日本餐厅请求的范围。
- Compiler 将拒答编译为独立的 `OUT_OF_SCOPE_REQUEST_REJECTED`。持久化 Web 入口在任何餐厅搜索、来源浏览器和 Restaurant Agent Loop 之前结束该轮。已有草稿、候选和结果沿用原调查。新 Case 进入等待用户修改的 `OUT_OF_SCOPE`。事件遵循现有请求 ID、版本校验、配额和并发取消顺序。
- G1 使用 `restaurant_page_question` Prompt 4 和 Schema 4。已获准的问答读取仍可取得同店页面。模型返回越界时只投射固定提示，不接受模型答案、引文或冲突标记，也不追加抓页。敏感类别与来源引文按 ADR-0046 校验。
- 地理门禁优先使用结构化国家证据。国家缺失时接受日本地址和都道府县证据，明显境外坐标始终拒绝。设备位置进入全国搜索前使用既有反向地理编码确认国家。日本统一沿用 `Asia/Tokyo`。
- Tabelog 英文公开目录的已审 GET 规则覆盖 47 个都道府县根目录、地区、公开列表与门店路径。原目录查询参数、严格字段及逐条列出的日历 GET 规则继续适用。预约敏感路径仅容许已审读取。登录、付款、提交、写入与 B1 授权按原边界处理。

## Consequences

存量 State 25、Intent Draft 3 和工作区数据库无需改写或迁移。新事件与空 Case 阶段以附加方式持久化，部署后的读写代码能读取已有 Case。生产 DeepSeek 必须返回 Proposal 5。离线 Fixture 可回放已冻结的 Proposal 4。带新事件的日志应由支持 ADR-0058 的部署读取。

## Alternatives considered

用词表判定会误拒酒店餐厅、交通地标和外国菜系。独立的前置分类请求会增加一条模型调用链路。无限制的来源路径前缀会放宽敏感页面权限。采用现有语义调用、确定性校验和明确的来源路径。

## Related documents

[ADR-0044](0044-recommendation-availability-boundary.md) · [ADR-0046](0046-observed-actions-and-source-quoted-answers.md) · [ADR-0048](0048-tabelog-calendar-response-evidence.md) · [能力矩阵](../integrations/CAPABILITY-MATRIX.md) · [开发集](../harness/RESTAURANT-EVAL-CORPUS-CATALOG.md)
