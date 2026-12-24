---
name: python-coding-style
description: "Python FastAPI 后端编码方法论。当用户要「写 Python 后端、实现 FastAPI 接口、Python 代码怎么写、FastAPI 项目结构、分层怎么放、分批编码、每批 Gate」或提到 Python 服务端编码时使用。"
user-invocable: false
paths:
  - "**/*.py"
---

# python-coding-style —— Python 后端编码方法论

## 开工前：确认项目形态

先 Grep 项目现状，项目现状是唯一真相：

```bash
grep -E "fastapi|uvicorn|starlette" pyproject.toml uv.lock poetry.lock 2>/dev/null
ls src app 2>/dev/null
test -f alembic.ini && echo "alembic"
```

按结果分支：

- FastAPI / Starlette 同构 → 按落位口径写。
- 已有明确分层（命名不同也算）→ 按项目现状，不按本方法论改结构。
- 非 FastAPI（Django / Flask 等）→ 按项目既有约定，如实标「当前栈不在 python 插件覆盖范围」，不硬套模板。

完成判据：确认了框架与现有分层，产出未套用假设模板。

落位、目录或分层边界不确定时，必读 [`references/fastapi-layout.md`](references/fastapi-layout.md)。仅在既有层内写业务函数不加载。

兜底：

- 项目有 AGENTS.md / `.claude/rules/` → 按项目实例化 Gate 命令、分层目录名、既有异常基类，门禁判定以项目 rules 为准。
- 上述约定缺失 → 按本方法论执行，不凭记忆、不阻塞。
- 新增代码跟随现有目录与命名，不借机重构，确需偏离先在方案里说明。
- 配置 / 依赖类事实查项目现状确认，不凭记忆推测。

## 分批编码 + 每批 Gate

按可独立验证的最小批次写，不一次写完整个 story。

| 批次 | 典型内容 | 批次 Gate |
| --- | --- | --- |
| 边界层 | pydantic 请求/响应模型、路由签名、错误映射 | lint + 契约自查 |
| 业务层 | service 函数、领域规则、状态流转 | lint + 单测（核心逻辑 test-first） |
| 数据层 | repository、模型、迁移 | lint + 条件·迁移（`alembic check`） |
| 外部集成 | HTTP/缓存/消息客户端 | lint + 单测（respx 打桩） |
| 胶水 | 依赖注入装配、启动配置 | lint |

按改动定位首个批次：路由与模型 → 边界层。业务规则 → 业务层。表结构 → 数据层。外部调用 → 外部集成。装配 → 胶水。

边界层接口契约（请求/响应模型、错误映射）见 `python:python-api-design`。

完成判据：本批 Gate 全绿再进下一批，红了当场修，不攒到最后。

核心业务逻辑按 `tdd:tdd` test-first：先失败测试 → 最小实现 → 重构。纯 CRUD / 胶水可 code-first，但必须补测试证据。

### 性能影响评估（每批必做）

性能不是「热点才管」的可选项。每批改动回答三问并留结论，不允许「没想过」：

1. 放大效应：这段代码在请求路径 / 循环体内 / 每请求执行吗？调用频次 × 单次成本会被放大多少？
2. 规模效应：处理的数据量（行数 / 条数 / 字节）会随业务增长吗？有无全量加载、无界集合、缺分页、缺索引？
3. 重复与远程成本：有无循环内 IO / 远程调用、重复计算、重复序列化、可复用结果没复用、await 串行化本可并发？

结论三态写进本批输出：`性能影响：无（理由） / 有（已按 X 处理） / 待确认（原因 + 待测点）`。

- 判定为「有」→ 数据访问面加载 `python:python-data-access`，并发面加载 `python:python-async-runtime`。
- 批内无法定论 → 列入待确认点，交付时给验证方式，不得默认无影响。
- 待确认点的接口负载压测见 `performance:performance-testing`。
- profiling / 内存取证类见 `python:python-performance-profiling`。
- 评估必做不等于微优化必做：非热点不做过度优化，可读性优先。
- 「不做」是评估后的结论，不是跳过评估的理由。

## 编码纪律

- 类型是门禁：公开函数签名、类属性、边界返回值先定类型，`mypy --strict` 通过。
- 边界模型化：外部数据（body / query / 环境变量 / 消息 / 第三方返回）先过 pydantic。
- 禁裸 dict 跨层：dict 进 service 后字段名无任何保证。
- 依赖方向单向：api → service → repository → models；Python 没有包可见性，靠 `import-linter` 强制（命令 `lint-imports`），契约按项目配置落。
- 显式胜隐式：禁 `**kwargs` 透传业务参数、禁全局可变状态、禁 import 副作用初始化。
- 可变默认参数用 `None` 哨兵或 `default_factory`，不用可变对象做默认值。
- 时间统一 timezone-aware，禁 naive `datetime`。

## 业务层写法

- service 收业务规则，不直接碰 HTTP 对象（`Request` / `Response` 不进 service）。
- repository 收 SQL / ORM，返回 pydantic 模型或明确的领域对象，不返回会话外的惰性对象（避免 `DetachedInstanceError`）。
- 函数短、参数少：超过 5 个参数用 pydantic 模型或 dataclass 聚合，不用位置参数硬堆。
- 异常有语义：业务失败抛带错误码的项目自定义异常，不返回 `None` / 裸 `False`。
- 纯函数优先：能写成纯函数的不挂到类上，需要状态才用类。
- 不吞异常：`except Exception: pass` 是红线，吞掉后故障会延迟到下个不相关位置才暴露。
- 捕获后必须处理：加日志再抛，或收窄到具体异常类型。

## 注释与 docstring（需求追踪）

- 公开函数 / 类写 docstring，ruff `D` 随 `ruff check` 跑，模块 / 类 / 公开函数与方法必须有。
- docstring 一句话说明「做什么 + 边界」，不写实现细节，也不逐项复述签名；参数显然时不写 Args 段。
- 模块 docstring 写职责与依赖方向，不写移植来源、批次号、评审轮次。
- 中文注释与编码按项目 ruff 与工具链配置处理（文件 UTF-8）。
- 非显然业务规则 / 取舍处，注释或 docstring 写「内容 + 完整需求 ID」尾注。
- 需求 ID 写全带域前缀，不写裸 `AC5` / `§4.1`，不写 URL / 链接。
- 禁「二轮 / 拍板 / 待确认」过程语言。
- 测试文件同样适用：用例 docstring 写对应 AC 与失败锚点（这条断言红了说明什么回归），不复述用例名或操作步骤；写法见 `python:python-testing`。

示例：

```python
"""未读不可删：先读后删，未读副本删除拒绝（NOTIF-INV11）。"""
```
