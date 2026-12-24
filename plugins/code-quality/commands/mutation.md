---
description: 跑变异测试并定位幸存变异体：源码变异按栈走 PIT / Stryker / mutmut / cosmic-ray，AC 样例变异走 nexusops-autotest ac-mutation。当用户要「跑变异测试、看幸存变异体、补断言、过变异门」时使用。
argument-hint: <改动范围、模块或 AC 样例，如：改动文件 / platform-infrastructure / ac iam-002>
allowed-tools: Bash, Read, Grep, Glob, AskUserQuestion, TodoWrite
---

# /code-quality:mutation

按用户给的范围跑变异测试，输出 killed / survived / error，并给出下一步。开工先用 TodoWrite 建阶段：定范围、跑基线、执行变异、分诊结果。

## 1. 读配置

```bash
nexusops-plugins config nexusops.mutation
```

- 分节缺失或 `enabled: false`：如实说明「项目未启用变异测试」，给出在 `project.yaml` 补 `nexusops.mutation` 的示例，不推断、不跑批。
- 读到 `source.backend.engine` / `source.backend.scope` / `source.backend.floor` / `source.web.engine` / `ac.examples` / `ac.runner` 后按配置执行。
- 项目根有 `scripts/mutation.sh` 时优先调脚本，不重复实现范围计算。

## 2. 定目标

把用户的一段描述归到三类之一：

- 源码变异：调 `scripts/mutation.sh source changed|module <name>|all|web`。
- AC 样例变异：调 `nexusops-autotest ac-mutation`，样例与 runner 从自动化测试工程的 `tests/mutation/` 读（如 `autotest/tests/mutation/`）。
- 不确定：先问用户要源码变异还是 AC 样例变异，不默认猜。

AC 样例的 schema、runner 契约与判定由自动化测试工程的测试设计约定负责；本命令只调 CLI，不改 schema、不重写 runner。

## 3. 跑前检查

- 基线：先跑默认测试套件或 `scripts/mutation.sh source changed` 的内置基线；红了停止，变异结果无意义。
- 工具：按栈检查 `mvn`、`npx stryker`、`uv`、`nexusops-autotest`；缺失给安装命令，不静默跳过。
- 范围：源码变异只跑 `src/main/java` 或配置的 scope；不扫测试目录。单文件位点超过 50 个先提示拆函数或收窄。
- 前端：只跑纯逻辑；`.vue` 和展示组件不跑。

## 4. 执行

源码变异按栈调用：

```bash
# Java：PIT
mvn -f <aggregate-pom> -pl <module> org.pitest:pitest-maven:mutationCoverage \
  -DwithHistory=true -Dthreads=4 -DtimeoutFactor=2.0 \
  -DtargetClasses='<package>.*' -DtargetTests='<package>.*Test' \
  -DoutputFormats=HTML,XML -DmutationThreshold=<floor>

# 前端：Stryker
npx stryker run --incremental

# Python：mutmut / cosmic-ray
uv run mutmut run --paths-to-mutate <package>
```

AC 样例变异：

```bash
nexusops-autotest ac-mutation \
  --examples autotest/tests/mutation/examples/<specId>.json \
  --runner "<runner 命令>" \
  --implementation-path "autotest/tests/mutation/**" \
  --mutation-level hard --workers 4 --timeout 600 \
  --work-dir .ac-mutation
```

- 一次只跑一个引擎；同一模块不要同时用 PIT 和 mutator 判门。
- 长输出只带回汇总与报告路径，全文落 `.metrics/` 或 `.ac-mutation/`。

## 5. 分诊与汇报

先给人话结论，再给证据：

- killed：测试能发现该改动，不用动。
- survived：按断言弱、缺测试、等价变异体、死代码四类分诊；前三类给具体文件和行为建议，等价变异体建议登记 `docs/debt/` 或 gate 豁免清单。
- error：runner/环境问题，给修复动作；修不了记 `SKIP(未验: 原因)`，不算通过。
- 报告路径：PIT `target/pit-reports/`、Stryker `reports/mutation/`、AC `.ac-mutation/`；需要留档时写 `.claude/reports/code-quality/mutation/`。

收尾给一条可直接粘贴的下一步命令：补测、缩小范围、或重跑失败用例。
