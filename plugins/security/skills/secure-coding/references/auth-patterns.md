# 认证授权模式（密码 / JWT / OAuth / 会话）

> secure-coding SKILL.md 攻击面「认证授权」的展开。设计/实现认证授权功能时整节对照。

## 密码存储

- 哈希不加密：bcrypt（cost ≥10）/ Argon2id 是正解
- 禁 MD5/SHA1/SHA256 裸哈希（太快，可彩虹表/爆破）
- 盐内置于 bcrypt/Argon2（自带），不需要手拼
- 禁止无盐或全局共享盐
- 密码策略：最小长度（≥8）优先于复杂度规则（NIST 2017 后主张）
- 登录失败限速/锁定（防爆破）
- 改密后作废全部会话
- 比对用库函数（恒定时间），不自己逐字符比。

```java
// 注册
String hash = BCrypt.hashpw(password, BCrypt.gensalt(12));
// 登录
if (!BCrypt.checkpw(password, storedHash)) { /* 记失败计数 + 401 */ }
```

## JWT

### 该守的

- 签名算法白名单：校验时显式指定算法（如 HS256/RS256），不从 header 取，拒 `alg: none` 与算法混淆攻击
- 必验：签名、`exp`、`iss`、`aud`（多租户/多服务场景尤其），`nbf` 按需。
- 短寿命 + 刷新令牌：access token 15min~1h
- refresh token 服务端可撤销（入库或黑名单），轮换使用（一次一换）。
- 密钥：HS256 密钥 ≥256bit 随机值，不入 git
- RS256 私钥只放签发方。
- payload 不放敏感信息（JWT 默认只 Base64 不加密，谁拿到谁能读）。

### 常见坑（判例）

<Good>

```
网关统一验签（算法显式白名单）→ 转发用户上下文（user-id header 内部可信）→ 服务端按资源做权限校验
```

</Good>

<Bad>

```
客户端只存 localStorage（XSS 即失窃）· token 永不过期 · 退出登录不失效（无撤销机制）· 权限只靠前端藏按钮，接口裸奔
```

</Bad>

> 前端存 token：localStorage 有 XSS 风险，HttpOnly cookie 有 CSRF 风险。
> 多数 Web 应用更优解是 cookie + HttpOnly + SameSite + CSRF 防御；API/移动端用 Bearer header + 短寿命。

## OAuth 2.0 / OIDC

- 公开客户端（SPA/移动端）必用 PKCE，防授权码拦截
- `code_verifier` 随机 ≥43 字符，`code_challenge = BASE64URL(SHA256(verifier))`
- 授权码换 token 时带上同一 `code_verifier`
- 走授权码流程（authorization code + PKCE），禁隐式流程（implicit，token 走 URL 会泄漏）与 ROPC（密码所有者凭证流程）。
- 回调 `redirect_uri` 精确匹配白名单（不是前缀匹配，防 `https://app.com/../../evil` 类绕过）。
- `state` 参数必带（随机 + 会话绑定），防 CSRF 的授权码注入。
- scope 最小化申请
- token 交换只发生在后端（client_secret 不进前端）

## 会话管理

- 会话 ID：服务端生成 ≥128bit 随机（CSPRNG），不重用、不含语义信息。
- 登录后必须换新 session id，防 session fixation（攻击者预置 id 等受害者登录）。
- 超时：闲置超时（如 30min）+ 绝对超时（如 12h）
- 并发会话数限制按业务
- 登出：服务端作废 session（不是只清客户端 cookie）+ 作废关联 refresh token。
- 会话 cookie 配齐三属性（见 attack-surface-checklist.md「HTTP 安全头 / Cookie」节）。

## 授权（Authentication ≠ Authorization）

- 认证答「你是谁」，授权答「你能干什么」，过了认证不等于有权限。
- 服务端逐资源校验：每个接口按 当前用户 × 目标资源 × 操作 判权（`user_id = ?` 进查询条件 / 注解 + 拦截器），不是只靠前端藏入口。
- 水平越权（IDOR）是最高频漏洞：`GET /api/orders/123` 必须校验 123 属于当前用户，每个带 id 的接口都过这道。
- RBAC 起步，复杂场景 ABAC/scope
- 权限默认拒绝（deny by default），新接口没配权限 = 不可访问。
- 最小权限：DB 账号与应用权限分离（应用账号不给 DDL）、内部服务调用用服务身份而非用户透传凭证。

## 限流与防滥用（对外 API 必配）

- 维度组合：按 IP + 按用户/账号 + 按接口敏感度（登录/验证码/支付更严）。
- 登录/找回密码/短信验证码接口：失败计数 + 指数退避 + 图形/行为验证码升级。
- 响应体大小与解析深度限制（防 payload 炸弹）
- 上传/导入异步化 + 配额
- 限流触发返回 429 + Retry-After，记审计日志（刷接口常是攻击前奏）。
