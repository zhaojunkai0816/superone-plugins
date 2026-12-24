# code-review 插件

代码审查方法论 skill + 多角度并行审查入口（command + agent）+ PR/MR 阶段独立审查 agent。审查者与被审者双视角。

| 组件 | 用途 |
| --- | --- |
| `/code-review:review`（command） | 多角度并行审查入口：定精确 diff 范围，按规模/栈别/影响半径分诊角度，每角度派 `angle-reviewer` 并行深审，合并去重后出报告（落 `.claude/reports/code-review/`）。 |
| `angle-reviewer`（agent） | 单角度只读审查员：拿角度与范围任务书，按信号清单深审，返回带证据四要素与状态标签的分级发现，不落盘。 |
| `pr-reviewer`（agent） | PR/MR 阶段独立审查：审已提交的 `base...head`，审查依据从基线分支读，结论绑定 head SHA，重点核提交产物与自证改动。 |
| `code-review`（skill） | 审查流程与纪律正文 + 横切审查信号库（`references/` 9 份，按可疑维度按需读）。 |

## 说明

- 审查形态分工：小改动主会话按 skill 单会话深审，不派 agent。写后即审的大改动或本地合并前把关走 `/code-review:review`。PR/MR 阶段走 `pr-reviewer` 审已提交范围。
- 方法论类 skill：`user-invocable: false`，Claude 审查相关场景自动加载。
- 自包含：通用信号与清单进 skill 自己的 `references/`，不硬编码项目名。项目特有陷阱由 agent 运行时对照项目现状（known-bad-patterns / 项目 rules），审查后写回沉淀。

## 来源

`references/` 衍生自 [awesome-skills/code-review-skill](https://github.com/awesome-skills/code-review-skill)（MIT 出处声明保留，LICENSE 全文未随目录）。收录时上游 1.7 万行 / 20+ 语言，瘦身为语言无关横切清单。

与上游断链，无 upstream.json，不走 `scripts/sync-external-plugins.py` 同步。

## 安装

```text
/plugin install code-review@nexusops-plugins
```
