# AC 样例变异门（条件门）

> 命中才读：story/交付单元有精确取值约束（长度、格式、阈值、默认值等）、状态机，涉及金额/计费/权限/审批流转，或 story 契约有结果锚点（architect 在交付设计里声明的核心链路产物消费点）时，测试设计阶段产出结构化样例，验收阶段跑 `nexusops-autotest ac-mutation`。纯 UI 布局/视觉走查、纯文档/配置/基建、无业务规则的 CRUD 透传不触发。完整触发判据以 SKILL.md「AC 样例变异门」节为准。

## 它回答什么

现有项目 `features trace` 做的是引用级静态追溯：这条 AC 有没有被某个测试或实现文件引用。这道门做的是行为级验证：把关键值或结果产物改掉，测试会不会红。

两类变异：

- 样例值变异：改 AC 样例里的输入/期望值，验证断言接没接在样例数据上。
- 结果变异：破坏产物本身（码内容置坏、导出文件截断、写库后读回旧值、下游回执改拒绝），验证测试有没有真的读取并消费产物，而不是只看生成/显示成功。

判定：

- 变异后测试红 → 断言真的接在数据/结果上（killed）
- 变异后测试仍绿 → 测试没消费样例、没读原产物，或断言太弱（survived）
- runner 起不来/超时 → 基础设施错误（error），不是通过

它不替代集成/E2E 验证与性能验证，也不是源码变异。源码质量度量仍归 `code-quality:quality-metrics`。

## 1. 测试设计阶段产物

在本 skill 的 `TEST-DESIGN.md` 同批设计 `ac-examples.json`，样例与 runner 是版本化测试资产，随代码库走、进 CI：

- 样例：`tests/mutation/examples/<specId>.json`。
- 通用 runner：`tests/mutation/runner/test_ac_mutation.py`（模板见本 skill [`assets/test_ac_mutation.py`](../assets/test_ac_mutation.py)）。
- 目录固定 `tests/mutation/{examples,runner}`，不按 feature / 层拆。作用域是 specId，同一份样例可跨 api / ui / unit 层。
- `TEST-DESIGN.md` 与变异工作目录落调用方指定位置（过程产物，不入库）。

```json
{
  "version": 1,
  "feature": "<feature-id>",
  "cases": [
    {
      "id": "EX-001",
      "ac": "AC-1",
      "layer": "api",
      "values": {
        "amount": "100.00",
        "status": "pending",
        "expected_total": "100.00"
      },
      "note": "可选"
    },
    {
      "id": "EX-010",
      "ac": "AC-7",
      "anchor": "A-1",
      "layer": "ui",
      "mutation": "result",
      "values": {
        "closure_break": "none",
        "expected_scan_url": "https://example.com/activity"
      }
    }
  ]
}
```

约束：

- `values` 只放字符串，数字/布尔也写成字符串（`"100"` / `"true"`）。
- 每个触发的 AC 至少一组样例，输入值与期望值都放 `values`。
- `mutation` 缺省 `value`。
- `mutation: result` 时 `anchor` 必填，对应 story 契约结果锚点编号（`A-<n>`）。
- 每条结果锚点至少一组结果样例。
- `closure_break` 基线固定 `"none"`，破坏令牌由项目 runner 定义（如 `code_corrupted` / `file_truncated` / `db_stale` / `db_missing` / `ack_rejected` / `readback_stale`）。
- runner 必须读取 `closure_break` 并施加对应破坏，再断言原产物。忽略该字段 = 结果变异必然 survived。
- 样例值集中表驱动，禁止散落在测试体里的魔法值。测试从 `AC_EXAMPLES_FILE` 读取当前样例。
- `id` 稳定（`EX-<序号>`），`ac` 用 story 的 AC 标识，`layer` 取小写 `api` / `unit` / `ui` / `e2e`。
- 样例文件与 runner 是仓库资产：评审、回滚、CI 复用同一份。过程设计/工作目录落调用方指定位置。

## 2. Runner 契约

项目 runner 是测试侧的一个薄适配器，命令由测试设计给出：

```bash
# 示例：pytest 读取 AC_EXAMPLES_FILE 参数化执行
pytest -q tests/mutation/runner/test_ac_mutation.py
```

- 环境变量 `AC_EXAMPLES_FILE` 指向当前变异后的 examples JSON。
- 另有 `AC_MUTATION_ID` / `AC_MUTATION_PATH` / `AC_MUTATION_CASE_ID` / `AC_MUTATION_CASE_INDEX` 供诊断与过滤，runner 只跑当前变异所在 case，避免每次变异跑全部样例。
- 结果变异用例按 case 的 `mutation` 字段自识别，不依赖新增环境变量。
- 退出码：`0` = 测试通过（survived），`1` = 测试失败（killed），其他 = 基础设施错误。
- 如果测试在环境不可用时被整体 skip，runner 必须返回非 0（如 `pytest.exit(..., returncode=2)`）。全 skip 不是通过，否则变异会被误判为 survived。
- 结果变异：runner 读取 `closure_break`，按令牌施加破坏（置坏码内容 / 截断文件 / 写后改库 / 回执拒绝等），再执行原断言。破坏施加失败也必须返回非 0，不能静默退化成基线。
- runner 只跑受影响用例，不跑全量套件，ui 层只跑受影响 spec。

## 3. 执行

门控流程在验收阶段执行：

```bash
nexusops-autotest ac-mutation \
  --examples tests/mutation/examples/<specId>.json \
  --runner "<测试设计给出的 runner 命令>" \
  --implementation-path "tests/mutation/**" \
  --mutation-level hard --workers 4 --timeout 600 \
  --work-dir .ac-mutation
```

- 执行器是公共 CLI `nexusops-autotest`（Node ≥ 24），与 `nexusops-plugins` / `nexusops-host` 一起安装；缺失即报安装指引，不静默放行。
- `--examples` 指向版本化样例文件。`--work-dir` 是过程目录（缺省 `./.ac-mutation`，项目侧 `.gitignore` 掉）。
- `--implementation-path` 参与实现哈希（可重复），也可用 `--implementation-hash` 显式给。
- `--mutation-level`（缺省 `hard`）：examples 哈希 + 实现哈希都匹配才复用上次结果。
  - `soft` 只匹配 examples
  - `full` 不复用
- `--max-mutations` 缺省 50，超出直接报错要求收窄样例，`0` 表示不限。
- `--equivalent-filter "<cmd>"`：stdin 收变异 JSON，exit 0 表示语义等价并跳过。过滤器失败时保留变异（fail-open）。
- 结果变异复用同一变异执行器：`closure_break` 就是普通字符串值，CLI 无需新增开关。覆盖率与检出率由设计侧按样例 case 的 `mutation` 字段与结果计数分列计算。
- 退出码：`0` 全 killed 无 error，`1` 有 survived/error，`2` 用法/输入错误。

## 4. 放进自动化测试与 CI

样例 + runner + 断言推荐作为代码库的一部分，变异执行器是独立的 meta-test 作业，不塞进默认测试套件：

- 默认测试套件（`pytest` / `playwright test` / `mvn test`）：只跑基准样例，必须全绿。开发者内环跑它，不跑变异。
- 变异作业（CI 独立 job，如 `ac-mutation`）：对受影响样例跑 `nexusops-autotest ac-mutation`，每个变异期望测试失败。PR 跑受影响样例（`--mutation-level hard`），夜间/发版跑全量样例。
- manifest 缓存：`<work-dir>/manifest.json` 放 CI cache，按 examples + 实现哈希复用，不提交入库。
- CI 里的执行器：`nexusops-autotest ac-mutation`（跨平台 Node 实现，CI 不需要 Python）。
- 门禁关系：CI 变异作业失败 = 样例变异门 FAIL。等价变异用项目过滤器或豁免清单处理，不能让作业静默通过。

## 5. 判定与返工

| 结果 | 判定 | 处置 |
| --- | --- | --- |
| 全部 killed、无 error | `PASS` | 计入验收证据（命令 + 哈希 + 计数） |
| 有 survived | `FAIL` | 测试没消费样例/没读原产物或断言弱，回 developer/auto-tester 返工，只重跑受影响变异 |
| 有 error | `FAIL`/`SKIP` | 先修 runner/环境，无法执行记 `SKIP(未验: 原因)`，不算 PASS 不交付 |
| 等价变异被跳过 | 记录 | 过滤器或 `docs/debt/` / gate 豁免清单留证据，不静默略过 |

### 5.1 两个指标（分开报，不合并）

| 指标 | 定义 | 回答 |
| --- | --- | --- |
| 变异覆盖率 | 有结果变异样例的锚点数 ÷ 应做结果变异的锚点数（story 契约中非「无结果锚点」的条目） | 该验的结果有没有设计变异 |
| 变异检出率 | 被杀死变异 ÷ 已执行变异（两类分列再合计，等价变异豁免单列不计入分母） | 断言能不能真的抓住结果被破坏 |

- 覆盖率低 → 设计缺口，回设计侧补结果变异样例，不得交付。
- 检出率低 → 断言弱或没读原产物，回 developer/auto-tester 返工。
- `error` 不计入分子分母，单列并处置。`SKIP(未验)` 不算通过。

返工轮次与其余门控一致（3 轮上限），仍不过停下问用户。

## 6. 成本纪律

- 默认差分复用，不每次全跑。
- 单 story ≤50 个变异，优先覆盖业务规则/状态转移/金额边界。
- 结果变异优先核心链路（码、文件、落库、下游回执）。
- runner 只跑受影响用例，ui/e2e 只在样例可观察时纳入。
- 不因变异跑全量构建或三栈全量测试。默认只跑受影响用例 / 受影响 spec，全量只在交付基线、公共契约或影响面不可判时跑。

## 7. 边界

- 不引入 Gherkin/IR 依赖，样例就是结构化 JSON，测试侧自行参数化。
- 不替代静态 AC 机检（项目 `features trace` / `nexusops-autotest scenario`），两者同时保留。
- 不改源码质量度量链路（`code-quality:quality-metrics` 的 CRAP/变异/DRY 硬门照旧）。
- 不把 `survived` 直接当缺陷：先定性是断言弱、测试没消费样例、没读原产物，还是等价变异。前者返工，后者留证据豁免。
- 结果变异不是源码变异：它只破坏测试可观察的产物/消费边界，不修改生产代码。源码逻辑覆盖仍归 mutator。
