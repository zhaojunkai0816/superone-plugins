# security

安全插件：安全方法论 skill + 授权渗透/红队演练执行入口与 agent。

secure-coding 素材源自 CodeBuddy 官方外部市场 `backend-api-security` 的 backend-security-coder agent 改造——能力清单展开为可对照执行的攻击面防御清单与判例；frontend-anti-tamper 锚定 disable-devtool 类通用方案泛化（不针对任何具体站点）；pentest-techniques 为纯方法论，red-pentest 为全链路红队化渗透演练的固定流程编排（仅限已书面授权目标）。

## skills：防御与反调试

- `skills/secure-coding/`（`user-invocable: false`，写敏感代码时 Claude 自动加载）
  - **SKILL.md**：核心纪律（不信任输入/默认拒绝/最小权限/不泄漏/纵深防御）+ 攻击面索引 + CSRF 五路防御 + 验证清单
  - `references/attack-surface-checklist.md`：注入（参数化唯一解）/ 输出编码 / SSRF allowlist / 文件上传穿越 / 安全头与 Cookie 三属性 / CSRF / 错误与日志防泄漏——每节 Good/Bad 判例
  - `references/auth-patterns.md`：密码哈希（bcrypt/Argon2）/ JWT（算法白名单、短寿命刷新）/ OAuth PKCE / 会话管理 / 授权与 IDOR / 限流
- `skills/frontend-anti-tamper/`（`user-invocable: false`，防爬/反调试任务时 Claude 自动加载）
  - **SKILL.md**：三条铁律（前端不是安全边界/误伤比漏防更贵/渐进惩罚）+ 该不该上的决策树（护什么→防谁→误伤代价）+ 探测器选型表 + P0-P2 分级清单 + 落地流程
  - `references/detectors.md`：8 种 DevTools 探测器（console 序列化劫持三变体/DefineId/窗口尺寸/无限 debugger/Performance/DebugLib）原理 + 实现 + 误报面 + 组合选型基线
  - `references/punishment-design.md`：惩罚渐进阶梯（L1 静默→L4 会话标记）+ 误伤控制（灰度/冷却/白名单/恢复路径）+ 后端联动
  - `references/defense-architecture.md`：六层反爬架构（前端只是第一层，动态 token/混淆/指纹/验证码/通信编码在后端）+ 攻击面认知 + 落地顺序

## skills：渗透与红队

- `skills/pentest-techniques/`（`user-invocable: false`，渗透任务时 Claude 自动加载；**仅限已获书面授权的目标**）
  - **SKILL.md**：纯方法论——授权三要素门槛（授权/scope/ROE，P0 缺一停工）+ 技术面索引（参考模型，非执行门控）+ 最小影响纪律 + 证据纪律（observed/derived/inferred/claimed）+ 报告前验证清单；不定义演练流程
  - `references/recon-and-enumeration.md`：被动侦察（证书透明度/注册主体反查/dorking/泄漏扫描/指纹）与主动枚举（端口/子域/目录/JS 挖接口/OpenAPI）手法与工具基线
  - `references/external-recon.md`：全链路外网资产测绘流水线（subfinder → dnsx → naabu → httpx → katana）、FOFA 可选降级、PD httpx 身份核对
  - `references/web-vuln-testing.md`：七面验证清单（认证会话/注入/XSS/越权/SSRF/文件上传/配置）——每面探针手法、成立判据、误报排除、取证分寸；与 secure-coding 的 attack-surface-checklist 攻防对照
  - `references/internal-penetration.md`：已确认网段内的内网测绘、凭据攻击、横向移动与停止条件
  - `references/tunnels-and-access.md`：隧道/访问建立与验证（target-side vs self-only）、WebShell 使用边界、清理口径
  - `references/report-template.md`：报告结构 + 漏洞条目模板（证据等级/来源/局限性/真实 vs 推断构造）+ 定级判据 + 未解决项 + 可信度声明 + 复测纪律
- `skills/red-pentest/`（`user-invocable: false`，`/security:pentest` 加载）
  - **SKILL.md**：全链路红队化渗透演练的**固定流程**——授权闸门 → 预检 → 工作区/目标达成表 → 外网侦察 → 漏洞发现 → 受控利用 → 隧道/访问 → 内网渗透 → 证据核对 → 报告/清理；阶段门控与 skipped 语义
  - `references/engagement-workspace.md`：工作区目录 + `SCOPE.md` / `EVIDENCE.md` / `UNKNOWNS.md` / `ACCESS.md` / `STATUS.md` 模板与证据升级规则
  - `references/objectives.md`：轻量「演练目标/达成判据/权重（可选）/状态/证据」表；self-only / self-created 不算战果

## commands

- `commands/pentest.md`：`/security:pentest` 手动入口——主会话当演练指挥，按 red-pentest 固定流程派 `security:pentester` 分阶段执行，核对证据台账后出报告
- `commands/audit.md`：`/security:audit` 手动入口——主会话当审查负责人，派只读 `security:auditor` 做项目静态安全审查（攻击面/认证/输入输出/上传/配置/依赖/CI），可选跑 gitleaks/semgrep/trivy，产出分级发现与覆盖声明

## scripts

- `scripts/pentest-preflight.mjs`：核心工具链与阶段能力预检（核心缺失 exit 2；不代装、不联网）
- `scripts/evidence-summary.mjs`：证据台账核对（统计 observed/derived/inferred/claimed、校验原始引用；`--strict` 拦截未核实 claimed）

## agents

- `agents/pentester.md`：授权渗透/红队演练执行 agent（`@security:pentester`）——按阶段执行侦察、漏洞验证、受控利用、隧道/访问、内网渗透，产出 evidence 与报告
- `agents/verifier.md`：高频例行安全核验 agent（`@security:verifier`）——安全验收、安全 AC 核对、越权抽查、修复后回归、漏扫甄别；只做验证性动作，不做攻击性渗透
- `agents/auditor.md`：项目安全审查 agent（`@security:auditor`）——静态攻击面盘点、逐面取证、依赖/配置/CI 审查，产出带 file:line 的分级发现与覆盖声明；不攻击、不改码

## hooks

- `hooks/`：**Git 门禁**（PreToolUse: Bash）——`nexusops-host` 调 **`nexusops-plugins` 引擎**，按域分两次调用：
  - ①凭据 `commit [--push] --only security-credential-`（`git commit` 扫暂存区 + `-m` 消息、`git push` 扫待推送提交；`security-credential-*` 确定性高危模式 + 占位符豁免 + 项目级 `commit.credentials.allow_paths` 文件豁免，豁免命中在 stderr 输出审计行）。
  - ②推送策略 `push --command "<git push …>"`（`push-protected-branch` 禁止直接推送受保护分支，默认 `master`/`main`，项目级 `push.protected_branches` 覆盖）。
  - 命中 → `permissionDecision: deny` + 规则 ID 与文件:行；CLI 缺失按 `SECURITY_GIT_GATE_FAILURE_MODE`（open 静默 / strict deny）。
  - 静态扫描只代表已扫范围证据——无命中不等于无泄露，已入库历史需另行轮换；受保护分支权威门仍是远端分支保护与合并请求。
- **SessionStart 健康探测**：会话启动探测 nexusops-host / Node 是否就绪——缺失时一次性提示「Git 门禁空转」（additionalContext，非阻塞），避免误以为提交/推送有检查。

## 职责

- 写安全代码 / 修漏洞 → 方法论在本插件 secure-coding
- 前端反调试 / 防爬 / 防代码扒取防护设计 → 本插件 frontend-anti-tamper（方法论，不含执行 agent）
- 项目级静态安全审查 / 安全审计 / 上线前安全检查 / 依赖与配置基线 → `/security:audit`（不攻击、不改码）
- 全链路红队化渗透演练（外网 → 打点 → 隧道 → 内网）→ `/security:pentest`（red-pentest 固定流程 + pentest-techniques 技术手法 + pentester agent 执行；授权+scope+ROE 齐备才开工，核心工具链必装）
- 单点渗透/技术手法/修复后完整复验 → 本插件 pentest-techniques + pentester agent 独立调
- 例行安全核验（安全验收/越权抽查/修后回归/漏扫甄别，自家项目、高频）→ 本插件 verifier agent
- Web 漏洞类（XSS/CSRF/CSP/SSRF）→ secure-coding（防御视角）+ pentest-techniques（验证视角）
- 爬虫开发 / 绕过第三方站点防护 / 未授权目标测试 → 不支持（前两者非授权安全能力，后者越界）
