---
description: "项目安全审查入口（手动触发）。主会话当审查负责人：确定范围与重点 → 读项目上下文与安全约定 → 盘点攻击面（框架/入口/认证/数据/外部调用/上传/配置/依赖/CI）→ 按 secure-coding 攻击面清单逐面取证 → 可选跑 gitleaks/semgrep/trivy/npm audit/pip-audit（缺失记 SKIP）→ 汇总分级发现（file:line + 证据 + 修复建议）与覆盖声明 → 落报告。不跑攻击性渗透、不改代码。当用户要「审查项目安全、安全审计、上线前安全检查、依赖漏洞、配置基线、密钥泄漏、权限模型检查」时使用。"
argument-hint: "<审查范围，如：src/api；可省略，默认全仓>"
allowed-tools: Agent, Skill, Read, Write, Glob, Grep, Bash, TodoWrite, AskUserQuestion
---

# /security:audit —— 项目安全审查

> 本命令跑在主会话：你当审查负责人，静态审查由只读的 `security:auditor` 在独立会话执行；你负责定范围、给上下文、收发现、去重定级、写报告。只审查，不攻击、不改码。

**进度跟踪**：开工先用 TodoWrite 按下方各步建任务清单，进入某步置 in_progress、完成即置 completed，让用户全程看得到进度。

**交互约定**：范围与排除项不确定先问清再跑；收尾必给「下一步精确命令」（按发现分级指路：修复归 `security:secure-coding`、运行时证明归 `security:verifier`，可直接粘贴 + 一行理由）。

## 定位与边界

- 做：对项目做静态安全审查，覆盖攻击面盘点、认证授权、输入/输出、上传、SSRF/CSRF、密钥与配置、依赖供应链、加密与日志、安全头/Cookie、CI/CD 与基础设施配置。
- 不做：主动扫描/受控利用/内网（归 `/security:pentest`）；写修复代码；例行验收/越权抽查（归 `security:verifier`）；合规审计（GDPR/等保）。
- 只读：不改代码/配置；需要运行时证明的标 `needs-runtime`，交 verifier/pentester。
- 覆盖声明：审了什么、没审什么必须写清；「没扫到」不是「没有」。

## 第 0 步：范围与上下文

1. 解析 `$ARGUMENTS`（自由文本，不解析开关）：审查路径/模块、重点面、报告位置。范围说不清或存在多种合理范围 → AskUserQuestion 问一次；重点面默认全量攻击面，用户点名就聚焦；报告默认落 `.claude/reports/security/audit-<YYYYMMDD>/REPORT.md`，用户指定了别的位置再改。
2. 读项目上下文：`AGENTS.md` / `MEMORY.md`、依赖清单与 CI 配置。
3. 明确排除项：生成代码、vendor/node_modules、构建产物、测试夹具里的假凭据；不确定就问用户。
4. 建工作区 `.claude/reports/security/audit-<YYYYMMDD>/` + `.claude/reports/.gitignore`（`*` + `!.gitignore`），报告含敏感发现，默认不入库。

## 第 1 步：加载方法论（MANDATORY）

用 Skill 工具加载：

- `security:secure-coding`：攻击面防御清单（逐面核对依据）。
- finding 证据纪律：每条发现标注状态（confirmed / suspected / refuted / shadow / needs-runtime / inconclusive），并写清覆盖声明。

不凭记忆审；未加载不产出结论。

## 第 2 步：攻击面盘点

按项目实际栈识别：

- 入口：HTTP Controller/Route、RPC、消息消费者、定时任务、CLI、Webhook。
- 认证授权：登录/JWT/OAuth/Session、权限注解/中间件、角色与数据范围、IDOR 风险点。
- 输入输出：参数绑定/校验、SQL/ORM 拼接、模板/前端渲染、日志与错误输出。
- 外部调用：HTTP client、SSRF 目标、回调、第三方 SDK。
- 文件与数据：上传/下载、导入导出、临时文件、敏感数据字段。
- 配置与密钥：`.env` / `project.local.yaml` / 配置文件 / 默认口令 / 调试开关 / 密钥硬编码。
- 依赖与供应链：依赖清单、锁文件、已知漏洞、来源与版本 pin。
- CI/CD 与基础设施：流水线权限、密钥注入、容器/编排配置、暴露端口、TLS。

## 第 3 步：派 `security:auditor` 取证

任务书自包含：审查路径/模块、重点面、项目上下文路径、排除项、期望产出（按 auditor 的输出格式返回，不落盘）。默认一个 auditor 覆盖全量；模块多且互不依赖时可并行 ≤3 个（按模块拆分，读集不相交）。

要求 auditor：

- 每条发现带 `file:line` + 违规片段 + 判定依据 + 状态 + 改法两档；
- 单一响应/静态迹象先排除误报（框架已兜底/测试代码/不可达路径）再定论；
- 需要运行时证明的标 `needs-runtime`，不假装已验证；
- 覆盖不完整显式报「仅覆盖 X，无法对整体下结论」。

## 第 4 步：可选扫描器（缺失记 SKIP）

按项目栈与可用性逐项跑，结果逐条甄别真假，不直接抄报告：

- 密钥：`gitleaks detect --no-banner`（或 `gitleaks dir .`）。
- SAST：`semgrep --config auto`（按语言/规则集）。
- 依赖/容器：`trivy fs .` / `trivy image <image>`；生态原生 `npm audit` / `pip-audit` / `mvn dependency-check:check`。
- 工具缺失 → 记 `SKIP(未验: 工具缺失)`，不静默跳过、不伪造结果；安装方向：gitleaks / semgrep / trivy 按各自官方文档安装。

## 第 5 步：汇总与报告

**对用户怎么说**：先说结论（有没有必须马上处理的风险、整体能不能上线），再给最严重的几条与证据位置，再说覆盖不到的地方，最后给下一步；用户可见文本不出现内部代号（规则 ID、脚本名、内部枚举），评审结论先翻成人话（可以上线 / 修完再上线 / 现在不能上线；必须修 / 继续前修 / 可以后修），报告文件里可以保留原值。

1. 去重、按严重度排序：critical（RCE/认证绕过/批量数据泄漏）/ important（越权/注入可达/敏感 key）/ suggestion（安全头/配置/低危信息泄漏）。
2. 每条发现：标题 + 位置（file:line）+ 证据 + 影响 + 状态 + 改法（短平快 + 根治）+ 参考（CWE/OWASP）。
3. 单列「需要运行时验证」与覆盖缺口。
4. 报告结构，先写 3–5 行人话摘要：第一句用结果语言说能不能上线、先处理什么，再给最高风险 3 条与建议下一步。
   摘要里不写 approve / request_changes / block、critical / important / suggestion。
5. 摘要之后按顺序写：范围与覆盖 → 发现总览（数量/状态计数）→ 分级发现 → 需要运行时验证的项 → 覆盖缺口 → 结论（技术结论字段可保留 approve/request_changes/block）+ 置信度。
6. 落盘：默认 `.claude/reports/security/audit-<YYYYMMDD>/REPORT.md`，用户指定了其他位置则用指定路径；汇总给用户：报告路径、按严重度计数、最严重 3 条（人话描述）、覆盖缺口、是否建议 `/security:pentest` 做运行时验证。

## 红线

- 不跑攻击性命令、不做利用、不修改代码/配置。
- 不把真实凭据/密钥写进报告或 git；只写占位符与「存在/入库风险」结论。
- 不把静态迹象写成已确认漏洞；`needs-runtime` 不冒充已验证。
- 不做合规审计；未授权目标不碰。
