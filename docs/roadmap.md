# Praxis Roadmap

- Status: Accepted
- Document revision: 4.2
- Last updated: 2026-12-01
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

<a id="phase-3e-4"></a>

### Phase 3e-4 · 语义 Prompt 瘦身

同步修复 3e-2 验收识别出的三处既有问题，并保留对应 Gold5 回归。

- `SR05-T01`：禁烟硬条件应将 `smoking` 作为排除对象，避免 `NEGATIVE + "no smoking"` 影响禁烟证据核验。
- `SR01-T02`：人数改为 3 后，清理 `target.query` 残留的 `for two`。
- `SR09-T02`：地点改为办公室附近后，清理 `target.query` 残留的酒店描述。

后续预约提交、跟进和 Pilot 仍遵守现行权限、证据、隐私与 Outcome 合同。第二个真实 Domain 有明确需求后再提取共享业务抽象。
