---
name: secure-coding
description: "安全编码方法论：按攻击面组织的防御清单，覆盖注入预防（参数化查询唯一解）、输出按上下文编码、HTTP 安全头与 CSP、Cookie 三属性、CSRF 五路防御、SSRF 目标 allowlist、认证授权（bcrypt/Argon2、JWT 校验、OAuth PKCE）、错误信息与日志防泄漏。当用户要「写安全的接口、防 SQL 注入、防 XSS、防 CSRF、防 SSRF、安全头配置、CSP、JWT 怎么存、OAuth PKCE、密码哈希、cookie 安全属性、日志脱敏、限流」，或在写认证/支付/文件上传/外部调用等敏感代码前时使用。"
user-invocable: false
---

# secure-coding —— 安全编码方法论

本 skill 给后端安全编码的通用方法论：按攻击面组织防御，每个攻击面一份「必须做什么 / 禁止什么」的清单，写敏感代码前后对照。细则：各攻击面见 [attack-surface-checklist.md](references/attack-surface-checklist.md)，认证授权见 [auth-patterns.md](references/auth-patterns.md)。与语言无关（示例 Java/TS 混用），具体框架写法靠 agent Grep 项目现状。

核心纪律（写任何敏感能力前自查）：

- 不信任任何外来数据：参数/头/body/cookie/文件/第三方返回全按敌意处理
- 默认拒绝：allowlist 优先，校验失败按失败处理，不宽容放行
- 最小权限：DB 账号/文件路径/内网访问/token scope 只给必需最小集
- 不泄漏：错误信息不含内部细节、日志不落敏感值、栈不给前端
- 纵深防御：校验 + 参数化 + 最小权限 + 日志多层叠加

## 攻击面清单（写敏感代码必对照）

| 攻击面 | 核心防御 | 对照节 |
| --- | --- | --- |
| SQL/NoSQL/命令/LDAP 注入 | 参数化查询/预编译是唯一解，拼接即漏洞 | 清单「注入」 |
| XSS / 输出注入 | 按输出上下文编码（HTML/JS/CSS/URL），模板自动转义不手拼 | 清单「输出编码」 |
| SSRF / 外部请求 | 目标 allowlist（协议+域名+端口），禁内网地址，限超时与大小 | 清单「SSRF / 出站请求」 |
| 文件上传/下载 | 类型白名单 + 随机存储名 + 防路径穿越 + 下载响应头校验 | 清单「文件上传 / 下载」 |
| HTTP 安全头 / Cookie | CSP/HSTS/nosniff + Cookie 三属性 | 清单「HTTP 安全头 / Cookie」 |
| CSRF | 五路防御组合（见下） | 清单「CSRF」 |
| 敏感数据与日志 | 分类分级、脱敏、日志防注入 | 清单「敏感数据 / 错误 / 日志」 |
| 认证授权 | 密码哈希/JWT/OAuth PKCE/会话管理 | auth-patterns 全篇 |

## CSRF 防御（组合用，不是单选）

cookie 会话制的写操作必须多层组合：token / double-submit cookie / Origin 校验 / SameSite / 敏感操作再认证五路。逐路要点与落地细节见 [attack-surface-checklist.md](references/attack-surface-checklist.md) 的「CSRF」节：

- 基线组合：SameSite（浏览器层）+ token 或 double-submit（应用层）+ Origin 校验（纵深）三路并用。
- 纯 Bearer token（不进 cookie）的 API 无 CSRF 风险。
- 改密/支付等敏感操作另加再认证。

## 写敏感代码的流程

1. 先问攻击面：这个功能暴露了什么输入？能触发什么副作用（写库/发请求/写文件/花额度）？
2. 对照清单设计：按 attack-surface-checklist 逐攻击面定防御方案，认证授权按 auth-patterns。
3. 复用项目既有防御：Grep 项目现有的鉴权注解/参数校验/脱敏工具/安全头配置，用项目统一机制，不另造。
4. 实现：每条防御落到代码，校验失败的路径明确处理（400/403，不是静默忽略）。
5. 产出自查：对照下面的验证清单勾完才算完。

## 常见判例（正反对照）

<Good>

```java
// 参数化 + allowlist 排序字段
String orderBy = ALLOWED_SORT_FIELDS.contains(req.getSort()) ? req.getSort() : "created_at";
return jdbc.query("SELECT * FROM orders WHERE user_id = ? ORDER BY " + orderBy,
        mapper, userId);
```

</Good>

<Bad>

```java
// 拼接即注入
return jdbc.query("SELECT * FROM orders WHERE user_id = " + userId
        + " ORDER BY " + req.getSort(), mapper);   // sort 参数直通 SQL
```

</Bad>

SSRF（外部请求）：用户可控 URL 直通外发，等于把内网服务与云元数据端点（如 169.254.169.254）暴露给攻击者。

<Good>

```java
// 目标先过 allowlist（协议+域名+端口），内网地址段直接拒，再限超时
URI target = URI.create(req.getUrl());
if (!isAllowedRemoteTarget(target)) {   // allowlist 校验协议+域名+端口，内网段/元数据地址拒绝
    throw new BadRequest("target not allowed");
}
return httpClient.send(buildRequest(target), Duration.ofSeconds(3));
```

</Good>

<Bad>

```java
// url 参数直通外发：攻击者把 url 指向云元数据地址/内网管理台/内网服务
return httpClient.send(buildRequest(URI.create(req.getUrl())));
```

</Bad>

文件上传：客户端报的文件名与 Content-Type 都可伪造，只信服务端实测。

<Good>

```java
// 类型白名单（探真实内容，不信客户端 Content-Type）+ 随机存储名（不用用户文件名，防路径穿越）
if (!ALLOWED_UPLOAD_TYPES.contains(sniffRealType(file.getBytes()))) {
    throw new BadRequest("type not allowed");
}
Path dest = UPLOAD_DIR.resolve(UUID.randomUUID() + ".bin");
file.transferTo(dest);
```

</Good>

<Bad>

```java
// 用户文件名直拼存储路径：../.. 覆盖任意文件；Content-Type 是客户端报的，可随意伪造
Path dest = Paths.get("/uploads/" + file.getOriginalFilename());
if ("image/png".equals(file.getContentType())) {
    file.transferTo(dest);
}
```

</Bad>

## 验证清单

写完敏感能力逐条勾：

- [ ] 所有外来输入有校验（类型/范围/格式/长度），allowlist 优先
- [ ] 所有 SQL/命令走了参数化/预编译，无字符串拼接
- [ ] 输出按上下文编码，模板未关闭自动转义
- [ ] 外部请求目标在 allowlist 内，超时/大小有限制
- [ ] Cookie 带 HttpOnly + Secure + SameSite
- [ ] token 有过期时间，无永生 token
- [ ] 写操作有 CSRF 防御（cookie 会话制）
- [ ] 错误响应不含栈/SQL/内部路径
- [ ] 日志无密码/token/身份证号明文
- [ ] 权限校验在服务端逐资源做（不是只藏按钮）
- [ ] 敏感操作有审计日志（谁、何时、对什么、结果）
