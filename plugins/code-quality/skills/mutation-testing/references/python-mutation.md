# Python 源码变异

## 工具选型

| 工具 | 版本基线 | 适合 |
| --- | --- | --- |
| mutmut | 3.10.0，Python >= 3.10 | 本地、单包、快速反馈 |
| cosmic-ray | 8.9.0，Python >= 3.9 | CI、分布式、完整报告 |
| 自有 mutator | 已装 | 已统一 `.metrics` 门禁、跨栈快照 |

## mutmut

```bash
uv add --dev mutmut
uv run mutmut run --paths-to-mutate <package>
uv run mutmut results
uv run mutmut show <id>
```

- 配置放 `pyproject.toml` 的 `[tool.mutmut]`。
- 先只圈生产包；不要圈 `tests/`。
- 结果按项目目录缓存；CI 用干净工作区。

## cosmic-ray

```bash
uv add --dev cosmic-ray
cosmic-ray init cr.toml --baseline "uv run pytest -q"
cosmic-ray exec cr.toml cr.sqlite
cr-report cr.sqlite
cr-html cr.sqlite > cr.html
```

- `cr.toml` 只写生产模块；测试用 `--baseline` 指定。
- session SQLite 与 HTML 报告存 CI artifact，不入库。

## 自有 mutator

```bash
~/.nexusops/tools/mutator/mutator --no-coverage --mutate-all \
  --test-command "uv run pytest -q" \
  <package>
```

- 测试命令显式指 `uv run pytest`，避免 mutator 用错 venv。
- 输出 `.metrics/mutate/*.edn`，可进 `nexusops-insight metrics gate --mutation`。

## 边界

- 不对测试代码做源码变异；测试有效性走 AC 样例变异。
- 纯胶水、CLI 参数解析、配置读取优先排除；核心业务逻辑才跑。
- 版本用 `uv.lock` 锁；不临时 `pip install`。
