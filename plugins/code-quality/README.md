# code-quality

代码质量度量硬门：CRAP 风险分、源码变异与 AC 样例变异、结构重复检测。

## 安装

```bash
claude plugin install code-quality@superone-plugins --scope project
```

## 能力

- skill `quality-metrics`：度量三库布局、阈值（CRAP < 10 / 重复 < 0.8 / 变异幸存 0）与 `nexusops-insight metrics gate`。
- skill `mutation-testing`：Java PIT、前端 Stryker、Python mutmut / cosmic-ray 与 AC 样例变异。
- `/code-quality:mutation`：按改动范围、模块或 AC 样例跑变异并分诊。

依赖 CLI `nexusops-insight`（`metrics doctor / install / gate`），三库安装在 `~/.nexusops/tools`。
