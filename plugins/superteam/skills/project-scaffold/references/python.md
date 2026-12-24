# Python + FastAPI 工程标准

> 仅覆盖 FastAPI 后端栈。管「初始化用什么、钉什么版本、必配什么、工具链纪律」；编码方法论（How）归 `python:` 插件，本文件单向引用不复制。完整 pyproject 模板查 本文件「pyproject 与配套配置」节。

> 工具链强制：Python 项目统一 uv + ruff + pytest。禁新项目用 poetry / pip / black / isort / flake8；存量项目必须按 本文件「存量 black 迁移」节 迁移到 uv + ruff（可分阶段，但不得作为终态长期保留）。

## 版本基线

| 类别 | 组件 | 版本基线 |
| --- | --- | --- |
| 运行时 | Python | 3.13 |
| 包管理 | uv | 最新稳定版，`uv.lock` 进 git |
| Web | FastAPI | `>=0.115,<1` |
| ASGI server | uvicorn | `>=0.34,<1` |
| 生产 server | gunicorn（UvicornWorker） | `>=26,<27` |
| 校验/配置 | pydantic / pydantic-settings | `>=2.10,<3` / `>=2.7,<3` |
| ORM | SQLAlchemy | `>=2.0.36,<3`（typed） |
| 迁移 | Alembic | `>=1.14,<2` |
| DB 驱动 | asyncpg（异步）/ psycopg 3（同步） | `>=0.30,<1` / `>=3.2,<4` |
| HTTP 客户端 | httpx | `>=0.28,<1` |
| 重试 | tenacity | `>=9,<10` |
| 日志 | structlog | `>=26.1,<27` |
| 缓存 | redis | `>=8.1,<9` |
| 认证 | PyJWT + argon2-cffi | JWT `>=2.10,<3` / argon2 `>=23,<25` |
| Lint/格式 | ruff | 单一 pin（与 pre-commit rev 同版本） |
| 类型 | mypy | `>=2.4,<3`，strict |
| 测试 | pytest / pytest-asyncio / pytest-cov | `>=9.2,<10` / `>=1.4,<2` / `>=7.1,<8` |
| 测试增强 | respx / polyfactory / time-machine | `>=0.22,<1` / `>=3.5,<4` / `>=2.16,<3` |
| 结构/依赖门禁 | import-linter / pip-audit / deptry | `>=2.2,<3` / `>=2.7,<3` / `>=0.22,<1` |
| 提交钩子 | pre-commit | `>=4,<5` |

选型理由与「必须用/禁」全表查 本文件「依赖基线」节；新增任何第三方包先过该准入清单。

## 必配清单（硬要求）

以下七项为硬要求，逐项对表落盘：

### 包管理与项目元数据

- `pyproject.toml`：`[project]` 声明 `requires-python = ">=3.13"` 与依赖；`[dependency-groups] dev` 放开发依赖。
- `uv.lock` 进 git，CI 与镜像用 `uv sync --frozen`。
- `.python-version` 写 `3.13`（uv/pyenv 识别）。
- 禁 `requirements.txt` 与 `pyproject.toml` 双份依赖，禁 poetry/pip 作为新项目包管理。存量 poetry/pip 项目必须迁移到 uv（迁移完成前列为阻塞项，不得作为终态）。

### 工具配置（全部在 pyproject）

- 单一真相源纪律：
  - 行宽只在 `[tool.ruff] line-length` 一处定义（format 与 check 共用）。
  - Python 版本三处同值（`[project] requires-python`、`[tool.ruff] target-version`、`[tool.mypy] python_version`），升级版本时三处一起改。
  - 依赖声明只在 `[project.dependencies]` / `[dependency-groups]`，由 `uv.lock` 锁死，禁手改 lock、禁 `pip install` 改环境后不落 pyproject。
  - 测试 / 开发依赖用 dependency-groups 不进生产依赖，工具配置全部 pin 在 `[dependency-groups] dev`（CI 与本地装同一份）。
- `[tool.ruff]`：`line-length = 120`、`target-version = "py313"`；完整规则清单、per-file-ignores 与中文项目豁免以 本文件「pyproject 与配套配置」节 为准，规则按「能稳定抓真问题」选，不追求数量。
  - 注释门（必配）：ruff `D`（`[tool.ruff.lint.pydocstyle] convention = "google"`）随 `ruff check` 强制，模块 / 类 / 公开函数与方法必须有 docstring，不设保留偏离；存量缺失按 `/superteam:project-sync` 强制补齐，未补齐即不合规。
    - 中文兼容 ignore `["E501", "RUF001", "RUF002", "RUF003", "D400", "D415", "D105", "D107"]`，`__init__.py` 豁免 `D104`。
    - 测试模块 `test_*.py` 豁免 `D102`/`D103`（测试函数名即规格），`conftest.py` 与 helper 模块不豁免。
  - ANN（全量注解）不默认开：mypy strict 已覆盖类型，ANN 噪音大。
- `[tool.mypy]`：`strict = true`、`plugins = ["pydantic.mypy"]`。纪律：
  - 边界必须有类型：函数签名、公开类属性、返回类型；内部局部变量允许推断。
  - `# type: ignore` 必须带错误码（如 `# type: ignore[arg-type]`）与一行原因，禁无理由 ignore；`warn_unused_ignores` 在 ignore 失效时报警兜底。
  - 边界禁 `Any`：外部数据（JSON、第三方返回值）先用 pydantic 模型收口再进业务层。
  - 测试也进类型检查（`mypy src tests`）；确因 fixture 动态性难标注的用 pytest 插件类型或局部 ignore。
  - 第三方库缺类型优先找 `types-*` 包；`ignore_missing_imports` 只对该模块开，不开全局。
- `[tool.pytest.ini_options]`：`asyncio_mode = "auto"`、markers（unit/integration/contract）、coverage 参数。
- `[tool.importlinter]`：分层契约 `app.api → app.service → app.repository → app.models`；`models` 作为最底层谁都能引，`api` 不被任何层引。新项目第一天就加，存量项目按现状先声明再逐步收紧，不一次性声明理想态把 CI 卡死。
- `[tool.coverage.*]`：source=src，排除 migrations / tests / 启动胶水；ratchet 不下降（CI 与基线比，低于即失败，基线只增不减），追「关键路径分支覆盖 + 不下降」不追 100%；无断言的执行也计入，断言质量配合变异测试（`code-quality:quality-metrics`）；新增代码用 `diff-cover` 单独看比全局数字更有约束力。
- 禁 `setup.cfg` / `.flake8` / `mypy.ini` 散落配置，禁 black + isort + flake8 与 ruff 并存。存量 black 项目必须迁移到 ruff（迁移路径见 本文件「存量 black 迁移」节）。

### 目录骨架

```text
project/
├── pyproject.toml
├── uv.lock
├── .python-version
├── .env.example
├── .pre-commit-config.yaml
├── scripts/
│   └── check_ruff_pin.py    # rev-pin 同版本机检（pre-commit local hook 配套）
├── alembic.ini
├── Dockerfile
├── src/app/
│   ├── main.py              # create_app + lifespan + middleware
│   ├── config.py            # pydantic-settings
│   ├── api/
│   │   ├── deps.py
│   │   └── v1/
│   │       ├── __init__.py  # 汇总 router
│   │       └── health.py    # 健康检查（初始化唯一接口，无业务）
│   ├── service/
│   ├── repository/
│   ├── models/
│   │   ├── base.py          # Base + mixin
│   │   └── schemas.py       # pydantic 边界基类（业务模型由需求开发加）
│   ├── core/
│   │   ├── errors.py
│   │   └── logging.py
│   ├── clients/             # 外部 HTTP/缓存/消息适配器
│   └── db/
│       └── session.py       # engine + session factory
├── migrations/              # alembic（env.py 用 async 模板）
└── tests/
    ├── conftest.py
    ├── unit/
    └── integration/
```

初始化只落上述骨架、基础组件与 `health.py`；`service/`、`repository/`、业务模型与业务用例保持空目录（`.gitkeep`），不落 `users`/`todo` 之类示例业务代码。

### 配置与凭据

- `.env.example` 进 git（占位符），`.env` 进 `.gitignore`。
- 配置统一 `pydantic-settings` 的 `Settings`，字段带类型；密钥用 `SecretStr`。
- 生产配置从环境变量/密钥管理读，不读 `.env`。
- 禁真实凭据进 git。

### pre-commit 与 CI

- `.pre-commit-config.yaml` 只做「快」的检查（ruff、文件卫生与 rev-pin 机检钩子，清单见 本文件「pyproject 与配套配置」节 配套段）；mypy 与 pytest 放 CI，慢检查进 pre-commit 会让人绕钩子，闸门失效。
- 同构硬约束：pre-commit 的 ruff `rev` 与 `[dependency-groups] dev` 的 ruff 同一个 pin，漂移则本地绿 CI 红；`ruff-pin-sync` local hook 机检兜底，漂移即拦提交。
- 配套段原样拷贝：`.pre-commit-config.yaml` 与 `scripts/check_ruff_pin.py` 从 本文件「pyproject 与配套配置」节 配套段原样拷贝（块注释与镜像 URL 不剥不改），升级 ruff 时 pin 与 rev 同一提交一起改。
- CI 是全量基线（不能只查改动），命令与本地全量逐字一致；本地内环只跑受影响集，交付前按全量触发条件再跑，不必逐字复刻 CI 全量：
  `uv sync --frozen && uv run ruff format --check . && uv run ruff check . && uv run mypy src tests && uv run lint-imports && uv run pytest && uv run deptry . && uv run pip-audit`
- 依赖门禁跑点：`uv lock --check` 每次 CI、改 pyproject 必跑；`uv sync --frozen` 用于 CI / 镜像构建（禁现场解析版本）；`pip-audit` CI + 新增 / 升级依赖时；`deptry` CI（抓「import 了但没声明」「声明了但没用」）。

### Dockerfile 基线

完整文件：[`assets/python/Dockerfile`](../assets/python/Dockerfile)。

- `.dockerignore`：[`assets/python/.dockerignore`](../assets/python/.dockerignore)。

- 只 COPY 构建产物，多阶段；非 root；`uv sync --frozen` 保证可复现。
- 镜像源按团队环境配置（已在 `devops:docker` 统一规范），本文件不重复镜像清单。

### 测试基线

- `tests/conftest.py`：app / client / db_session fixture（见 `python:python-testing`「fixture 分层」节）。
- 测试库与开发/生产物理隔离，URL 走测试专用环境变量。
- 必配 `pytest-asyncio`（auto 模式）、`pytest-cov`；HTTP 打桩 `respx`；数据工厂 `polyfactory`；时间 `time-machine`。

## 按需清单（不强制）

- 缓存：redis（团队已有 Redis 时配）。
- 任务队列：arq / celery（确需异步重任务时）。
- 可观测：OpenTelemetry instrumentation + prometheus instrumentator（服务上线监控阶段）。
- 契约测试：schemathesis（API 契约要求严格时）。

## 对账扫描面

- 读 `pyproject.toml`、`uv.lock`、`alembic.ini`、ruff / mypy / pytest 配置与 `src/app` 目录骨架。
- 核对注释门：ruff `D` 是否已开。
- 出现 `poetry.lock`、`requirements.txt`、`setup.cfg`、`.flake8`、black 配置都是必须迁移信号。

## 冒烟验证

```bash
uv sync
uv run ruff format --check . && uv run ruff check .
uv run mypy src
uv run pytest --collect-only
uv run uvicorn app.main:app --port 8000 &
curl -fsS http://127.0.0.1:8000/health
uv run alembic upgrade head
```

通过标准：依赖安装成功、静态检查零错、测试可收集、健康接口 200、迁移可从零跑到 head。

## 专属红线

- 固定 uv + ruff，禁 poetry / pip / black / isort / flake8；存量必须迁移，不设保留偏离。
- 注释门 ruff `D` 必开，违规即 Gate2 红。
- 迁移按 本文件「存量 black 迁移」节，配置以 本文件「pyproject 与配套配置」节 为唯一真相源。

## Checklist

- [ ] Python 3.13 + uv + `uv.lock` 进 git（禁 poetry/pip 新项目，存量必须迁移）。
- [ ] pyproject 单一真相源，无散落 setup.cfg/.flake8/mypy.ini；无 black/isort/flake8 并存。
- [ ] ruff / mypy strict / pytest / import-linter / coverage 配置齐。
- [ ] 注释门齐：ruff `D` 已开（`convention = "google"` + 中文 ignore），模块 / 类 / 公开函数与方法 docstring 完整（测试模块 `test_*.py` 函数/方法豁免），`uv run ruff check .` 零错。
- [ ] 目录骨架按 api/service/repository/models/clients 落位。
- [ ] pydantic-settings 配置入口 + `.env.example` 占位符。
- [ ] pre-commit 配套段与 `check_ruff_pin.py` 原样拷贝（注释与镜像 URL 完整），rev 与 ruff pin 同版本且 `ruff-pin-sync` 在钩子清单内；CI 命令与本地 Gate 逐字一致。
- [ ] Dockerfile 多阶段、非 root、`uv sync --frozen`。
- [ ] 测试 fixture 基线齐（app/client/db_session）。
- [ ] 冒烟六项通过。

## 版本迁移

基线见本文件标准节。版本漂移按目标迁移，每项迁移单独提交，不与业务改动混在一起。

- Python 3.12 → 3.13，三处配置同改：
  - `requires-python = ">=3.13"`。
  - `ruff target-version = "py313"`。
  - `mypy python_version = "3.13"`。
  - `.python-version` 写 `3.13`。
  - Dockerfile 两阶段 `python:3.13-slim`。
  - `uv lock` 重算。
- 工具链：ruff `0.17.4`（pre-commit rev 同步）、pre-commit-hooks `v6.0.0`、mypy `2.4.1`、uv `0.13.7`。
- 测试 / 依赖目标版本：pytest `9.2`、pytest-asyncio `1.4`、pytest-cov `7.1`、polyfactory `3.5`。
  - 另有 redis `8.1`、structlog `26.1`、gunicorn `26`。
  - 逐项改 `[dependency-groups] dev` / `[project.dependencies]` 后 `uv lock`。
- 注释门（必补）：ruff `D` 未开 → 按本文件「工具配置（全部在 pyproject）」的注释门补齐。
  - `select = ["D"]` + `convention = "google"` + 中文 ignore。
  - ignore 清单：`D400` / `D415` / `D105` / `D107` / `RUF001-003`。
  - `__init__.py` 豁免 `D104`。
  - 补齐后 `uv run ruff check .` 零错。
- 冒烟：`uv sync --frozen` → `ruff format --check .` → `ruff check .`。
  - `mypy src` → `pytest`。

## 依赖基线

新增任何第三方包前对照本表；评审时逐条过「准入清单」。目标是少而稳：每个领域一个主选，避免同类工具并存。

### 按领域选型

| 领域 | 必须用 | 禁 / 替代 |
| --- | --- | --- |
| 包与项目管理 | uv | 新项目禁 poetry / pip / 无锁 requirements |
| Lint/格式化 | ruff | 新项目禁 black+isort+flake8 三件套并存 |
| 类型检查 | mypy（strict） | 禁 pyright + mypy 混用（选一个，mypy 与 pydantic 生态更顺） |
| Web 框架 | FastAPI | 禁 Flask / Django / Litestar（团队 Python 服务端统一 FastAPI） |
| 校验/配置 | pydantic v2 + pydantic-settings | 禁裸 dict 跨层、禁散读 os.environ |
| ORM/迁移 | SQLAlchemy 2.0 typed + Alembic | 禁裸 SQL 拼接、禁其他 ORM |
| DB 驱动 | psycopg 3（同步）/ asyncpg（异步） | 新项目禁 psycopg2-binary |
| HTTP 客户端 | httpx | async 路径禁 requests；禁 aiohttp/httpx 混用 |
| 重试 | tenacity | 禁手写重试循环 |
| 日志 | stdlib logging + structlog | 禁 print；禁 f-string 当日志模板；二者选一为主，不混用 |
| 缓存 | redis（含 asyncio 客户端） | 禁 pickle 做缓存序列化（RCE 面） |
| 认证/密码 | PyJWT + argon2-cffi | 禁 python-jose / passlib（维护停滞）、禁 pycrypto |
| 加密 | cryptography | 禁自实现加密、禁 ECB |
| 测试 | pytest + pytest-asyncio + pytest-cov | 禁 unittest 为主干 |
| 测试增强 | respx（HTTP mock）/ polyfactory（工厂）/ time-machine（时间冻结） | 禁 unittest.mock 满天飞、禁手写对象工厂 |
| 契约测试 | schemathesis（可选） | — |
| 结构 | import-linter | — |
| 依赖审计 | pip-audit + deptry | — |
| 可观测 | opentelemetry-instrumentation-\* + prometheus-fastapi-instrumentator（可选） | — |
| 运行时 | uvicorn（开发）/ gunicorn + UvicornWorker（生产） | 禁开发服务器直接上生产 |
| 任务队列 | arq / celery（按需） | 禁「后台线程 + 内存队列」当生产队列 |

存量 poetry / pip 项目必须迁移到 uv，迁移期可临时保留，不得作为终态。

### 新依赖准入清单（逐条过，任一不过就问用户）

1. 标准库能替代吗？能就不引（`asyncio` / `contextvars` / `dataclasses` / `zoneinfo` 常被忽略）。
2. **近 12 个月有发布吗**？无维护的包是负债。
3. **License 兼容吗**？服务端避开 GPL/AGPL（团队分发场景），MIT/Apache/BSD 优先。
4. **带 `py.typed` 吗**？没有类型标记的包会让 mypy 整段退化成 `Any`。
5. **async 路径支持吗**？async 服务里引同步库，等于每个请求阻塞一个线程。
6. **`pip-audit` 干净吗**？有未修 CVE 的包不引。
7. **传递依赖多吗**？为一个小功能拖进十几个包，升级与审计成本都转移给你。
8. **有明确退出路径吗**？封装在项目自己的 adapter 后面，未来能换。

### 版本写法

- 应用/服务：`>=x.y,<next-major`，锁在 `uv.lock`。
- 库：`>=x.y` 放宽，让下游解析。
- 禁无上限宽版本进服务（`>=x` 单独用），大版本破坏性升级会静默进来。
- 禁 `*` / `latest` / 直接引用 git 分支（除非临时排查并在 PR 里标 TODO 与回退）。

### 审查信号

- 新增依赖未见 `uv.lock` 变更 → 环境不可复现。
- `pyproject.toml` 有依赖但代码未 import、或 import 了未声明 → `deptry` 会抓，评审也看。
- 同一领域出现两个同类包（requests + httpx、black + ruff、python-jose + PyJWT）→ 要求收敛为一个。
- 依赖直接 import 散落各处，没有 adapter 隔离 → 换库时改不动。

## 存量 black 迁移

> 本迁移是强制终态：存量 black / isort / flake8 项目必须迁到 ruff；可分提交、分阶段，但不得长期停在旧工具链。迁移期间旧命令只作临时过渡，列为阻塞项。

适用：已有 `black` / `isort` / `flake8` 配置的存量 Python 项目。目标是把三套配置收口到 ruff，且不改业务代码、不制造大 diff。

### 迁移前检查

```bash
ruff --version
black --version
# 确认 ruff format 与 black 在项目配置下输出一致（先只读，不改文件）
ruff format --check . | tail -5
black --check . | tail -5
```

先记录当前基线：`git status` 干净、CI 全绿。迁移单独一个 `chore(tooling)` 提交，不与业务改动混在一起，方便回退。

### 四步迁移

#### 1. 对齐格式（不换行为）

在 `pyproject.toml` 加：

```toml
[tool.ruff]
line-length = 120          # 与现有 black line-length 相同
target-version = "py313"   # 与现有 target-version 相同

[tool.ruff.format]
quote-style = "double"     # 与 black 默认一致
```

先只启用格式：`ruff format --check .`。若与 black 输出有差异（少数边界），按 ruff 输出统一一次，单独提交。

#### 2. 接管 isort

```toml
[tool.ruff.lint]
select = ["I"]
```

`ruff check --select I --fix .` 应零 diff。确认后删 `[tool.isort]`。

#### 3. 分批开 lint 规则

不要一次全开，按下方顺序分批，每批一个提交：

1. `E,W,F`（先修未定义名/未用 import）→ `ruff check --fix .`
2. `UP,I,B,SIM,C4,PERF` → 自动修 + 人工确认
3. `S,ASYNC,BLE,DTZ,T20,G,TRY,N,RUF,PLW,PT` → 这批会有真实告警，逐条判断是修还是精确 ignore

每批：`ruff check .` 全绿后再进下一批。禁为了让规则通过而全局 `ignore`，只能 per-file-ignores 或单行 `noqa: <code>` 并写原因。

#### 4. 替换工具链

- `dependency-groups` 删 black/isort/flake8/flake8-docstrings，加 `ruff==<pin>`。
- `.pre-commit-config.yaml` 删 black/isort/flake8 钩子，换 `ruff` + `ruff-format`，`rev` 与依赖 pin 同版本。
- CI 命令换 `ruff format --check . && ruff check .`。
- 删 `.flake8` / `setup.cfg` 里的 flake8/isort 段 / `mypy.ini`（mypy 配置并入 pyproject）。
- README / AGENTS.md 的工具说明同步改。

### 中文 docstring 的 D 规则

`D`（docstring）默认开：模块 / 类 / 公开函数与方法必须有 docstring，中文放宽配置与 本文件「pyproject 与配套配置」节 一致：

- `convention = "google"`，ignore `D400` / `D415`（只认 ASCII 句点，中文「。」结尾一律误报）。
- ignore `D105` / `D107`（魔术方法与 `__init__` 说明并入类 docstring），`__init__.py` 豁免 `D104`。
- 全角标点项目另 ignore `RUF001` / `RUF002` / `RUF003`（与 D 无关，同属中文误报源）。
- 不要为了绕开误报把 `D` 全关，收紧 ignore 到具体规则，保留「缺 docstring」信号。

### 验证

```bash
uv sync
uv run ruff format --check .
uv run ruff check .
uv run mypy src tests
uv run pytest
uv run pre-commit run --all-files
```

全部与迁移前行为一致（测试结果不变、无业务 diff），只剩工具配置与必要的格式统一改动。

### 回退

迁移提交是独立的 `chore(tooling)`，回退即 `git revert <sha>`。若已删旧配置，revert 会一并恢复；若旧配置在其他提交里删的，按提交顺序 revert。不要在迁移提交里夹带业务修改，否则无法干净回退。

## pyproject 与配套配置

Python 3.13 + uv + ruff + mypy + pytest + import-linter。按项目实际改 `name` / `description` / 依赖，其余照抄。所有工具配置只此一处，禁止再建 `setup.cfg` / `.flake8` / `mypy.ini`。

完整文件：[`assets/python/pyproject.toml`](../assets/python/pyproject.toml)。

### 配套 `.pre-commit-config.yaml` 与机检脚本

配套段原样拷贝（块注释与镜像 URL 不剥不改），`scripts/check_ruff_pin.py` 随配套段落 `scripts/`。

完整文件：[`assets/python/.pre-commit-config.yaml`](../assets/python/.pre-commit-config.yaml)。

`scripts/check_ruff_pin.py`（`ruff-pin-sync` 的机检实现，只依赖标准库）：

完整文件：[`assets/python/check_ruff_pin.py`](../assets/python/check_ruff_pin.py)。

脚本受项目自身 ruff 门约束（无 print 走 `sys.exit`、模块与函数带 docstring），升级 ruff 时 pin 与 rev 同一提交一起改，机检拦漏改。

### 配套 CI 命令（与本地 Gate 逐字一致）

```bash
uv sync --frozen
uv run ruff format --check .
uv run ruff check .
uv run mypy src tests
uv run lint-imports
uv run pytest
uv run deptry .
uv run pip-audit
```

### 调整说明

- 同步 FastAPI：去掉 `sqlalchemy[asyncio]` / `asyncpg`，换 `psycopg[binary]`；`asyncio_mode` 不设。
- 库项目：`[project]` 加 `readme` / `license` / `classifiers`，`requires-python` 可放宽；依赖版本用兼容范围。
- ruff 版本升级：`dependency-groups` 与 pre-commit `rev` 同一提交一起改（`ruff-pin-sync` 机检拦漏改），跑全量确认零 diff。
