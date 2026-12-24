# 流程剧本（BDD）视图

用 pytest-bdd（Gherkin）写多步骤多状态的业务流程测试：创建、更新、切换、删除等流程，以及审批流与全生命周期。与单接口用例同用一个 AO 工程底座（service / 账号池 / marker / 断言层），单接口的正/负/边界不进 BDD。

## 适用边界：先判定 BDD 还是 pytest 编排

Gherkin 只服务非技术人员可读的验收标准，有业务叙事的正向主流程才值得 BDD。

| 场景类型 | 形式 | 理由 |
| --- | --- | --- |
| 正向治理主流程（有业务故事线、AC 是 Given-When-Then） | BDD | 步骤是业务语言（「转移所有权」非「调接口」），非技术人员可读 |
| 负向越权矩阵（N 种角色调同一接口断言 403/越权） | pytest 编排 | `parametrize` 几行搞定，BDD 每角色一条 Outline 更啰嗦 |
| 断言密集型（级联删除查多实体 DB 状态与关联行数） | pytest 编排 | Gherkin 表达不了断言细节，全塞 Then 则 feature 成摆设 |
| 数据驱动（同流程跑 N 组参数） | pytest 编排 | `parametrize` 更灵活，Outline 只适合 2~3 组可读示例 |
| 保护不变式（如「始终至少一名管理员」贯穿多步） | 看主线 | 主线是正向主流程则作为其中一个 Then，纯验不变式无叙事则 pytest |

- 讲得出业务故事且 PM 会想读：进 `tests/bdd/`。
- 讲不出：pytest 编排归 `feature_*/api/`，流程场景另手挂 `pytest.mark.scenario`。
- 与单接口用例分界：单接口是 pytest 函数、单请求、断言单响应字段；BDD 是剧本加 runner，跨步骤靠 `scenario_context` 共享状态，断言多步后的业务终态。

## 目录与命名（bdd/ 唯一大本营）

改 tests/ 目录镜像、marker 五件套或 conftest 分层时，读 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」。

BDD 全部进 `tests/bdd/`：

- `features/` 唯一 Gherkin 池：剧本按业务流程命名 `<域>_<流程>.feature`。
- 剧本不分 api/ui 形态（形态只体现在 runner 与 steps）。
- `steps/` 共享步骤库：按「层级 × 业务域」两维组织，step 薄胶水、全项目流程复用。
  - `common/` 放数据与 DB 等形态无关步骤，`api/` 走 AO 或 Service，`ui/` 走 pages 目录的 PO。
- `scenario/` 接口驱动 runner：`test_<流程>.py` 与 feature 同名 1:1 绑定，pytestmark 为 api + scenario。
- `e2e/` 页面驱动 runner：从 UI 出发依赖完整前后端栈，pytestmark 为 ui + e2e。
- 默认 `-m "not e2e"` 屏蔽 e2e；addopts 样板见 architecture.md「测试目录组织（tests/ 镜像 requirements + marker 体系）」。
- `bdd/conftest.py`：收编 steps 并收口 `scenario_context`。

历史项目已有别的叫法或布局（`tests/flow/`、feature 内 `scenario/` 子目录、`step_defs/` 免前缀模式、`flow_context`）则遵循项目现状：先看项目已有 BDD 产物的目录与命名再动手，不把旧项目硬迁新约。新工程一律 bdd/ 大本营。维护历史 `step_defs/` 免前缀模式时读本篇「BDD 绑定与 step 机制」节。

### 绑定命名铁律（runner 与 feature 同名 1:1）

```text
tests/bdd/features/<流程>.feature             ← Gherkin 剧本
tests/bdd/scenario/test_<流程>.py             ← runner（test_ 前缀，pytest 默认收集）
scenarios("../features/<流程>.feature")        ← runner 模块顶部绑定（相对 runner 文件，e2e/ 同理）
```

- runner 文件带 `test_` 前缀：新结构 runner 即测试模块，无需 `python_files` 扩展。
- 一个 feature 的剧本组合多个域的 steps，不随 feature 1:1。
- 同一步骤文本全域只定义一次，跨模块同文本经 conftest 收编会静默覆盖。
- 各目录放 `__init__.py` 包化。

## 收编与标记（团队约定）

- steps 模块经 `tests/bdd/conftest.py` star-import 收编进 `bdd/` 子树可见域；新建或改动 steps 模块后同步在 conftest 加 import，漏了场景报 `StepDefinitionNotFoundError`。
- steps 模块禁定义 `__all__`，star-import 被截断后注入名导不出去。
- 剧本顶部 `@scenario` / `@smoke` tag 自动变 pytest mark，steps 与 runner 不必再手挂这两个 mark；形态标（api/ui/e2e）走 runner 的 pytestmark，不进剧本。
- `@smoke` 到 Allure severity 的映射走 conftest 的 `pytest_collection_modifyitems`，用 `get_closest_marker("smoke")` 判定，比 nodeid 字符串匹配稳。
- 写带参 step 或选 parser、写 conftest hook 或接 CI 报告、场景没收集或绑不上时，读本篇「BDD 绑定与 step 机制」「hooks 与报告」节。

reference 按节点按需展开，不整包预读：只改 steps 不读 hooks 与报告，只跑 scenario 不读 e2e。

## feature 文件写法（4 要素）

```gherkin
@scenario
Feature: 用户全生命周期管理           ← 顶部 @scenario 标签 + Feature 3 段式（作为…我希望…以便…）
  作为系统管理员
  我希望依次执行创建、更新邮箱、禁用、删除
  以便验证用户管理接口的完整业务流程

  @smoke                              ← @smoke 标签 → conftest 映射 Allure severity CRITICAL
  Scenario: 创建用户后更新邮箱、禁用并删除
    Given 已用超管建立会话登录
    When 创建一个新用户
    Then 返回的用户编码与 ID 均非空
    When 将该用户邮箱更新为 "flow_user@example.com"   ← 参数用 "{email}" 占位
    Then 用户详情的邮箱应为 "flow_user@example.com"
```

- 步骤用中文业务语言（「创建用户」非「调用 create 接口」），关键字 Given/When/Then 默认英文。
- 全文中文时加 `# language: zh-CN` 头。
- 形态标签（api/ui/e2e）不进剧本，由 runner 的 pytestmark 自报。
- 写或改 feature 语法时读本节下方「Gherkin 语法能力地图」，Outline、多语言、已移除特性在内。

## Gherkin 语法能力地图

pytest-bdd 实现的是 Gherkin 官方规范的子集加若干扩展，写 feature 前按这张能力地图对齐，别按 Cucumber 全集想象。

### 结构元素

- 一文件一 Feature（硬约束，多 Feature 报错）。
- Feature 标题加 3 段式描述（作为…我希望…以便…），团队约定。
- Background 只允许 Given 步骤（When/Then 是动作与验证，放 Background 官方禁止）。
  - 团队落点：`Given 已用超管建立会话登录` 这类每场景都要的前置提进 Background，免得每个 Scenario 重复写。
- Scenario 与 Example 是别名，功能一致（Rule 下常用 `Example:`）。
- Rule 是 Feature 内的场景分组，其 tag 自动下传组内场景与示例表（团队不用，见文末速览）。

### 步骤关键字

- `Given`/`When`/`Then` 的 step 定义按类型匹配，`And`/`But`/`*` 跟随前一步类型（`But` 无否定语义）。

### Scenario Outline（参数化场景）

- `<var>` 模板只在 Scenario Outline 内解析，普通 Scenario 里是字面文本。
- 每行 Examples 生成一个参数化用例（底层即 pytest parametrize，id 为各列值拼接）。
- 参数可嵌进 Docstring 与 Datatable，表内/文档字符串内同样替换，复杂配置类场景不用拼字符串。
- 空单元格默认是 `""`，要 `None` 得在 step 定义配 converters（见 本篇「parser 选型与参数解析」节）。
- 多 Examples 表可各自打 tag，按 tag 过滤时只跑对应表（tag→mark 机制）。
- 已移除（6.0 起，别写）：Feature 级 Examples、竖排 Example 表、Outline 与 pytest `parametrize` 组合。

### Datatable（步骤数据表）

步骤下方缩进表格，step 函数加 `datatable` 参数即得 `list[list[str]]`（含表头行，自己切）：

```gherkin
Given 以下用户已存在:
    | username | email             |
    | alice    | alice@example.com |
```

```python
@given("以下用户已存在:")
def _users_exist(datatable, user_service):
    header, *rows = datatable          # 首行当表头
    for row in rows:
        user_service.create(username=row[0], email=row[1])
```

- 步骤没有挂表却声明 `datatable` 参数 → 执行时报错。

### Docstring（步骤多行文本）

`"""` 包裹的多行文本，`docstring` 参数得一整条字符串（`\n` 连接，前导缩进剥离），适合放 JSON/配置原文：

```gherkin
Then 创建请求的载荷应为:
    """
    {"username": "alice", "gender": 1}
    """
```

- 同样：无 docstring 却声明参数 → 报错。

### tag（→ pytest mark）

- Feature/Rule/Scenario/Examples 表四个层级可打 tag，`@` 自动剥掉，tag 名即 pytest mark 名。
- 过滤即标准 pytest 表达式：`pytest -m "scenario and smoke"`、`-m "not slow"`。
- tag 名必须是合法 Python 标识符（字母/下划线开头），否则 mark 挂不上。
- `--strict-markers` 模式下所有 tag 都要在 pytest 配置 `markers` 注册（团队默认注册 `scenario`/`smoke`）。
- tag→mark 的转换可被 `pytest_bdd_apply_tag` hook 接管（如 `@todo` → skip，见 本篇「hooks 与报告」节）。

### 多语言（`# language:`）

feature 首行 `# language: zh-CN` 后可用中文关键字（假如/当/那么/场景/功能/背景等）。团队默认英文关键字加中文步骤文本，给非技术读者看全中文剧本时才开。

### 注释

`#` 开头行是注释（`# language:` 头是特例）。

- 需求追踪：在 runner 用例上用项目约定的标注引用 AC（pytest 为 `@pytest.mark.ac(...)`），只标本用例直接证明的 AC；场景上方注释与 tag 不写 AC ID。按需求过滤另加合法 tag `@ORDER_003_AC5`（tag 不能含 `-`/`.`），tag 只做过滤手段，不作追溯锚。

### 团队使用边界速览

- 常用：Background、Outline（2~3 组示例）、tag、`And`/`But`。
- 慎用：多 Examples 表（确有正负分组需求才用）、Datatable/Docstring（步骤参数超过 2 个时先考虑拆 step）。
- 不用：Rule（feature 粒度已够分组）、`*` 星号（And 足够）、全中文关键字（与团队存量风格不一致）。

## steps 写法（薄胶水原则）

steps 模块放 `tests/bdd/steps/<层级>/<域>_steps.py`，只定义步骤不绑剧本。每个 step 取 `scenario_context`，调 service 或 ao（页面场景走 pages 目录的 PO），结果写回 `scenario_context`。

```python
# tests/bdd/steps/api/user_steps.py
from pytest_bdd import given, parsers, when

_FLOW_USER_ID = "flow_user_id"   # scenario_context 键（模块级常量，禁魔法字符串）


@given("已创建一个活跃用户")
def _create_active_user(user_service, scenario_context):
    created = user_service.create()
    scenario_context[_FLOW_USER_ID] = int(created["id"])    # 写回共享状态


@when(parsers.parse('将该用户邮箱更新为 "{email}"'))
def _update_email(user_service, scenario_context, email):    # 参数名与占位名一致
    user_service.update_email(scenario_context[_FLOW_USER_ID], email)
```

薄胶水红线：

- 禁 step 里手搓 HTTP 或拼 Request，必须走 service/ao 或 pages/ PO。
- 禁 step 里写业务规则或重复 service 逻辑。
- 禁 step 里 `if response.code == 0` 判定，判定归 service/test。

`tests/bdd/conftest.py` 收编 steps 并收口 `scenario_context`（star-import 列表从简示意，全量按域补齐）：

```python
# tests/bdd/conftest.py —— steps 收编 + scenario_context 唯一收口
from steps.common.data_steps import *   # noqa: F401
from steps.api.user_steps import *      # noqa: F401


@pytest.fixture
def scenario_context() -> dict:
    """单 Scenario 共享 dict，每场景独立一份、隔离互不污染。"""
    return {}
```

## runner 写法（绑定 + 形态自报）

runner 模块只做两件事：`scenarios()` 绑定 feature + pytestmark 自报形态与 allure 标签。

```python
# tests/bdd/scenario/test_user_lifecycle.py —— 接口驱动 runner（api + scenario）
scenarios("../features/user_lifecycle.feature")   # ← 与 feature 同名 1:1

pytestmark = [
    pytest.mark.api,
    pytest.mark.scenario,
    allure.epic(EPIC_XXX),
    allure.feature(FEATURE_XXX),
    allure.tag(TAG_DOMAIN_XXX),   # ← 宏观业务域常量，非 Controller 名 / 非 "Flow"
]
# e2e runner（tests/bdd/e2e/test_*.py）形态标换 pytest.mark.ui + pytest.mark.e2e
```

## 跨步骤状态：scenario_context + 模块级常量键

- `scenario_context` 是 function 级 BDD 上下文 fixture，单个 Scenario 内共享一份，唯一收口在 `tests/bdd/conftest.py`。
- 项目 pytest 包已提供同名 plugin fixture 的以包为准，agent 运行时 Grep 确认 fixture 名与来源。
- step 之间禁靠返回值传状态，统一读写 `scenario_context[<模块级常量>]`。
- pytest-bdd 的 `@given(..., target_fixture="x")` 只用于单步产出给紧邻步骤用；跨多步共享读写统一 `scenario_context`，两种风格不混用。
- session 级共享（如登录令牌）走项目登录 fixture（如 `session_auth`，根 conftest 管，session 级单例）。

## 多角色切换

项目若用单一超管会话，需要多角色时：

- 禁在 step 里手写登录污染共享客户端。
- 用项目独立鉴权方式（若有），不手写登录。
- 例：`isolated_auth_service` 独立客户端加本地上下文，或 `with_user(role)` 风格 fixture（`with` 块结束自动还原）。

## 断言：业务终态

- 流程测试断多步后的业务终态（用户状态==0、邮箱已更新、删除后不可查），不是单响应 success。
- 前置与 Given/When 里走 service（隐式信任其硬断言）。
- 终态 Then 里可直调 ao 查状态，加项目断言工具软断言（如有 `check_*`）。
- 断言纪律见 [assertion-rules.md](assertion-rules.md)。

## 前置数据与清理

- 业务数据流程内 `service.create()` 自建，流程末步删除，样例以禁用、删除收尾。
- 项目若无预算/组织/审批流预置数据体系，用 `.env` 超管经项目登录 fixture（如有 `session_auth`）登录即可。
- 多环境账号从选中环境的账号池取（`account("role")`），feature 与 steps 禁写死地址、账号、租户。
- 场景依赖的环境前置（短信 / 审批流 / 写操作可用）不满足时直接失败并提示缺失项，不挂能力标记、不自动 skip。
- 环境机制见 [environment-config.md](environment-config.md)。
- 破坏性负向场景（故意制造脏数据）禁在 BDD 里跑，只跑业务应成功的正向链路，负向越权归 `api/` 的 pytest 编排。

## 坑清单

- 适用边界没过：越权、断言密集、数据驱动硬塞 BDD，feature 成摆设、steps 膨胀。
- 命名铁律破：runner 与 feature 不同名或绑定相对路径错层，场景绑不上、Allure Feature 错。
- step 文本要 byte 一致：默认 string parser 是 `==` 全等，含标点、引号、空格。
- 参数化步骤必须用 `parsers.parse`，占位名与函数参数名一致。
- markers 未注册会刷 `PytestUnknownMarkWarning`，五件套全注册。
- addopts 漏配 `-m "not e2e"`：常规跑拉进页面级真 e2e，依赖完整前后端栈，CI 红一片。
- 同层级目录同名模块无 `__init__.py`：pytest 模块名冲突（import file mismatch）。

## Checklist

- [ ] `pytest --collect-only -q` 能收集到场景。
- [ ] `-m smoke` / `-m e2e` 过滤符合预期。

## BDD 绑定与 step 机制

场景怎么绑定成测试、feature 文件去哪找、step 怎么定义与解析、缺的代码怎么生成。绑定不上、场景没跑或写带参 step 时读。

### 两种绑定方式

| 方式 | 写法 | 何时用 |
| --- | --- | --- |
| `@scenario` 手动 | `@scenario("x.feature", "场景名")` 装饰 test 函数 | 要自定义测试函数名/加文档/单独 skip 的少数场景 |
| `scenarios()` 批量 | 模块顶部 `scenarios("../features/x.feature")` | 团队默认，一个 runner 模块绑一个 feature 文件 |

- `scenarios()` 把找到的每个场景注入调用模块，生成 `test_<场景名转合法标识>` 函数，调用模块即 runner（`tests/bdd/scenario|e2e/test_*.py`），天然被 pytest 收集。
- 参数可以是文件或目录（递归绑定目录下全部 feature）。
- 团队不用目录绑定：命名铁律要求 runner 与 feature 1:1 可追溯，读别人代码会遇到。
- 手动优先：先写 `@scenario` 再调 `scenarios()`，已手动绑定的场景不会被批量重复绑定。
- 手动绑定不要与 pytest `parametrize` 组合做参数化，参数化场景走 Scenario Outline（官方已拒绝 outline+parametrize 组合的写法）。

### 收集前提（runner 默认收集，steps 经 conftest 收编）

- 新结构 runner 即测试模块（`tests/bdd/scenario/`、`tests/bdd/e2e/` 下 `test_*.py`），pytest 默认收集，无需 `python_files` 扩展。
- `steps/` 模块无 test 函数、不收集：step fixture 注册在定义模块 globals，必须经 `tests/bdd/conftest.py` star-import 进 conftest globals 才对 `bdd/` 子树全场景可见。
  - 机制：`@given` 等装饰器把 fixture 以 `pytestbdd_stepdef_*` 名注入定义模块。
  - 新建 steps 模块必须同步在 conftest 加 import（`from steps.api.auth_steps import *`），漏了场景报 `StepDefinitionNotFoundError`。
- star-import 能收编的前提：注入名非下划线开头且 steps 模块不定义 `__all__`（定义了会截断 star-import，注入名导不出去）。
- 历史 step_defs 免前缀模式（step_defs 含绑定与定义一体，pytest 不默认收集）配 `python_files = ["test_*.py", "*/step_defs/*.py"]`（pattern 含分隔符按全路径匹配，pytest `fnmatch_ex` 语义）。维护存量项目时保留，新工程不用。
- 各目录放 `__init__.py`：包化，同 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」；防同层级目录同名模块冲突 + steps 作为包被 import。
- 自查：`pytest --collect-only -q` 应列出场景名，没列出 = 绑定/收集断了（见文末排障）。

### feature 文件路径解析（三层，就近覆盖）

1. 默认相对 runner 模块所在目录：`scenarios("../features/x.feature")`（团队默认写法，`scenario/` 与 `e2e/` 两层 runner 都指向同一 `bdd/features/` 池）。
2. ini 全局：`bdd_features_base_dir = tests/bdd/features`（相对 pytest rootdir），runner 里可写 `scenarios("x.feature")` 免 `../`。团队默认仍用相对路径（不依赖 rootdir 位置，runner 目录挪动不破）。
3. 单场景覆盖：`@scenario("x.feature", "名", features_base_dir="./local-features/")`，个别场景的 feature 放特殊位置时。

省重复路径的惯用法（手动绑定多场景时）：`scenario = partial(pytest_bdd.scenario, "/path/to/x.feature")`，之后每个绑定只写场景名。

### 代码生成（三件工具）

- `pytest-bdd generate <feature 文件...> > tests/bdd/scenario/test_<流程>.py`：从 feature 生成全套骨架（场景绑定加全部 step 空定义）打印到 stdout，重定向落盘。
  - 新写一个 feature 后先跑它：绑定留在 runner，生成的 step 空定义按「层级 × 业务域」挪进 `steps/` 对应模块再填实现。
  - generate 产物是绑定与步骤一体的旧形态，人工分拣一次即可。
  - 比手敲 step 文本快且不会打错字，步骤文本 byte 一致性的坑直接消掉。
- `pytest --generate-missing --feature <目录> <测试目录>`：增量生成，只列没绑定到测试的场景与没定义的 step，给出可直接粘贴的代码，顺带校验 feature 语法与步骤顺序错误（Given/When/Then 排错会报）。
  - 存量 feature 加了新场景后跑它补齐。
- `pytest-bdd migrate <path>`：老写法迁移到新写法，历史项目从 4.x/5.x 升上来时用，团队新项目不需要。

### step 定义机制

核心心智模型：step 定义就是 pytest fixture，`@given/@when/@then` 把函数注册成 fixture，场景执行时按步骤文本找到它注入调用。

- step fixture 注册进定义模块 globals（`pytestbdd_stepdef_*` 名，注入机制见「收集前提」）。
- 可见性规则照常生效：定义模块 → 所在目录 conftest → 上级 conftest → 插件。
- 同一步骤文本多处定义时按 fixture 作用域就近覆盖（子目录 conftest 的 step 覆盖上层同名同文本 step）。

四个装饰器：

- `@given` / `@when` / `@then`：限定类型，feature 里 `And`/`But`/`*` 跟随的类型也按此匹配。
- `@step`（通用）：不限定类型，三种关键字都能触发，同一步骤文本在不同场景里有时是前置有时是验证时用。
- 叠装饰器 = 别名，同一函数多个名字，各自独立触发：

```python
@given("已有预算")
@given("预算已存在")
def _budget_exists(budget_service):
    budget_service.create()
```

### parser 选型与参数解析

- string（默认）：`==` 全等匹配固定文本，绝大多数步骤用它，标点/引号/空格逐字一致。
- `parsers.parse('"{name}"')`：占位模板提取参数，占位名必须与函数参数名一致，团队默认给带 1~2 个参数的步骤用。
- `parsers.cfparse`：parse 超集，参数是列表或可选时用（`{tags:Type+}` 1..N、`{tags:Type*}` 0..N、`{tag:Type?}` 0..1，结果为 list）。
- `parsers.re(r'(?P<id>\d+)')`：正则 fullmatch，named groups 作参数名，文本结构 parse 表达不了时用。
- converters（所有 parser 通用）：parser 提取后二次加工，如 `converters={"id": int, "val": empty_to_none}`，Examples 空单元格转 `None`、字符串转枚举都靠它。
- 同一文本被多个 parser 匹配 → 取作用域最近的那个，别造歧义模板。
- 匹配失败报 `StepDefinitionNotFoundError`（含 feature 文件与行号）。

### target_fixture：把步骤返回值暴露为 fixture

- `@given(..., target_fixture="x")` 把步骤返回值注入为 fixture `x`，后续步骤按名依赖，仅在该场景内生效（覆盖同名普通 fixture）。
- 官方范式是 given 造实体、when 造动作结果、then 消费断言，全程 fixture 链无全局 context。
- 与团队约定的分工：单步产出给紧邻步骤用（如 when 的响应给 then 断）可用 target_fixture，跨多步共享读写统一 `scenario_context`，两种风格不混用于同一状态。

### 复用既有 fixture 作 step（空壳 step）

普通 pytest fixture 无需改造成步骤，写个空壳 step 声明依赖即可让它被场景触发：

```python
@pytest.fixture(scope="session")
def admin_session(): ...          # 单测时代就在用的 fixture

@given("已用超管建立会话登录")
def _admin_logged_in(admin_session):   # 函数体空——只负责触发 fixture 求值
    pass
```

session 级 fixture 只求值一次并缓存，登录不会每场景重复跑。

### conftest 共享 step

step 是 fixture，直接写在 conftest.py 里即对该目录下所有场景可见，测试文件里零定义，适合登录、造基础数据等通用步骤。新布局里 `tests/bdd/conftest.py` 同时承担 steps 模块收编 import（`from steps.api.auth_steps import *`）；分工见 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」conftest 分层，直写通用步骤与收编 import 共存。conftest 里的 step 也占名字空间，文本起业务语义名防撞。

### 程序化生成 step（批量）

给模型字段批量造步骤时，用工厂函数 + `stacklevel` 参数把生成的 step 注入正确的模块：

```python
def generate_user_steps(fixture_name="user", stacklevel=1):
    stacklevel += 1
    @given(f"已有用户 {fixture_name}", target_fixture=fixture_name, stacklevel=stacklevel)
    def _(request):
        return request.getfixturevalue(fixture_name)

generate_user_steps("user")
generate_user_steps("second_user")
```

`stacklevel` 告诉装饰器注入到调用者的调用者模块（工厂函数场景防注入错层），配 pytest-factoryboy 自动 fixture 时尤其实用。

### 内置默认 step

`given/when/then` 各内置一条 `trace` 步骤（`Given trace` → `pytest.set_trace()` 进 pdb 调试），排障时在 feature 里临时插一行即可断点。

### 排障：场景没被执行

按顺序查：

1. `pytest --collect-only -q` 里有没有场景名？没有 →
   - runner 文件不在收集范围（`test_*.py` 前缀掉了，历史 step_defs 项目查 `*/step_defs/*.py` 配置）。
   - `scenarios()` 的相对路径不对（相对 runner 文件算，`../features/` 是不是指错了层）。
   - 场景名与 feature 里 `Scenario:` 后的文本不一致（手动绑定时）。
2. 收集到了但报 `StepDefinitionNotFoundError` →
   - 步骤文本与 step 定义不一致（string parser 是 `==` 全等，标点/空格/引号逐字对）。
   - 定义它的 steps 模块没进 `bdd/conftest.py` star-import（新工程最常见）。
   - 同文本步骤在别的 steps 模块重复定义，收编时被覆盖。
3. 收集报 import error → 同层级目录同名模块冲突（补 `__init__.py`）。

## hooks 与报告

> 写 conftest 做定制（severity 映射、跳过策略、自动留痕）或接 CI 报告时读。

### 场景/步骤级 hooks（写在 conftest.py）

| hook | 触发时机 | 典型用途 |
| --- | --- | --- |
| `pytest_bdd_before_scenario(request, feature, scenario)` | 场景执行前 | 场景级初始化、按 scenario.tags 分流 |
| `pytest_bdd_after_scenario(request, feature, scenario)` | 场景结束后（步骤失败也调） | 场景级清理/留痕 |
| `pytest_bdd_before_step(request, feature, scenario, step, step_func)` | step 函数执行前（参数求值前） | 记录步骤开始 |
| `pytest_bdd_before_step_call(..., step_func_args)` | step 参数求值后、调用前 | 审计入参 |
| `pytest_bdd_after_step(...)` | step 成功后 | 步骤级留痕 |
| `pytest_bdd_step_error(..., exception)` | step 抛异常 | 失败上下文收集 |
| `pytest_bdd_step_func_lookup_error(..., exception)` | 步骤文本找不到定义 | 缺 step 的报告化（比裸报错友好） |

- 参数里的 `feature` / `scenario` / `step` 是解析对象：`.name`、`.tags`、`.keyword`、`.line_number` 可用，按 tag/名字做逻辑不用解析 nodeid 字符串。
- 团队现状：`@smoke` → Allure severity 映射走 pytest 原生 `pytest_collection_modifyitems`（tag 已自动变 mark），需要时在 `tests/bdd/conftest.py` 加。根 conftest 已有 api/ui 路径自动打标 hook 的，两个 hook 各写各的职责不混写，打标口径见 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」marker 节：

```python
def pytest_collection_modifyitems(items):
    for item in items:
        if item.get_closest_marker("smoke"):
            item.add_marker(allure.severity(allure.severity_level.CRITICAL))
```

### tag → mark 的接管：`pytest_bdd_apply_tag`

默认实现是 tag 名 → `pytest.mark.<tag>`。conftest 里实现同名 hook 并 return True 即接管特定 tag：

```python
def pytest_bdd_apply_tag(tag, function):
    if tag == "todo":
        pytest.mark.skip(reason="Not implemented yet")(function)
        return True          # 已处理，不再走默认
    return None              # 其余 tag 走默认 mark
```

团队用法示例：feature 里标 `@todo` 的场景自动 skip（写了剧本但后端接口未就绪，CI 不红）。

### step 级自动留痕（可选，默认不做）

`pytest_bdd_before_step` / `after_step` 里可挂 `allure.attach`（步骤名、耗时）。团队默认不挂：项目 APIClient 已自动 attach 每个请求/响应报文，BDD 层再 attach 是重复留痕，需要步骤时间线时再加。

### Cucumber JSON 报告（CI 集成）

```bash
pytest --cucumberjson=reports/cucumber.json     # 别名 --cucumber-json
```

- 输出 Cucumber 标准 JSON，Scenario Outline 按行展开为多场景。
- 对接 Jenkins cucumber 报告插件或其他吃 Cucumber JSON 的平台用。
- 团队日常看 Allure，只在 CI 需要标准格式时开。

### Gherkin 终端输出

```bash
pytest -v --gherkin-terminal-reporter
```

终端按 feature/scenario 层级展示（`-v` 或 `-vv` 配合），比默认的 test 函数名可读，演示/排查「跑了哪些剧本」时用。

### conftest 放哪

- BDD 全域 hook/marker 逻辑 → `tests/bdd/conftest.py`：steps 收编 import、`scenario_context`、severity 映射都在这里，分工见 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」conftest 分层。
- 只影响单个 feature 的 hook → 该 feature 子目录 conftest（按需）。
- api/ui 目录路径自动打标 hook → 项目根 conftest（跨 api/ui 轮全量生效）。
- 全局报告类（cucumberjson 配置在 CLI/ini）不受 conftest 影响。
- session 级 fixture 只在根 conftest 定义，BDD 目录 conftest 只放 BDD 专属逻辑。
