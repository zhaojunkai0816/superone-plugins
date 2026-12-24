# 攻击面防御清单

> secure-coding SKILL.md 的攻击面展开。每节：防御要点 + 判例（Good/Bad）。写对应敏感代码时整节对照。

## 注入（SQL / NoSQL / 命令 / LDAP / 表达式）

### 防御要点

- 参数化查询 / 预编译是唯一正解：用户数据永远不进 SQL 字符串。
- 排序字段/表名等标识符不能参数化的场合：服务端 allowlist 枚举。
- ORM 也别裸拼：`@Select("... ORDER BY ${sort}")` 的 `${}` 是字符串直通（MyBatis 记 `#{}` 参数化 / `${}` 拼接），动态排序用 `ORDER BY` 白名单或安全构造器（QueryWrapper 之类）。
- 命令执行：不拼 shell 字符串，用参数数组形式的 API（`ProcessBuilder(List<String>)`），文件名走 allowlist。
- NoSQL：Mongo 的 `$where`/操作符注入，入参先类型校验（期望字符串就拒对象/数组）。

<Good>

```java
// MyBatis 参数化
@Select("SELECT * FROM users WHERE email = #{email}")
User findByEmail(String email);
```

</Good>

<Bad>

```java
// ${} 直通 + 字符串拼接
@Select("SELECT * FROM users WHERE email = '${email}'")
User findByEmail(String email);   // email = "' OR '1'='1" 即绕过
```

</Bad>

## 输出编码（XSS / 模板 / JSON）

- 按输出上下文选编码，用错上下文等于没防：
  - HTML 上下文 HTML-escape（`<>&"'`）
  - JS 上下文 JS-escape / URL 上下文 URL-encode / CSS 上下文 CSS-escape
- 模板引擎开自动转义（Thymeleaf 默认、Vue/React 默认转义）
- 禁用 `v-html`/`dangerouslySetInnerHTML`/`th:utext` 放用户内容
- 确需富文本：服务端白名单过滤（白名单标签+属性）
- JSON API 返回的字符串不需要 HTML 转义（会双重编码），XSS 防在前端渲染层
- JSON 响应带对 `Content-Type: application/json` 头，防浏览器嗅探成 HTML
- 拼 URL 跳转时校验目标（开放重定向）：只允许相对路径或 allowlist 域名。

## SSRF / 出站请求

- 目标 allowlist 三重校验：协议（只 https/http）+ 域名（枚举允许的第三方域名）+ 端口（80/443）
- URL 先规整再校验，防 `evil.com#@good.com` 绕过
- 禁内网：解析后校验 IP 非 10.x/172.16-31.x/192.168.x/127.x/169.254.x/::1（防 DNS rebinding：校验解析后的全部 IP，不只首个）
- 不跟随重定向到非 allowlist 域
- 限制超时（连接+读）与响应大小
- 禁用 `file://`/`gopher://` 等协议
- 用户提供的 URL 场景（webhook 回调、图片抓取）是 SSRF 重灾区，必须有 allowlist 或至少内网黑名单 + 出网代理隔离。

<Good>

```java
URI uri = URI.create(url);
if (!"https".equals(uri.getScheme())) throw new InvalidUrlException();
if (!ALLOWED_HOSTS.contains(uri.getHost())) throw new InvalidUrlException();
InetAddress[] addrs = InetAddress.getAllByName(uri.getHost());
for (InetAddress a : addrs)
    if (a.isSiteLocalAddress() || a.isLoopbackAddress()) throw new InvalidUrlException();
```

</Good>

<Bad>

```java
// 用户给什么请求什么——内网探测神器
HttpResponse<String> resp = httpClient.send(
    HttpRequest.newBuilder(URI.create(userProvidedUrl)).build(), BodyHandlers.ofString());
```

</Bad>

## 文件上传 / 下载

- 类型白名单按业务定（如 jpg/png/pdf），校验魔数（文件头）不是只看扩展名/MIME（都可伪造）。
- 存储名服务端随机生成（UUID），不沿用用户文件名，扩展名由白名单映射决定。
- 路径穿越：任何带路径的入参 `File.getCanonicalPath()` 后校验仍在目标目录内
- 拒绝 `../`、绝对路径、URL 编码变体（`%2e%2e%2f`，先解码再校验）
- 下载时 `Content-Type` 由服务端定 + `Content-Disposition: attachment`（防浏览器内嗅探执行）+ `X-Content-Type-Options: nosniff`。
- 上传大小/频率限制
- 图片二次处理（重编码）剥掉内嵌 payload

## HTTP 安全头 / Cookie

### 安全头（后端或网关统一加）

| 头 | 作用 | 典型值 |
| --- | --- | --- |
| `Content-Security-Policy` | 限制资源加载来源，XSS 兜底 | `default-src 'self'` 逐步收紧，先 `Report-Only` 观察 |
| `Strict-Transport-Security` | 强制 HTTPS | `max-age=31536000; includeSubDomains` |
| `X-Content-Type-Options` | 禁 MIME 嗅探 | `nosniff` |
| `X-Frame-Options` | 防点击劫持 | `DENY`（或 CSP `frame-ancestors`） |
| `Referrer-Policy` | 控 referrer 泄漏 | `strict-origin-when-cross-origin` |

### Cookie 三属性（会话 cookie 必配）

```
Set-Cookie: session=xxx; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600
```

- `HttpOnly`：JS 读不到（防 XSS 偷 session），token 类 cookie 永远 HttpOnly。
- `Secure`：仅 HTTPS 传输。
- `SameSite`：`Strict`（最强，跨站全不带）/ `Lax`（默认，顶级导航带）/ `None`（跨站带，必须配 Secure，只给确实需要跨站的）。
- 域收窄：不设 `Domain`（仅当前域）优于 `Domain=.example.com`（全子域共享，一处 XSS 全线沦陷）。

## CSRF

五路防御（组合用，不是五选一）：

1. CSRF token：服务端生成、随表单/请求头提交、服务端校验（cookie 会话制的必配）。
2. double-submit cookie：token 放 cookie + 请求头各一份，服务端比对（无状态方案）。
3. Origin/Referer 校验：非 GET 请求校验 Origin（缺失/不匹配即拒）。
4. SameSite Cookie：`SameSite=Strict`/`Lax` 让浏览器不带 cookie 发跨站请求，现代浏览器的基础防线。
5. 敏感操作再认证：改密/支付等关键动作要求重新验证（密码/二次确认），token 被盗也挡得住。

基线组合：SameSite（浏览器层）+ token 或 double-submit（应用层）+ Origin 校验（纵深）三路并用。纯 Bearer token（不进 cookie）的 API 无 CSRF 风险。落地要点：

- token 校验用「恒定时间比较」，失败 403 不提示细节。
- 每会话 token 可轮换
- 登出/改密后作废旧 session 与全部 token
- 不要用 JWT 里的字段当 CSRF token（可被预测/复用）。
- CORS 不是 CSRF 防御（CORS 是浏览器读响应的约束，请求已发出）
- CORS 配置别用 `Access-Control-Allow-Origin: *` + `credentials: true` 组合

## 敏感数据 / 错误 / 日志

### 错误处理

- 对外错误：业务语义码 + 用户可读信息，不带栈、不带 SQL、不带内部路径/类名/版本号。
- 全局异常处理器兜底
- `e.getMessage()` 常含敏感细节（如约束名、数据片段），不直接透传
- 500 错误落日志（含 correlation ID），对外只回「服务器繁忙 + traceId」。

### 日志防泄漏

- 永不落：明文密码、token/密钥、完整身份证号/银行卡号、cookie 全值。
- 脱敏落法：手机号 `138****1234`、身份证 `3301**********123X`
- 要关联就存哈希或后四位
- 日志注入：用户输入拼进日志前剥换行符/控制字符（防伪造日志行绕过审计）
- 结构化日志（key-value）优先于自由文本拼接
- 密钥管理：配置进环境变量/密钥管理服务，不进代码/配置文件/git，轮换有流程。

### 审计日志（敏感能力必配）

- 记录对象：认证成败、权限拒绝、敏感数据读写、配置变更
- 记录字段：谁（user/session id）、何时、对什么资源、什么操作、结果
- 审计日志不可被普通用户删除，保留期满足合规要求
