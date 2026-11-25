# ADR-0056 内测身份和读取配额

- Status: Accepted for 3d slice by user direction 2026-11-18
- Document revision: 1.0
- Last updated: 2026-11-18
- Evidence status: draft / not integrated

正式身份以证明为前提，用规范邮箱定位唯一 Workspace 用户，Google 同时绑定稳定 subject。邀请用于激活，不能证明邮箱控制权。邮箱验证码和登录会话只保存验证摘要，OAuth 验证状态一次消费。身份和配额不授予餐厅侧写权限。

Postgres 原子锁定 uid 行完成去重、东京日额度、在途预留及启动事件。应用在真正触发读取的位置使用预留，后台工作继承预留，单协调容器启动时按现有恢复边界结束旧读取并释放在途额度。读取配额与 Task State 分别拥有各自权威。

正式生产视图和日志限制诊断内容。保留既有离线 Fixture 登录。内测管理员通过仅接入目标 Postgres 的本地 CLI 开通及删除用户。部署参数、授权出站和数据边界见[运行说明](../architecture/PILOT-ACCOUNTS.md)。
