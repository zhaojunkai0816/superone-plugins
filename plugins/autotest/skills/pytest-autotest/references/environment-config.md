# 多环境配置与切换（硬约束）

> 条件性规则：项目只有一套本地环境时可只留 `Env` 字段默认值；出现第二套被测环境时按本篇落 `.env.<env>`。

## 载体分工

| 载体 | 放什么 | 禁止 |
| --- | --- | --- |
| `utils/env.py`（进 git） | `Env` 模型：字段 / 类型 / 默认值 / 字段校验 | 密钥、环境专属地址 |
| `.env.<env>`（gitignore，如 `.env.local` / `.env.dev`） | 某环境配置：`base_url` / `web_base_url` / `timeout_seconds` / `protected` / 凭据 | 入库、团队共享、唯一真相源 |
| `.env`（gitignore，可选） | 多环境共用底稿 | 唯一真相源 |
| `.env.example`（进 git） | 键清单 + 占位值 + 注释（复制为 `.env.<env>`） | 真实值 |
| `data/*.json`（进 git，按需） | 结构化非密测试数据：账号角色表、基线 ID、场景数据集（pydantic 校验） | 凭据、地址、接口契约 |
| `generated/`（进 git，生成物） | 接口路径常量 + 请求/响应模型（OpenAPI 生成） | 手改 |

判据：换环境必须变或敏感 → `.env.<env>` 本机文件 / CI 注入；字段与默认值 → `utils/env.py`；跨用例复用的结构化数据 → `data/*.json`；接口路径与模型 → OpenAPI 生成物，不进配置。同一个值只在一个载体出现。

## 环境选择与优先级

- 环境身份用项目统一的环境变量（`TEST_ENV` 或带前缀如 `AUTOTEST_ENV`）；`pytest --env <name>` 在会话启动时写入该变量，运行期不再切换。
- 优先级（高 → 低）：init kwargs > 进程环境 > `.env.<env>` > `.env` > `Env` 字段默认值。
- 缺 `.env.<env>` 且无显式 `base_url`（本地与未知环境同样）→ `ConfigError` / exit 2 并提示可用环境文件，不静默回退。
- 环境名小写、无别名（`test` 与 `testing` 并存即事故）。
- 新增环境 = 复制 `.env.example` 为 `.env.<env>`（如 `.env.dev`）+ CI 注入密钥，不改代码。
- 禁在用例 / Service / AO / page object 里散落读 `os.getenv` 取地址、账号、租户、DSN，统一从 `env` fixture 取。
- 懒加载：`env` fixture 只在被依赖时加载；`pytest unit_tests/` 不读 `.env.<env>` / `.env` / 环境变量密钥。

## Env 模型

`utils/env.py` 唯一读取入口（pydantic-settings，env 前缀隔离），模型即字段表与校验器。按项目需要的 section 裁剪字段：

| 分组 | 字段示例 | 对应环境变量 |
| --- | --- | --- |
| 环境 | `name` / `protected` | `AUTOTEST_ENV` / `AUTOTEST_PROTECTED` |
| http | `base_url` / `timeout_seconds` / `verify_tls` | `AUTOTEST_BASE_URL` / `AUTOTEST_TIMEOUT_SECONDS` / `AUTOTEST_VERIFY_TLS` |
| web | `web_base_url` | `AUTOTEST_WEB_BASE_URL` |
| db | `db_host` / `db_port` / `db_user` / `db_password` / `db_name` | `AUTOTEST_DB_*` |
| auth | `admin_user` / `admin_pass`（或按角色拆字段） | `AUTOTEST_ADMIN_USER` / `AUTOTEST_ADMIN_PASS` |
| limits | `max_parallel` / `request_rate_per_second` | `AUTOTEST_MAX_PARALLEL` 等 |

- 标量用独立字段（类型校验 + 默认值）；字典 / 列表用 JSON 环境变量（pydantic-settings 自动解析）；分组嵌套用 `env_nested_delimiter="__"`。
- 凭据字段用 `SecretStr`，日志与报告只打印脱敏形态。
- 必需字段不给默认值（缺失即校验失败）；本地可开箱的字段才写默认值。
- 完整模板：[`assets/env.py`](../assets/env.py)（复制到项目 `utils/env.py`，按项目前缀与字段裁剪）。

```dotenv
# .env.local（gitignore；按环境复制为 .env.<env>，如 .env.dev / .env.test）
AUTOTEST_BASE_URL=http://localhost:8080
AUTOTEST_WEB_BASE_URL=http://localhost:8000
AUTOTEST_TIMEOUT_SECONDS=10
AUTOTEST_CAPABILITIES={"write_ops": true, "db_assertions": true, "e2e": true}
AUTOTEST_ADMIN_USER=
AUTOTEST_ADMIN_PASS=
AUTOTEST_DB_HOST=localhost
AUTOTEST_DB_PORT=5432
AUTOTEST_DB_USER=
AUTOTEST_DB_PASSWORD=
AUTOTEST_DB_NAME=
```

- `.env.example` 进 git（占位值 + 注释），`.env` 与 `.env.*`（`.env.example` 除外）进 `.gitignore`；文档只写占位符。
- `.env.<env>` 命名与前端 `.env.<mode>` 一致（`.env.local` / `.env.dev` / `.env.test`）；环境文件整份不进 git，同环境共用值走 CI 变量或团队约定的密钥库。
- 禁用 `${VAR}` 插值语法：值本身是环境变量，缺变量由 `Env` 校验或 `Optional` 语义显式表达。
- 凭据只放 `.env.<env>` / `.env`（gitignore）或 CI 密钥库，不进 `data/*.json` 与任何入库文件。

## 结构化数据（`data/*.json`）

- 账号角色表、基线 ID、场景数据集这类「结构化、非密、跨用例复用」的数据放 `data/*.json`，加载时过 pydantic 模型校验（见 [dev-workflow.md](dev-workflow.md)「数据与工厂」）。
- 凭据不进 JSON：角色表只存环境变量键名或角色名，取值由 loader 从 `os.environ` / `Env` 合并。
- 生成或脚本维护的数据统一 `json.dump(..., ensure_ascii=False, indent=2, sort_keys=True)`，重生成 diff 稳定。

```json
{
  "default_role": "admin",
  "roles": {
    "admin": {"username_env": "AUTOTEST_ADMIN_USER", "password_env": "AUTOTEST_ADMIN_PASS"},
    "member": {"username_env": "AUTOTEST_MEMBER_USER", "password_env": "AUTOTEST_MEMBER_PASS"}
  }
}
```

- 消费方式：fixture 读 JSON + 环境变量组装 `Account` 对象，暴露 `account("role")`；用例不写死账号密码。
- 状态型用例（锁定 / 限流 / 多会话 / 审批流）必须使用独立账号与独立数据前缀；在共享 admin 上跑状态型用例 = 禁止。
- 无隔离账号池或数据域时，设计阶段标 `gap`，不用 skip 冒充覆盖；skip 用例单列，不计入覆盖。
- 基线数据（只读用例依赖的存量 ID）放 `data/baseline.json` 或 `Env` 字段，禁散落魔法值。
- 跨环境禁止共享数据库、租户、账号、登录态，`storageState` 按环境分文件。

## 测试覆盖不设环境开关

写操作、DB 断言、页面 E2E 都是正常测试覆盖范围，常开：

- 不设 `capabilities` 配置、不挂 `@pytest.mark.requires(...)` 标记、不按环境自动 skip 用例：skip 会把未覆盖伪装成绿，环境差异只影响配置值（地址 / 凭据 / 超时），不改变「跑哪些用例」。
- 环境缺前置条件（凭据未配、DB 未起或口令缺失、前端 / 浏览器不可用）→ 对应 fixture 直接失败并提示缺失项与配置指引，不用 `pytest.skip` 掩盖。
- 受保护环境（如 prod）靠 `protected: true` 启动门禁与显式选择只读子集（如 `-m smoke`）控制，不靠能力开关批量 skip 测试面。

## conftest 装配与 fixtures

```python
# conftest.py（项目根）
import os

import pytest

from utils.env import ConfigError, Env, get_env


def pytest_addoption(parser):
    """注册 --env 选项（覆盖 TEST_ENV / AUTOTEST_ENV）。"""
    parser.addoption("--env", action="store", default=None, help="被测环境名（.env.<name>，默认 local）")


@pytest.fixture(scope="session", autouse=True)
def setup_environment(request) -> None:
    """--env 注入环境变量；配置在 env fixture 首次使用时加载。"""
    cli_env = request.config.getoption("--env")
    if cli_env:
        os.environ["TEST_ENV"] = str(cli_env).strip().lower()


@pytest.fixture(scope="session")
def env() -> Env:
    """加载并缓存当前环境配置；配置错误或受保护环境未授权直接 exit 2。"""
    try:
        value = get_env()
    except ConfigError as exc:
        pytest.exit(str(exc), returncode=2)
    if value.protected and os.getenv("ALLOW_PROTECTED_ENV") != "1":
        pytest.exit(f"受保护环境 {value.name!r} 默认拒跑：显式设置 ALLOW_PROTECTED_ENV=1 才启动", returncode=2)
    return value


@pytest.fixture(scope="session")
def base_url(env: Env) -> str:
    """当前环境的 API 根地址（派生自 env，禁裸读环境变量）。"""
    return env.base_url

```

- 懒加载：`env` 只在首个依赖它的用例出现时加载，`pytest unit_tests/` 不碰多环境配置、不需要密钥。
- `base_url` 只从 `env.base_url` 派生，禁再裸读 `os.getenv(...)`（双真相源）。
- 会话启动时打一行脱敏 resolved env 配置（环境名 / base_url，凭据打码），CI 日志可归因。
- 路径打标走 `pytest_collection_modifyitems`，不塞进 `env` fixture；用例集合不由环境开关裁剪。
- 项目已用 `pytest-base-url` / `pytest-env` 等插件时按项目现状接入同一份 `Env`，不双写两套环境来源。

## 受保护环境安全护栏

- `Env.protected: true` 的环境（典型 `prod`）默认拒跑，`ALLOW_PROTECTED_ENV=1` 显式授权才启动。
- 授权后只跑显式选定的只读 / 冒烟子集（如 `uv run pytest -m smoke`），写操作用例不选入命令，不靠用例自动 skip。
- 受保护环境配置要求：DB 连接只读、专用只读账号、不跑页面 E2E。
- CI：受保护环境 job 必须人工审批，普通 PR 只跑 test 环境。
- UI / E2E：受保护环境禁跑会写入真实业务数据的页面 E2E，只读冒烟可跑。

## 报告标识

- Allure 报告写 `environment.properties`：`TEST_ENV` / `API_BASE_URL` / `WEB_BASE_URL` / `CAPABILITIES` / `GIT_BRANCH` / `GIT_COMMIT`（写法见 [allure-rules.md](allure-rules.md) 规则七）。
- 一份报告对应一个环境，跨环境聚合按 `TEST_ENV` 分组 / 过滤，禁把不同环境结果合成一个通过率。
- 覆盖率台账 `--label` 带环境名（如 `test-api-r12`），不同环境数据不混比。

## CI 跑法

- 一个环境一个 job，环境名由 job 注入（`TEST_ENV` / `AUTOTEST_ENV`），密钥从 CI 密钥库注入（键与 `.env.example` 一致）。
- 普通 PR 只跑 test，合并后跑 test 全量。
- 受保护环境人工触发 + 审批。
- CI 不放本机 `.env.<env>`；环境名与密钥由 CI 密钥库 / 变量注入（键与 `.env.example` 一致）。
- `--env` 只用于本地显式切环境，CI 用环境变量。
- 跨环境结果不合并判定，失败按环境分别归因，禁拿 test 绿推断 prod 可用。

## 从 YAML 配置迁移

1. 把 `environments.yaml` 各环境的字段拆成扁平 env 键，落 `.env.<env>`（如 `.env.local` / `.env.test`）；把 `defaults` 写进 `Env` 字段默认值。
2. 端点路径树改成 OpenAPI 生成物（`generated/endpoints.py`），从配置里删除；模型改成 `generated/schema.py`。
3. 凭据从原 YAML 的 `${VAR}` 引用改成 `.env.<env>` / CI 环境变量，键名与 `.env.example` 对齐。
4. 删 `utils/env_config.py` / `load_env_file`、`pyyaml` / `python-dotenv` 依赖；`conftest.py` 的 `env_config` fixture 改名 `env`，地址 / 账号 / DB 全部从 `env` 派生。
5. 结构化数据（账号池角色表、基线 ID）迁到 `data/*.json` 并加 pydantic 校验。
6. 单测覆盖优先级（进程环境 > `.env.<env>` > `.env` > 默认）、缺环境文件 fail fast、凭据缺失失败语义。

## UI / E2E 环境差异

pytest-playwright 与 JS Playwright 共用本节的语义，差异集中在 web 字段与登录态。

### web 字段

| 字段 / 变量 | 含义 | 说明 |
| --- | --- | --- |
| `web_base_url` / `AUTOTEST_WEB_BASE_URL` | 被测前端地址 | 用例相对路径的根 |
| `api_base_url` / `AUTOTEST_WEB_API_BASE_URL` | 数据准备的接口地址 | 可能同域或独立网关 |
| 账号池（`data/accounts.json`） | 各角色账号引用 | 管理员 / 普通用户 / 只读用户；密码从 `.env` 或 CI 取 |
| storageState 路径 | 登录态文件 | 按环境分目录，不跨环境复用 |
| `e2e` 超时字段 | action / navigation 超时 | 按环境调，不写死在用例 |

- 地址一律环境注入：`page.goto('/orders')` 相对路径，禁在用例/PO/配置默认值里写域名或 IP。
- 环境差异不写 `if env == 'prod'` 分支；受保护环境靠 `protected` 启动门禁 + 显式选择只读用例子集（如 `-m smoke`），不靠能力开关 skip。

### 账号池与登录态

- 账号按角色分：用例只声明需要什么角色，账号从账号池 + 环境变量取，不在用例里写账号密码。
- 凭据只放 `.env`（gitignore）或 CI 密钥，文档与仓库一律占位符。
- storageState 按环境 + 角色分文件：`tests/e2e/.auth/<env>/<role>.json`，gitignore，切换环境重新 setup。
- 不跨环境复用：token 域不同，复用会 401 或串数据。
- 登录 setup 幂等：每次运行重建登录态，失效检测失败时给出明确错误，不静默降级成匿名。

### 受保护环境补充

- `protected: true` 的环境（生产/准生产）只读冒烟允许，禁跑写真实业务数据的 E2E；用显式选择的只读子集控制，不靠自动 skip。
- 读操作验证用专用只读账号，禁用管理员账号跑写流程「跑完再删」，删除失败就是生产脏数据。
- 视觉回归在受保护环境只跑稳定只读页，且截图产物不落业务数据。

### 报告与产物按环境隔离

- 报告/trace/screenshot 路径带环境维度（`reports/<env>/`、`logs/e2e/<env>/`），避免本地调试产物与 CI 环境产物混放。
- CI 按环境独立 job / 独立 artifact，不把预发产物当生产证据。
- 受保护环境的报告上传前检查是否含账号、token、用户数据截图。

### 运行命令（形态按项目现状）

```bash
# JS Playwright：环境经 env 文件注入
E2E_ENV=staging pnpm exec playwright test
# pytest-playwright：环境经 Env 解析
AUTOTEST_ENV=staging uv run pytest tests/ -m ui
```

- 命令形态与项目特化以项目真实门禁记录为准（未定义按通用形态执行）。
- 多环境切换只换 `.env.<env>` / 环境变量，不改用例代码。

### UI Checklist

- [ ] baseURL / api_base_url 来自 `Env`，用例无写死域名。
- [ ] 账号按角色池化，凭据只在 `.env` / CI，仓库无明文。
- [ ] storageState 按环境 + 角色分文件，不跨环境复用，setup 幂等。
- [ ] 受保护环境只读/禁写，报告产物按环境隔离且不含敏感数据。

## Checklist（接入多环境时）

- [ ] 载体分工干净：`utils/env.py` 放模型与默认值、`.env.<env>`（gitignore）放该环境配置与凭据、`.env.example` 占位值进 git、`.env*` 进 `.gitignore`，无明文密钥落盘，配置里无端点路径树。
- [ ] 优先级 `进程环境 > .env.<env> > .env > 默认值` 有单测钉住；选择优先级 `--env` > 环境变量 > `local`。
- [ ] 必需凭据 / DB 口令缺失时对应 fixture 直接失败并提示缺失项（不 skip）；缺环境文件、受保护未授权、字段校验失败均 exit 2。
- [ ] `utils/env.py` 单点加载、conftest 只做 fixture 装配，`base_url` / 账号 / 数据域 / DB 全部从 `env` 派生，无散落 `os.getenv`。
- [ ] 写操作 / DB 断言 / E2E 常开覆盖，无 `capabilities` 开关与 `requires` 标记，无散落环境分支。
- [ ] 造数带 `data.prefix` 且清理只清本前缀，账号按角色取、存量 ID 走基线数据，跨环境不共享账号 / 登录态。
- [ ] 受保护环境只读 DB、`protected: true`、`ALLOW_PROTECTED_ENV=1` 才启动、CI 人工审批，运行子集显式选择。
- [ ] Allure 报告带环境标识（`TEST_ENV` / `API_BASE_URL`），覆盖率 label 带环境名。
- [ ] `TEST_ENV=test uv run pytest -m smoke` 与 `--env test` 都选对配置，未知环境确实 exit 2，`pytest unit_tests/` 不需要环境密钥。
