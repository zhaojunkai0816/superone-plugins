---
name: quality-metrics
description: "测试有效性与代码质量度量 CLI 工具族（crapper / mutator / dryer）：CRAP 风险排序、变异测试幸存者定位、结构重复检测。当用户要「CRAP 分、风险排序、哪些函数复杂又没测到、变异测试、mutation、测试有没有真断言、断言薄弱、幸存变异体、重复代码检测、dryer、质量度量」时使用。"
user-invocable: false
---

# quality-metrics —— 质量度量 CLI 工具族

三工具覆盖 Java / TypeScript(含 JS) / Go / Rust / Python / Clojure / Swift。

| 工具 | 管什么 | 一句话价值 |
| --- | --- | --- |
| crapper | CRAP 风险分 = CC² × (1−覆盖率)³ + CC | 补测优先级排序信号：定位没测到且复杂的函数 |
| mutator | 变异测试（改算符/常量看测试杀不杀） | 定位测试全绿但断言不住的函数（幸存变异体） |
| dryer | 结构重复检测（Jaccard 指纹，剥掉命名/字面量） | 零成本（不跑测试）的重复代码候选，佐证抽提/合并判断 |

## 安装布局

前置：`command -v nexusops-insight`（缺失时给安装指引，随团队 CLI 分发）。

机器级安装（一次装、多项目复用），三库同级放一个目录。默认用户级目录 `~/.nexusops/tools`（`NEXUSOPS_HOME` 改根、`QUALITY_TOOLS_DIR` 改工具目录）：

```bash
nexusops-insight metrics install --repo-base https://gh-proxy.com/https://github.com/unclebob   # 缺啥装啥，已装跳过；上游直连
```

- 装到 `~/.nexusops/tools/{crapper,dryer,mutator}`：上游 unclebob 仓经 gh-proxy 直连拉取，`--repo-base` 可换源；代理偶发断连，失败重跑即可。
- `--tools-dir` / `QUALITY_TOOLS_DIR` 可覆盖安装目录。
- 安装日志追加 `~/.nexusops/logs/metrics-install.log`。
- 日志清理跑 `nexusops-insight logs clean`，默认保留 30 天。
- `nexusops-insight` 不可用或需手工克隆时：

```bash
TOOLS_DIR="${QUALITY_TOOLS_DIR:-$HOME/.nexusops/tools}"   # 缺省 ~/.nexusops/tools
git clone https://gh-proxy.com/https://github.com/unclebob/crapper   "$TOOLS_DIR/crapper"
git clone https://gh-proxy.com/https://github.com/unclebob/dryer     "$TOOLS_DIR/dryer"
git clone https://gh-proxy.com/https://github.com/unclebob/mutator   "$TOOLS_DIR/mutator"   # 必须与 crapper 同级
```

### 已装探测与缺失处理

已装探测（审查/补测开始时跑一次）：

```bash
[[ -f project.local.yaml ]] && { set -a; . ./project.local.yaml; set +a; }   # 项目级 QUALITY_TOOLS_DIR 收口
nexusops-insight metrics doctor   # 三库 + mutator/crapper 同级 + .metrics/ 忽略，一次报告
nexusops-insight metrics gate     # 质量硬门：读 .metrics/ 快照按阈值判定
```

- `metrics doctor` 任一 `FAIL` 状态 → 跑上方安装命令补齐后重跑，不用人工判读代替。
- 报告 `NOTE` 行只是覆盖率 / 快照提示，不阻塞。
- CLI 未安装时手工核对：

```bash
TOOLS_DIR="${QUALITY_TOOLS_DIR:-$HOME/.nexusops/tools}"
for t in crapper mutator dryer; do [ -x "$TOOLS_DIR/$t/$t" ] && echo "$t installed" || echo "$t missing"; done
```

- `missing` → 跑上方安装命令自动安装。
- `nexusops-insight` 不可用才手工 clone（上方命令），不临时 `pip install`。网络不通即报阻塞，不跑门、不伪造通过。

### 运行时依赖与解析包

- 首跑自举：三个 launcher 首次调用自动在各自仓库内建 `.venv` 并 `pip install -e`，首次慢、需网络。
- 自举失败即报缺失并停止，不继续跑门。
- 语法解析包：`tree-sitter-language-pack` 首次解析语言时从 GitHub Release 下载解析器包。
  - GitHub 不可达报 `DownloadError`：给缓存 manifest 对应平台的 `url` 加镜像前缀后重跑。
  - 镜像前缀示例：`https://ghfast.top/`。
  - 下载仍按 sha256 校验。
  - manifest 位置：
    - macOS：`~/Library/Caches/tree-sitter-language-pack/<版本>/manifest.json`
    - Linux：`~/.cache/tree-sitter-language-pack/<版本>/`
    - Windows：`%LOCALAPPDATA%\tree-sitter-language-pack\<版本>\manifest.json`
- mutator 依赖：运行时自动找 `../crapper/src`（同级布局即满足）或 pip 已装的 crapper，无需额外配置。
- 项目侧 gitignore：`.metrics/`（工具快照产物，禁进 git），工程骨架检查负责确认项目里有这条。

## 调用速查（cwd = 目标项目根；`--root <path>` 可显式指定）

crapper（风险分）：

```bash
"$TOOLS_DIR/crapper/crapper"                          # 全量：表格（最差在前）+ .metrics/crap.edn
"$TOOLS_DIR/crapper/crapper" --changed                # 只看本次改动：补测/审查最小入口
"$TOOLS_DIR/crapper/crapper" --use-existing-coverage  # 用磁盘已有报告，不重跑测试
"$TOOLS_DIR/crapper/crapper" --no-coverage            # 覆盖率命令缺失时该语言记 0% 并继续
```

mutator（变异）：

```bash
"$TOOLS_DIR/mutator/mutator" --scan <file|dir>  # 位点侦察，先看规模再决定跑不跑
"$TOOLS_DIR/mutator/mutator" <file>             # exit 0 全杀 / 2 基线测试挂 / 3 有幸存
```

dryer（重复，不跑测试）：

```bash
"$TOOLS_DIR/dryer/dryer"            # score ≥ 0.82（默认阈值）候选对 + .metrics/dry.edn
"$TOOLS_DIR/dryer/dryer" --changed  # 只看改动文件
```

硬门：

```bash
nexusops-insight metrics gate [--mutation]  # 按 .metrics/ 快照判定，exit 0 过 / 1 不过
```

- 开销纪律：mutator 每个变异体跑一次测试，靠多 worker 并行与差分续跑降成本。
  - 差分续跑：幸存者与改动函数自动重测。
  - 核心逻辑才全量变异，胶水/CRUD 用 `--scan` 看位点规模即可。
  - dryer 不跑测试，可随意跑。
- 覆盖率口径：crapper/mutator 的 Java 覆盖率走 JaCoCo（INSTRUCTION），TS/Python/Rust 走 LCOV。
  - 与 jacoco 插件、autotest-loop 的产物同源，`--use-existing-coverage` 可直接消费磁盘已有报告。
  - 覆盖发现是固定深度：Java 只认相对 `--root` 的 `target/`、`*/target/`、`*/*/target/` 三档。模块树深于两层（分组目录 `<group>/<module>`、同仓多栈）从仓库根跑会静默读 0%、CRAP 全线假高，且不报错。对策是以模块聚合目录为 root 分根/分栈各跑一次、合并结果再判门，令 root 到叶子模块的层数 ≤ 2。
  - TS 覆盖只解析 LCOV，分母即命中报告的文件；不在覆盖 include 内的 source package / 未进 vitest 覆盖的源码会被按 0% 计入并抬 CRAP，用 `--source-root` 收口到覆盖范围。
- 语言级判定细则（各语言计什么分支、变异什么算符、覆盖命令）查上游仓库 README。

## 分数解读与行动映射

| 信号 | 阈值/判读 | 行动 | 消费场景 |
| --- | --- | --- | --- |
| CRAP 1–5 | 低风险 | 不动 | — |
| CRAP 5–10 | 接近硬门 | 顺手补测/拆分，防越线 | 补测排队 |
| CRAP ≥ 10 | 硬门不过（复杂 ∧ 欠测） | 拆函数或补测到 < 10 | 质量硬门 / autotest-loop ROI 排队 |
| 幸存变异体（survived） | 测试过了但变异没被杀死 | 补断言（不是补覆盖），先翻测试是不是镜像断言/软断言 | 质量硬门 `--mutation` / tdd 变异检查 |
| 未覆盖位点（uncovered） | 该行覆盖率都没到 | 先补覆盖，才有变异信号可言 | 同上 |
| dryer score ≥ 0.8 | 硬门不过（结构重复） | 抽提/合并，确认不值得抽提的留证据豁免 | 质量硬门 / code-review 可维护性维度 |

- 排序融合：覆盖率信号（autotest-loop suggest）只说「没测到」，CRAP 叠加复杂度说「没测到且复杂」。补测排队按 CRAP 降序，同分按业务核心度。
- 幸存者 ≠ bug：幸存只说明测试没卡住该改动，可能是等价变异体（行为不变），定性后再决定补断言或豁免，不当缺陷报。

## 质量度量硬门

度量结果是硬门，不是仅供参考的信号。它与交付链验证门分开，只判 CRAP / 重复 / 变异。源码变异不等于 AC 样例变异，见「两类变异与资产落点」。

| 门 | 阈值 | 判定 |
| --- | --- | --- |
| CRAP | < 10 | 新增/改动函数 CRAP ≥ 10 即不过，无覆盖率按 0% 计 |
| 重复 | < 0.8 | dryer 候选 score ≥ 0.8 即不过，人工确认同构后消除或留证据豁免 |
| 变异（`--mutation`） | survived = 0 且 uncovered = 0 | 核心逻辑跑 mutator 后仍有幸存者/未覆盖位点即不过 |

- 执行顺序：
  1. `crapper --changed` / `dryer --changed` 生成 `.metrics/` 快照
  2. 核心逻辑补 `mutator`
  3. `nexusops-insight metrics gate [--mutation]`
- 快照缺失 = 门未执行，按不过处理。
- 阈值可调：`--crap <n>` / `--dup <n>` 支持项目按成熟度收紧。
  - 放宽只能在项目台账留理由，不能绕过。
- 存量处理：门默认圈本次改动（`--changed` 快照），存量高分不要求一次清零，按项目治理单独立项。
- 无证据豁免不算过：等价变异体、确认不值得抽提的重复，写进项目 `docs/debt/` 台账或 gate 豁免清单后才算通过。

## 两类变异与资产落点

| 类型 | 破坏对象 | 执行 | 版本化资产 | 运行产物 |
| --- | --- | --- | --- | --- |
| 源码变异 | 生产代码（算符 / 常量） | 框架路由：Java PIT / 前端 Stryker / Python mutmut 或 cosmic-ray；`mutator` 做跨栈统一快照与兜底 | 作用域配置 + 阈值 + 等价变异豁免台账 | 框架原生报告；`mutator` 写 `.metrics/mutate/*.edn` |
| 测试资产变异 | AC 样例值 + 结果产物 | `nexusops-autotest ac-mutation` | 样例 + runner 脚本 | 调用方指定 |

- 源码变异的引擎选型、框架配置与 CI 接法见 `code-quality:mutation-testing` skill；本 skill 只保留 `mutator` 的统一快照与 `metrics gate` 用法。
- 表中运行产物都 gitignore，不入库。
- 源码变异不持久化变异体，入库的是可复现三件套（scope、阈值、等价变异豁免），快照按当前代码由 CI 重建，历史趋势看 CI artifacts。
- 测试资产落点固定 `tests/mutation/{examples,runner}`，不按 feature / 层拆：
  - 样例：`tests/mutation/examples/<specId>.json`，是数据，不被 pytest 收集。
  - runner：`tests/mutation/runner/test_ac_mutation.py`，是唯一通用适配器。
- 默认套件跑基线必须绿，变异作业独立 CI job。
- 作用域是 specId，同一份样例可跨 api / ui / unit 层。
