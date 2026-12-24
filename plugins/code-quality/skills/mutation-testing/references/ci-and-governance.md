# CI 与治理

## 脚本入口

项目根固定 `scripts/mutation.sh`，子命令：

```bash
bash scripts/mutation.sh source changed
bash scripts/mutation.sh source module <name>
bash scripts/mutation.sh source all
bash scripts/mutation.sh ac <specId>
bash scripts/mutation.sh gate
```

- 先跑基线测试，红了退出 2。
- 检查引擎/CLI 是否存在，缺失报安装指引。
- 读 `project.yaml` 的 `nexusops.mutation` 取引擎、范围、阈值、排除项。
- 解析报告，输出 killed / survived / error。
- 退出码：0 过、1 不过、2 环境/用法错误。

## CI 作业

- PR：changed-only，独立 job，10 到 15 分钟。
- 夜间：核心模块全量 + 全部 AC 样例；用 history/incremental 降成本。
- 报告进 CI artifact；原始快照、history、manifest 不进 git。
- 不塞进默认单测套件，不做 pre-commit。

## 入库与不入库

- 入库：自动化测试工程的 `tests/mutation/`（AC 样例 + runner）、`scripts/mutation.sh`、`project.yaml` 的 `nexusops.mutation`、栈原生变异配置（`pom.xml` / `stryker.config.json` / `pyproject.toml`）、`docs/debt/` 豁免台账。
- 不入库：`.metrics/`、`.ac-mutation/`、`target/pit-reports/`、`reports/mutation/`、`cr.sqlite`、框架缓存文件。

## 阈值与豁免

- 模块级 ratchet：首轮实测后回填 `floor`，只许上调。
- 等价变异体写 `docs/debt/` 或 gate 豁免清单，附位置、原因、评审人。
- 不追求 100%；核心逻辑 >= 80%，适配层 >= 60%，胶水/CRUD 排除。
- 幸存者分诊：断言弱、缺测试、等价变异体、死代码。

## 稳定性

- 固定引擎版本、依赖锁、worker 数、超时。
- 测试基线无 flaky；时间/随机/网络/数据库状态固定。
- PR 用干净工作区，避免历史幸存者干扰。
- 报告结构化（XML/JSON），不只靠控制台输出。
