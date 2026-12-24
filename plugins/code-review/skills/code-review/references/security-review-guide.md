# 安全审查

分级口径统一用 SKILL.md「分级结论 + 对应行动」：可直接利用的漏洞判 critical（block），防御纵深与加固判 important，最佳实践判 suggestion。以下每条是判别信号，命中再提出。

## 认证与授权

- 每个新端点过授权检查，新加接口最易漏。
- 垂直越权：普通角色能否触到管理操作。
- IDOR 水平越权：改 id 参数能否读别人的资源，最高发。
- 会话 token 用 CSPRNG、有超时，敏感操作要求 MFA。
- 登录失败锁定与防爆破。
- 密码哈希用 bcrypt / argon2，不用 md5 / sha1。

### JWT

- `alg` 未固定，允许 `none` 或算法混淆。
- 解码只调 `jwt.decode` 不验签，等于没认证。
- token 长期有效、无过期、无刷新。

## 注入

- SQL：f-string / `%` / `+` 拼进 `execute` / `text()`，必须参数化或用 ORM 表达式。
- NoSQL：查询对象直接接收用户 JSON，可被 `$gt` / `$where` 注入。
- 命令：字符串拼命令，必须列表参数加校验。
- 路径穿越：用户输入拼进文件路径，净化后校验绝对路径前缀。
- XSS：原始输入进 `innerHTML` / `dangerouslySetInnerHTML` / `v-html`。
- 模板注入：用户输入进 `render_template_string` 或动态表达式。
- 日志注入：用户输入含换行或控制字符，入库前转义。

## 数据保护

- 源码或配置里没有明文密钥，引用环境变量。
- 错误响应不泄堆栈、SQL、内部路径。
- 日志不打密码、token、完整 PII。
- 敏感数据静态加密，传输 HTTPS。

## API 面

- 公共端点限流，认证端点更严。
- CORS 不用 `origin: '*'`，用白名单加显式方法。
- 安全响应头：CSP、HSTS、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`。

## 密码学

- 不自造密码学，密钥有管理与轮换。
- token 用 `crypto.randomBytes` / `secrets`，不用 `Math.random`。

## 依赖

- 新依赖来自可信源，跑 `npm audit` / `pip-audit` / `cargo audit`。
- 锁文件入库。
- 升级跳 major 先查 changelog 与 breaking，联动架构维度的「依赖 major 跳级」。

## 日志与审计

- 认证事件、权限变更落审计日志。
- 审计日志不被业务代码随意删改。
