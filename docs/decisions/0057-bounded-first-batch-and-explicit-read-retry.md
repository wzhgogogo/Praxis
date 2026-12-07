# ADR-0057 · 默认首批止损与显式失败重试

- Status: Accepted for Phase 3e-1
- Document revision: 1.1
- Last updated: 2026-12-07
- Source of truth for: 默认首批短交付条件与同请求失败恢复
- Related ADRs: [ADR-0044](0044-recommendation-availability-boundary.md)、[ADR-0049](0049-source-bound-b1-booking-handoff.md)、[ADR-0056](0056-pilot-identity-and-read-quota.md)

默认开放式首批目标为三家。已有两家互异、未展示且满足当前资格的候选时，只剩按名称查找来源页的候选则打开已有短批交付窗口。已持有新鲜库存且仍可补事实的候选，以及有直达来源页的候选，保留继续调查的机会。窗口由系统记录，交付由原展示校验确认。合格卡片可经当前 Case 渐进展示。

工作区的失败重试由用户点击 `Try again` 或发送完整重试指令触发。服务端以当前 Case 版本和请求 ID 接纳 `FAILED_READ_RETRY_REQUESTED`。领域状态仅以当前权威 `intentDraft` 重开调查并递增调查修订，同时清除失败与来源派生状态，保留用户收藏。现有配额预留涵盖整个新读取。普通空条件更新保留原状态。用户停止和已定位的全来源失败沿用各自恢复路径。

新事件可与旧日志一起回放，数据库结构无需迁移。HARD 条件、空位、授权和来源交接仍按各自的现有合同处理。


### Phase 3e-1 合入前澄清

按店名解析触发的两卡止损仅适用于查位请求。纯推荐继续按事实调查和原有交付预算执行。全来源失败后，处于 FAILED 的 Case 以权威草稿重开调查，处于 NO_VERIFIED_RESULT 的 Case 仍可针对失败候选重查。
