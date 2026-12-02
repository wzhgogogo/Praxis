# Eval Modules

`src/eval/` 汇集评测 Case、Scorer、Runner 和独立诊断。Web 可选诊断由 [`local-web-server.ts`](../server/local-web-server.ts#L47) 调用 [`web-read-artifact.ts`](restaurant/agent-loop/web-read-artifact.ts)，先保留原始结果再写独立补评 sidecar。完整评测协议以[Eval Skill](../../docs/skills/eval/SKILL.md)为准，当前能力与证据以[STATUS](../../docs/STATUS.md)为准，Phase 2–3c 已暴露开发集/回归集/哨兵清单见[Restaurant Eval Corpus Catalog](../../docs/harness/RESTAURANT-EVAL-CORPUS-CATALOG.md)。

```text
src/eval/
├── restaurant/
│   ├── semantic/       Proposal → Compiler → Runtime/Reducer语义评测
│   │   ├── cases/      当前可提交模板
│   │   ├── drafts/     未接入的Regression草稿与来源记录
│   │   └── runners/    Fixture、真实模型、Holdout与分析入口
│   ├── agent-loop/     只读Hybrid/Web artifact诊断与Runner
│   │   ├── cases/      当前H001–H005开发诊断输入与验收契约
│   │   ├── g6/         实际组装、录制与独立评价
│   │   └── runners/    Hybrid Live、离线录制与已有 artifact 补评
│   ├── dom-change/     G2 已保存页面变异
│   ├── fact-qa/        G1 离线绑定页面与独立评分
│   └── diagnosis/      已有产物的诊断报告
└── shared/             真实模型付费门禁、成本与调用汇总
```

## 生命周期

| 路径 / 对象 | 生命周期 | 是否进入默认门禁 | 保留目的 |
|---|---|---|---|
| `restaurant/semantic/`中的实现、测试与Runner | `current executable` | 默认只纳入测试。Fixture、真实模型和私有 Holdout 分别用显式入口 | 当前语义Regression、Holdout和Scorer |
| `restaurant/semantic/cases/holdout-template.json` | `current baseline input template` | 只进入Preflight | 新私有Holdout的空模板 |
| `restaurant/semantic/drafts/` | `draft / not integrated` | 否 | 保留Regression候选与来源思考，供Review后再决定是否晋升 |
| `restaurant/agent-loop/cases/` | `current executable development diagnostic` | 离线验证契约；Live单独授权 | 当前H001–H005输入；已暴露，不是Clean Baseline |
| `.eval-private/` | `private / git-ignored` | 仅显式Preflight或受控Runner | 保存不得提交或暴露的Holdout原文 |
| `docs/superseded/`中的Eval材料 | `superseded retrospective` | 否 | 解释历史Plan、Golden和标注口径 |

历史Eval证据不因退出当前门禁而删除；已被替代的可执行Runner、兼容代码和重复测试不为回顾目的保留，由Git历史恢复。材料从`draft`晋升为当前Eval时，必须补齐稳定ID、机器格式、Runner/Scorer、验收条件和对应文档，不能只改生命周期标签。

源码目录不携带架构、Prompt或Schema版本。当前机器身份分别由代码或Manifest记录：

- Proposal schema `4`、Prompt `v29`，历史 artifact 保留当时的版本格式。
- 已暴露语义回归使用 [Gold5](restaurant/semantic/cases/restaurant-semantic-regression.gold5.json)，scorer 为 `4`。
- 语义 Holdout dataset 为 `2`。

## 当前命令

```bash
npm run eval:restaurant:semantic:fixture
npm run eval:restaurant:semantic:holdout:preflight
npm run eval:restaurant:semantic:holdout:preflight:complete
```

真实模型命令需要各自的显式付费或数据暴露门禁：

```bash
npm run eval:restaurant:semantic:deepseek
npm run eval:restaurant:semantic:holdout:baseline
```

`semantic/cases/holdout-template.json`是不含样本的可提交模板；实际私有数据仍位于Git忽略的`.eval-private/restaurant-semantic-holdout-v2.json`。完整标注和一次性运行规则见[Restaurant Semantic Holdout](../../docs/harness/RESTAURANT-SEMANTIC-HOLDOUT.md)。

`agent-loop`的Hybrid Runner读取[当前验收契约](restaurant/agent-loop/cases/README.md)对应的[`e2e-cases.gold7.yaml`](restaurant/agent-loop/cases/e2e-cases.gold7.yaml)（`restaurant-read-development@7`），记录版本和文件哈希。保留 `e2e-cases.yaml`（`@6`）校验旧冻结变体的父面和 SHA。确定性诊断将Gold→最终权威intent的语义保真与最终intent→实际观察的证据适用性分开：文字不同且无确定性等价依据时保持`NOT_EVALUATED`，相同文本的极性或HARD强度冲突保持失败。人工验收说明不注入模型，完整Rubric/语义Judge仍未集成。旧Gold与Rubric已原样归档。执行状态、评分状态和污染/基线资格分别记录；semantic/drafts/仍为设计证据。

历史Decision Harness、旧Intent Parser和分类Criteria Contract只从Git、ADR与历史日志追溯，不恢复旧源码目录、兼容命令或并行Evaluator。
