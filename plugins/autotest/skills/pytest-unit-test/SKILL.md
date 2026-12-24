---
name: pytest-unit-test
description: "写基础设施单测（utils/infra 纯逻辑）+ pytest-cov 覆盖率集成。当用户要「给 utils 写单测 / 测纯逻辑工具 / 加覆盖率 / 配 pytest-cov / 看覆盖率」，或提到 unit_tests / pytest-cov / coverage / --cov / suite / sub_suite 时使用。"
paths:
  - "**/*.py"
---

# pytest-unit-test —— 基础设施单测 + 覆盖率

## 范围：unit_tests 与 tests/ 的分流

判定标准：能在进程内 import + 调用、不依赖真后端 → 单测。需要 HTTP / 后端 → API 测试。

| 维度 | unit_tests | tests/（API/flow） |
| --- | --- | --- |
| 被测内容 | utils 纯逻辑 / 客户端纯函数 / model 语义 | 接口 / 业务流程 / 真后端链路 |
| 进程内 import | 是 | 否 |
| 依赖后端 | 否 | 是 |
| session 级 fixture | 不触发（tests/ 外） | 触发（登录鉴权） |
| Allure 分层 | suite / sub_suite | Epic / Feature / Story |
| marker | unit | api / flow |
| 覆盖率 | 有意义（进程内） | 无意义（外进程后端） |

`unit_tests/` 覆盖三类纯逻辑：

- `utils/` 基础设施包：断言辅助 / fake / 文件工具 / 重试 / 异常类 / 上下文 / 模板渲染。
- API 客户端纯函数：结果解析 / 是否重试 / token 刷新 / 脱敏。
- 通用 model 的语义（如结果对象字段语义）。

不测项转交：接口与业务流程 → `autotest:pytest-autotest`（接口 / BDD 视图），真后端（AO/Service 联网）不进单测。

> `unit_tests/` 在 `tests/` 之外，不触发 `tests/conftest.py` 的 session 级 fixture（如登录鉴权），可独立快速跑（`pytest unit_tests/`）。
> 根 `conftest.py` 的 `env` 是懒加载：单测不请求它时，不会读取 `.env.<env>` / `.env` 与环境密钥，单测保持零环境依赖。

## 写法约定

- 文件 `test_<module>.py` 镜像被测模块（`test_fake.py` ↔ `fake.py`）。
- 单测目录无独立 conftest，需要 fixture 时用根 `conftest.py` 的 session fixtures（fake 等）。
- 多数单测自建对象即可，不依赖 fixture。
- 纯逻辑用 `assert`，异常路径用 `pytest.raises(..., match=...)`。
- Allure 分层用 `@allure.suite` + `@allure.sub_suite`，禁 Epic/Feature/Story（那是 API 测试的分层）。
- `@allure.title` 中文必填（lint P01 对 `unit_tests/` 只校验 title，id / severity 是 API 测试要求）。
- 禁 `@pytest.mark.api/flow`，可挂 `@pytest.mark.unit`。
- 永不联网：需要 HTTP 响应时构造假的（如 `httpx.Response(200, json={...})`），不发真请求。

## 三类范式模板

### 范式一：简单纯函数（函数式，无类）

```python
def test_resolve_path_dict():
    from utils.assert_utils import _resolve_path
    data = {"user": {"code": "U1"}}
    assert _resolve_path(data, "user.code") == "U1"
```

### 范式二：异常路径（pytest.raises + match）

```python
def test_get_or_raise_missing():
    ctx = SomeContext()
    with pytest.raises(SomeException) as exc:
        ctx.get_or_raise("ghost")
    assert exc.value.error_code == "CTX_001"
```

### 范式三：契约回归（独立算期望值）

> 期望值由测试侧独立算出，禁复用被测模块的私有实现（否则「代码验证自己」永远 pass，掩盖 bug）。

```python
def test_unique_int_code_length():
    fake = FakeBuilder()
    code = fake.generate_unique_int_code(int_length=8)
    # 期望值由本测试独立计算（len + isdigit），不复用 Fake 内部逻辑
    assert isinstance(code, str) and len(code) == 8 and code.isdigit()
```

## 测试工具链（强制 uv + ruff）

团队统一 uv + ruff + pytest：

- 测试命令一律 `uv run pytest unit_tests/`，测试依赖放 `[dependency-groups] dev`。
- 禁新项目用 poetry / pip / black / isort / flake8。
- 存量项目必须迁移到 uv + ruff，迁移完成前可临时 `poetry run pytest` / `pytest`，列为阻塞项，不得作为终态。
  - 迁移按 uv + ruff 落地（`uv init` → `uv add --dev ...` → `uv lock`），删掉 black / isort / flake8 配置。

## pytest-cov 覆盖率集成

只对 `unit_tests/` 开 `--cov`：API/flow 测试打的是外进程后端，coverage.py 测不到，数字会误导。

在 `pyproject.toml` 配 `[tool.coverage.*]`：`source` 指向要测的纯逻辑包、`branch = true`、`omit` 掉 tests/ 与 conftest。

```bash
# 基本用法：跑 unit_tests 并出覆盖率
uv run pytest unit_tests/ --cov --cov-report=term-missing

# HTML 报告
uv run pytest unit_tests/ --cov --cov-report=html
open htmlcov/index.html

# 设阈值门禁（按模块类型定）
uv run pytest unit_tests/ --cov --cov-fail-under=80
```

阈值参考（`fail_under`）：
- 纯逻辑工具（断言辅助/上下文/文件工具）：≥90%。
- 基础设施（API 客户端/重试）：≥80%（重试分支难全覆盖）。
- 业务 ao/models：不强制（靠 API 测试覆盖，单测只测基类逻辑）。

> `--cov` 不加进 `addopts` 常驻，只在需要覆盖率时显式传。

## 产物门

- [ ] `unit_tests/` 下有镜像被测模块的 `test_<module>.py`。
- [ ] `uv run pytest unit_tests/ --cov` 通过，覆盖率满足对应模块阈值。

## 落地方式

项目特化（被测模块清单、既有 `unit_tests/` 的组织与范式）由 agent 运行时 Grep 项目现状：已有单测目录则镜像其组织，没有则按本 skill 三范式从零起。
