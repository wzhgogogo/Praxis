# ADR-0056 内测身份和读取配额

- Status: Accepted for 3d and 3B by user direction
- Document revision: 1.2
- Last updated: 2026-12-01
- Evidence status: 已合入本地 `main`。线上 Google OAuth 与邮箱验证码 + Turnstile 已手工确认。独立容器内三次串行入口探针与规模化 Live Read-only 转入 Phase 3e。[收尾验收](../STATUS.md#验收证据)

正式身份以邮箱证明为前提。规范化邮箱对应唯一 Workspace 用户，Google 同时绑定稳定 subject。Google 对当前邮箱具备权威性时可走 OAuth，其他邮箱用 Resend 验证。电子邮件验证码和登录会话保存验证摘要，OAuth 状态一次消费。身份和配额不授予餐厅侧写权限。

`PRAXIS_SIGNUP_MODE=OPEN` 默认允许首次证明邮箱控制权的用户激活账号。`INVITE_ONLY` 仅允许白名单或有效一次性邀请码激活。两种模式均拒绝禁用账号。首次激活关联第一次登录页访问的有限归因字段。保留原有离线 Fixture 登录。

每个账号最多 10 次查询/东京自然日、同时最多 5 项读取。默认全平台最多 100 次读取/东京自然日、80 封验证码邮件/UTC 自然日。UTC 单窗口与 Resend 对齐。读取准入锁定 uid 行并在同一事务检查去重、个人余额与并发，原子预留全局余额后再增加个人计数和在途记录。拒绝路径不写任何计数。后台工作继承同一预留。结束时先提交释放，再尽力记录完成事件。单协调容器启动时结束旧读取并释放在途额度。读取配额与 Task State 分别拥有各自权威。

0013 对公开 schema 的应用表启用 RLS。应用和运维使用授权的数据库角色。运行统计使用真实会话 uid 与 Case 根任务，逐次模型记录只保存用途、版本、用量和结果元数据。过期凭据由启动或运维清理，轨迹可按运维策略导出匿名摘要并删除已导出的明细。部署参数、授权出站与删除操作见[运行说明](../architecture/PILOT-ACCOUNTS.md)。
