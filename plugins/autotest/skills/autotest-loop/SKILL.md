---
name: autotest-loop
description: "覆盖率驱动的自动化补测闭环方法论与本地覆盖率 CLI（unit / auto 两类，java / web 双来源）。当用户要「按覆盖率补测、补测闭环、跑覆盖率报告/缺口分析/suggest、看当前覆盖率、拿下一轮待办、diff 验收、autotest-loop、驱动单元/自动化测试补全」或提到 nexusops-autotest-loop-cli、.autotest-loop、summary.json、补测轮次时使用。"
user-invocable: false
---

# autotest-loop

autotest-loop 是过程记录：只回答两个问题，现在覆盖率多少、下一轮干什么。明细是构建产物，不重复存。

## 前置检查

```bash
command -v nexusops-autotest-loop-cli   # 缺失给安装指引，不静默跳过
nexusops-autotest-loop-cli config       # 打印生效配置与缺项
```

- CLI 需 JRE 8+。缺失给团队 CLI 安装命令。
- 项目根 `project.yaml` 配 `nexusops.autotest_loop`。缺项看 `config` 输出的 `kinds`。
- 工作区 `.autotest-loop/summary.json` 由 `init` / `round` 自动创建，不手工建目录。

## 配置

只认项目根 `project.yaml`（机器私有 jar 覆盖放 `project.local.yaml`），CLI 统一解析，插件脚本不解析 YAML。

```yaml
nexusops:
  project:
    name: ""                      # 空 = git 仓名；所有插件共用
  autotest_loop:
    enabled: true
    unit:
      java:
        exec: target/site/jacoco/jacoco.exec
        classfiles: [target/classes]
      web:
        exec: coverage/coverage-final.json
        source_root: .
      tests: [target/surefire-reports/*.xml]
    auto:
      java:
        exec: target/site/jacoco-it/jacoco.exec
        classfiles: [target/classes]
      web:
        exec: coverage-e2e/coverage-final.json
        source_root: .
      tests: [reports/junit.xml]
```

- `unit` / `auto` 两类。
- 每类下 `java` / `web` 可选，配了才采。
- `exec` 是单文件或列表：多模块各产一份 `.exec` 时列列表，CLI 合并执行数据一次采集；istanbul JSON 只支持单文件。
- 一次 `round auto` 可同时产出前后端两份覆盖率，落同一轮。
- `tests` 可选，指向 JUnit XML / vitest JSON，用于统计用例数。

## 两个维度：kind 与 source

| 维度 | 取值 | 含义 |
| --- | --- | --- |
| `kind` | `unit` / `auto` | 单元测试 / 自动化测试 |
| `source` | `java` / `web` | 后端 / 前端 |

- API 自动化 = `auto + java`。
- UI / E2E / live 快照 = `auto + web`。
- 前端单测 = `unit + web`。
- 后端单测 = `unit + java`。
- 前后端数字永不合并。
- `diff` 只允许同 `kind` + 同 `source`。

## 一轮循环

```text
status                      # 当前四格覆盖率、用例数、哪些 source 陈旧
next                        # 拿下一轮待办
（按 ROI 写/改测试）
round unit                  # 更新单元覆盖率
round auto                  # 更新自动化覆盖率；前后端一次出
diff --kind auto --source java --last 2
next                        # 刷新待办
```

- `round` 自动生成时间戳 ID，写 `summary.json` 的 `current` / `tests` / `history` / `next`。
- 同一 exec 指纹重复跑不追加历史，返回 `deduped: true`。
- 某一来源本轮没采到：保留上次数字并标 `stale: true`，不把旧数字当新数字。
- 默认不存 classes / lines 明细。
- 确需某一轮明细时加 `--keep-detail`。

## 命令面

CLI 默认输出 JSON，失败输出结构化 `error`（`code` / `hint` / `next`），不交互。

| 命令 | 用途 |
| --- | --- |
| `init` | 初始化 `/summary.json` |
| `status` | 当前覆盖率、用例数、陈旧标记 |
| `next [--kind] [--source] [--top N]` | 下一轮待办 |
| `round unit\|auto [--source] [--keep-detail] [--top N]` | 采集并更新 summary |
| `diff --kind --source [--last N]` | 同源两轮 DELTA |
| `trend --kind --source [--last N]` | 覆盖率趋势 |
| `analyze --kind --source [--top N]` | 当前缺口热区 |
| `suggest --kind --source [--top N]` | 补测建议（仅 Java） |
| `config` | 生效配置与缺项 |
| `doctor` | 自检配置 / exec / jar / java / summary |

驾驶舱统一走 `/dashboard`；CLI 不提供 `open` / `serve`。

## summary.json

```text
.autotest-loop/
  summary.json      # current / tests / next / history
  rounds/<id>/      # 仅 --keep-detail：java.json / web.json
```

- `current`：四格覆盖率。字段 covered / missed / rate / mismatch / at / stale。
- `tests`：`unit` / `auto` 的用例总数、通过、失败数。
- `next`：下一轮待办，按 kind / source 分组。
- `history`：每轮一行摘要，供趋势与 diff。

AI 通过 `status` / `next` 读，不直接解析文件；文件结构可演进，命令输出契约保持稳定。

## 测试分层与补测动作

缺口属于哪一层由测试分层边界定，见 [references/testing-layer-boundaries.md](references/testing-layer-boundaries.md)。

补测前先判层与去重：同一失败模式已在其他层完整断言 → 标 `redundant`，不落码；不同层可观察同一现象，但命题必须是本层独有失败模式（协议 / 渲染 / 落库 / 旅程），期望值只引用基线。

| 缺口层 | 补测动作 |
| --- | --- |
| 后端单元 / 工具纯逻辑 | 按 `unit.java` 缺口补单测 |
| 前端组件 / hooks | `web:web-unit-test` |
| 接口 / 业务行为 | `autotest:pytest-autotest` |
| UI / E2E 页面流程 | `autotest:pytest-autotest` 的 ui-runtime.md 视图 |
| 视觉呈现 | 截图 / 人工验收 |
| 无入口不可达 | 死代码候选入台账，不带删除建议 |

## live 快照（auto + web）

live 快照只能证明「这条操作路径没碰到」，不能证明「永远不可达」。

- 零覆盖项逐个归因：无入口 / 依赖后端不可达 / 无业务入口。
- 归因不了的才立死代码候选。
- 候选入台账，不带删除建议。删除走人工判定。
- 防退化：隔时两次拉取，语句计数零缩减、文件集不减。

## ROI 四区分级

优先未覆盖行多、公共路径、改一处踩一片。成效看类/方法 missed↓（`diff`），不只看全局行 %。

| 区 | 判定特征 | 补全方式 |
| --- | --- | --- |
| 0 豁免区 | 兜底 catch 且注释自证不可达 / 生成代码 / 纯数据载体 / 接口无方法体 | 登记豁免台账，不写测试 |
| 1 便宜区 | 无容器网络真库依赖，输入输出皆值 | 纯单测直测 |
| 2 容器区 | 依赖 SQL 方言 / ORM 拦截链 / JSON 列映射 / 手写 SQL | 真库容器集成测试 |
| 3 mock 区 | 编排逻辑，协作方是仓储或客户端接口 | mock 行为断言，每个测试至少一个产出侧断言 |

`suggest` 只做结构化推断、不写代码。枚举/常量 `<clinit>`、纯 DTO、生成代码、纯展示组件、静态页面文案不是测试任务；已覆盖行为只在别的层断言时，不因本层行未覆盖而补。其余必须翻源码看 `linesMissed` 定性后再排队。

## 迭代终止

四选一即停，不恋战：

- 达本轮目标线。
- 边际成本超限：单类耗时 > 预估 2×，或剩余 missed 全是 `<clinit>` / DTO / 薄委托。
- 剩余缺口逐行落豁免台账，每条能给出不可达或不值得的依据。
- suggest 队列全是弱信号形态。

时间盒：轻量轮 ≤ 1 人日，标准轮 2~3 人日。超 3 人日必须拆轮。

## 验收门防退化

每批必过，任一红即返工本批：

1. 单测门全绿 + ratchet 不下降。
2. 变异抽查：资金 / 状态机 / 安全语义类钉子每轮抽 2~3 个，人工单点变异生产逻辑，跑测试必须变红。
3. 凑行数三查：断言数/用例数比例异常低、断言全为 `assertTrue(x != null)` 型、verify-only 用例占比 ≥ 1/3。
4. mock 剧场：把 mock 返回值改掉、断言结果不变 = 剧场。每个测试至少一个产出侧断言。
5. AC 对照：新测试类文头注明对应 story AC / 业务规则条目号。
6. 豁免纪律：只允许防御性不可达与生成代码 / 纯数据载体，禁「难测所以豁免」式兜底。
7. 跨层去重：同一失败模式不在两层各写完整版本；同一现象的不同失败模式允许并存，发现重复即删一层或降为 smoke，并回写测试层归属台账。
8. skip 记账：skip 用例单独报，不计入覆盖；关键 AC 的 skip 标 `gap`，不当通过。

## 硬约束

- 同源硬约束：exec 与 classfiles 必须同一次构建。
- 前端 JSON 配 `--source-root` 指向仓根。
- 禁基于 mismatch 补测。
- mismatch 是 exec 与 classfiles 不同源，同源重测才解决。

## 与 jacoco 分工

- 覆盖率采集（maven / javaagent / jar / Docker 出 `.exec`、HTML、ratchet 门禁）→ `jacoco:jacoco`。
- 覆盖率分析、补测闭环、summary → 本 skill。
