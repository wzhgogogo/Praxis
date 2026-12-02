# Interfaces and Schemas

- Status: Accepted
- Document revision: 4.0
- Last updated: 2026-12-02
- Source of truth for: 当前接口与持久契约的入口、版本演进及回放要求
- Related ADRs: [ADR-0027](../decisions/0027-continuous-read-only-selection-sessions.md) · [ADR-0028](../decisions/0028-open-ended-result-targets-for-availability.md)
- Related documents: [Runtime Schema 版本](TASK-RUNTIME.md#schema-版本) · [原文快照](../superseded/architecture/INTERFACES-AND-SCHEMAS-ARCHIVE-20261202.md)

## 现役契约入口

| 关注点 | 权威入口 |
| --- | --- |
| Restaurant 意图、State、Event、候选和 Evidence | [Domain 合同](../../src/domains/restaurant/contracts.ts) · [TaskDefinition](../../src/domains/restaurant/task-definition.ts) |
| 会话、Case、HTTP API 与 SSE | [实际路由和请求校验](../../src/server/local-web-server.ts) · [Gateway](AGENT-GATEWAY-AND-WORKSPACE.md) |
| PostgreSQL 持久结构、迁移和 RLS | [迁移源码](../../src/infrastructure/postgres/migrations.ts) · [Data/Security](DATA-CONTEXT-SECURITY.md) |
| 正式身份、读取配额、部署变量与运行环境 | [Pilot 账号](PILOT-ACCOUNTS.md) · [Cloudflare 部署](CLOUDFLARE-DEPLOYMENT.md) |

当前版本从相应源码常量和已生效迁移读取。Runtime 章节保留早期本地原型的迁移说明，线上 Pilot 的契约演进按下列规则执行。验收证据及未验证范围以 [STATUS](../STATUS.md) 和验证账本为准。

## 版本规则

- 以各契约自己的版本演进。改变字段语义或删除字段必须升对应 Schema 版本，并为存量数据、在途现实任务和外部消费者提供明确迁移与恢复验证。
- 权威 Task Snapshot 和 Event 必须能按原语义 Replay。保留旧 Event 的版本与解释所需信息，经明确的版本迁移或版本匹配回放。禁止以新代码静默重解释、忽略或清除旧 Event。无法处理的版本明确失败。
- 已应用的 PostgreSQL Migration 保持不可变，数据库演进追加新迁移。涉及线上 Pilot 的 DB Migration、RLS、Auth/Session 或公开接口，维持兼容或先获批迁移/重置方案。
- 未发布且没有存量义务的内部接口可同步更新所有调用方与 Fixture，验证后退役旧路径。原始 Proposed API、DTO 与分阶段讨论保留于上方快照。
