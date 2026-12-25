# autotest

自动化测试：pytest 接口 / UI 自动化、测试设计、变异门与覆盖率补测闭环。工具链强制 uv + ruff + pytest。

## 安装

```bash
claude plugin install autotest@superone-plugins --scope project
```

## 入口

```text
/autotest:gaps
```

按覆盖率与 AC 缺口编排补测：采集覆盖率 → 分层归因 → 落码 → 跑门与验收。

## 能力

- **pytest 接口测试**：`pytest-autotest`（接口、BDD 剧本、UI 自动化、多环境、架构审查）与 `pytest-unit-test`。
- **Playwright UI 自动化**：场景设计、字段契约三方一致性、工程结构、选器与 web-first 断言。
- **补测闭环**：`autotest-loop` 与 `nexusops-autotest-loop-cli`（`status` / `next` / `round` / `diff`）。
- **测试设计**：`test-design`（六节结构、结果锚点、AC 样例变异门）。
- **hooks**：PostToolUse / Stop lint 与测试结果摘要；规则由预设仓维护，`nexusops-plugins list` 查看。

## 依赖

团队 CLI 命令：`nexusops-autotest-loop-cli`（`npm i -g @nexusops/plugins-autotest-loop`）、`nexusops-autotest`。
