---
name: mutation-testing
description: "变异测试两层方法论与框架路由：源码变异（PIT / Stryker / mutmut / cosmic-ray）与 AC 样例变异（nexusops-autotest ac-mutation）。当用户要「变异测试、mutation、PIT、Stryker、mutmut、cosmic-ray、幸存变异体、变异门、变异阈值、改动范围变异、AC 样例变异、ac-mutation」时使用。"
user-invocable: false
---

# mutation-testing —— 变异测试两层与框架路由

变异测试分两层，回答两个问题，不互相替代。

| 层 | 变异对象 | 回答 | 执行 |
| --- | --- | --- | --- |
| 源码变异 | 生产代码 | 单测能不能发现代码被改坏 | PIT / Stryker / mutmut / cosmic-ray |
| AC 样例变异 | AC 样例值 + 结果产物 | 自动化测试能不能发现样例被改坏 | `nexusops-autotest ac-mutation` |

源码变异的框架配置、幸存者分诊与 CI 稳定性见本 skill 的 references；AC 样例变异的 schema、runner 契约与判定归自动化测试工程的测试设计约定，本 skill 只做入口路由，不复制 schema。

## 引擎路由

| 栈 | 主引擎 | 前置 | 参考 |
| --- | --- | --- | --- |
| Java | PIT | `pitest-junit5-plugin` | [java-pit.md](references/java-pit.md) |
| React / TS | StrykerJS | Vitest >= 2 | [web-stryker.md](references/web-stryker.md) |
| Vue 2 | 不做 | Vitest 0.34 不兼容 Stryker 10 | [web-stryker.md](references/web-stryker.md) |
| Python | mutmut / cosmic-ray | Python 3.10+ / 3.9+ | [python-mutation.md](references/python-mutation.md) |
| 跨栈统一 | `mutator` | 已装 | [ci-and-governance.md](references/ci-and-governance.md) |

- 每个目标只设一套门。不要同一模块同时用 PIT 和 `mutator` 判门。
- `mutator` 只做跨栈统一快照、轻量本地跑或框架不可用时的兜底，不替代 PIT/Stryker。
- 前端只跑纯逻辑（api / lib / utils / stores / 表单 schema），不跑展示组件。
- 不对测试代码做源码变异；验证测试有效性走 AC 样例变异。

## 项目落点

源码变异和 AC 样例变异是两层，落点不同：

```text
server/
  pom.xml                      # 源码变异：PIT
web/
  stryker.config.json          # 源码变异：Stryker
autotest/                      # 自动化测试工程
  tests/
    mutation/
      ├── examples/<specId>.json
      └── runner/...
scripts/mutation.sh            # 可选聚合入口
.metrics/                      # gitignore
```

- 源码变异跟栈的构建配置走：`server/pom.xml`（PIT）、`web/stryker.config.json`（Stryker）、Python 的 `pyproject.toml`（mutmut/cosmic-ray）。
- AC 样例变异跟自动化测试走：`autotest/tests/mutation/{examples,runner}`；没有独立自动化工程时放该栈的验收测试根。
- `project.yaml` 的 `nexusops.mutation` 只做开关和索引：`source.backend` / `source.web` / `ac.examples` / `ac.runner`；引擎细节写原生配置，不重复阈值。
- 原始快照与工作目录不入库：`.metrics/`、`.ac-mutation/`、框架缓存文件 gitignore。
- 执行入口可选 `scripts/mutation.sh`，子命令 `source changed` / `source module <name>` / `source web` / `ac <specId>` / `gate`。
- 执行脚本从本 skill 的 `assets/` 拷贝：`mutation.sh` / `mutation_scope.py` / `mutation_gate.py`，不自行重写；运行日志写 `.claude/logs/mutation/<timestamp>.log`，记录命令、模块、结果与报告路径。
- 豁免台账按 `class#method|line|mutator|reason|reviewer|date` 逐行登记；`mutation_gate.py` 读 `source.backend.exemptions`，命中 survivor 计入 exempted，gate 输出理由。

## 工作流

1. 先跑默认测试套件，必须全绿；红了停止，变异结果无意义。
2. 按改动或模块定范围，先扫类或 `--scan` 看位点规模；单文件超过 50 个位点先拆或收窄。
3. 跑主引擎：Java PIT、前端 Stryker、Python mutmut/cosmic-ray。
4. 读报告，按 killed / survived / error 分诊。
5. 门禁：改动范围 survived = 0；夜间核心模块按 `floor` ratchet。

## 门禁

| 引擎 | 判定 |
| --- | --- |
| PIT | `mutationThreshold` 让 `mvn` 非零退出 |
| Stryker | `thresholds.break` 让 `stryker run` 非零退出 |
| mutmut / cosmic-ray | survived 数为门 |
| AC 样例 | `nexusops-autotest ac-mutation` 退出码 0 且无 error |
| `mutator` | `nexusops-insight metrics gate --mutation`（可选统一看板） |

## 稳定性

- 固定引擎版本、依赖锁、worker 数与超时；不使用随负载变化的参数。
- 测试基线无 flaky；时间、随机、网络、数据库状态固定。
- 范围由 git diff 或 `project.yaml` 决定，不跑全仓。
- 报告落 CI artifact，原始快照不进 git。
- 等价变异体进 `docs/debt/` 或 gate 豁免清单，不静默略过。
- 幸存者不是缺陷：先分诊断言弱、缺测试、等价变异体、死代码。

## References

- [java-pit.md](references/java-pit.md)：PIT 配置、JUnit 5 插件、Java 25 class、改动范围。
- [web-stryker.md](references/web-stryker.md)：Stryker 配置、Vitest 版本、pnpm 插件声明、`.vue` 边界。
- [python-mutation.md](references/python-mutation.md)：mutmut / cosmic-ray / 自有 mutator 的 Python 用法。
- [ci-and-governance.md](references/ci-and-governance.md)：脚本入口、CI 作业、阈值、豁免、报告落点。
- [assets/mutation.sh](assets/mutation.sh)、[assets/mutation_scope.py](assets/mutation_scope.py)、[assets/mutation_gate.py](assets/mutation_gate.py)：项目 `scripts/` 的拷贝源。
