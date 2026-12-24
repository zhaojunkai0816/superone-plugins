# code-quality —— 代码质量度量硬门

代码质量度量硬门插件：CRAP 风险分、源码变异与 AC 样例变异、结构重复检测，给交付门禁、补测排队与代码审查提供度量信号。

## skill

| Skill | 管什么 |
| --- | --- |
| `quality-metrics`（hidden） | 三库安装布局（真相源）、调用速查、分数解读与行动映射；硬门阈值 CRAP < 10 / 重复 < 0.8 / 变异幸存 0；`.metrics/` 快照与 `nexusops-insight metrics gate` |
| `mutation-testing`（hidden） | 变异两层与框架路由：Java PIT、前端 Stryker、Python mutmut/cosmic-ray、AC 样例走 `nexusops-autotest ac-mutation`；`mutator` 做跨栈统一快照与兜底 |

## command

| Command | 管什么 |
| --- | --- |
| `/code-quality:mutation` | 按改动范围、模块或 AC 样例跑变异，分诊 killed / survived / error |

## 依赖

- 度量命令面由公共 CLI `nexusops-insight` 提供：`metrics doctor / install / gate`、`logs clean`（随团队 CLI 分发）。
- 三库机器级安装到 `~/.nexusops/tools`，mutator 必须与 crapper 同级；项目 `.gitignore` 加 `.metrics/`。

## 安装

```text
/plugin install code-quality@nexusops-plugins
```

## 结构

```text
code-quality/
├── .claude-plugin/plugin.json
├── commands/
│   └── mutation.md
└── skills/
    ├── quality-metrics/
    │   └── SKILL.md
    └── mutation-testing/
        ├── SKILL.md
        ├── references/
        │   ├── java-pit.md
        │   ├── web-stryker.md
        │   ├── python-mutation.md
        │   └── ci-and-governance.md
        └── assets/
            ├── mutation.sh
            ├── mutation_scope.py
            └── mutation_gate.py
```
