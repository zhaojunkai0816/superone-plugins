# 异常体系基础设施模板（自建指南）

> 项目没有等价基建（Grep `@RestControllerAdvice` / `ApiResult` / `BizException` 无命中）时，按本模板自建一次、全项目统一复用，禁业务代码各自手写响应包装与异常类。类名/包名按项目改，结构照办。
> 设计意图写在注释里，改结构前先读注释。

## 前置：类族总览

```text
api/
├── ResultCode.java          接口：getCode()/getMessage() —— 码与文案的契约
├── CommonResultCode.java    锚点枚举：全项目通用码（分段）
└── ApiResult.java           统一响应体 record + 静态工厂
exception/
├── AbstractBaseException.java   基类：code+message 收敛进异常
├── BizException.java            业务级（HTTP 200 + 业务码）
├── ParameterException.java      参数级（HTTP 400）
└── SystemException.java         系统级（HTTP 500）
```

领域专属码多了以后可另建 `XxxResultCode` 枚举（同样 `implements ResultCode`），处理器不感知枚举来源，只读异常携带的 int code。

## ResultCode 接口

```java
/**
 * 响应码接口：数字 code 与中文 message 绑定在同一枚举项，业务层抛异常只传枚举。
 */
public interface ResultCode {

    /** 响应码：分段数字码（见 CommonResultCode 段注释），成功为 0。 */
    int getCode();

    /** 响应信息：可直接展示给用户的中文文案。 */
    String getMessage();
}
```

## CommonResultCode 锚点枚举（骨架）

> 只列锚点码；领域码按段往下长（一个领域一个百位段）。每段预留百级容量防撞码。

```java
@Getter
@AllArgsConstructor
public enum CommonResultCode implements ResultCode {

    /* 成功 (0) */
    SUCCESS(0, "操作成功"),

    /* 参数错误 (10000–10999) */
    BAD_REQUEST(10000, "请求参数错误"),                       // 笼统参数错（缺必填/类型不匹配聚合）
    INVALID_PARAM_VALUE(10001, "参数校验失败"),               // JSR-303 字段级校验（data 带字段错误 map）

    /* 认证与权限 (11000–11999) —— 前端有码→动作映射，新增须同步前端 */
    UNAUTHORIZED(11000, "未授权的访问"),                      // 没给凭证
    INVALID_CREDENTIALS(11001, "用户名或密码错误"),           // 登录接口专用；不区分「用户不存在/密码错」防枚举
    EXPIRED_TOKEN(11002, "令牌已过期"),                       // 前端可刷新重试
    INVALID_TOKEN(11003, "无效的令牌"),                       // 前端清凭证直接跳登录，不刷新
    TOKEN_REVOKED(11004, "令牌已被撤销"),                     // 提示「已在别处登录」
    ACCESS_DENIED(11005, "访问权限不足"),                     // 已认证但无权限，403，不跳登录
    AUTH_HEADER_INVALID(11006, "认证请求头格式错误或缺失"),

    /* 业务规则 (20000–29999) —— 领域子段各占百位 */
    RESOURCE_NOT_FOUND(20001, "请求资源不存在"),              // 找不到 vs 无权访问（11005）要区分
    GENERIC_BUSINESS_REJECTED(20002, "请求被业务规则拒绝"),   // 兜底码：有明确语义时定义专用码，勿长期滥用
    IDEMPOTENT_REJECTED(20003, "请勿重复提交"),               // 幂等切面抛
    RATE_LIMITED(20004, "请求过于频繁，请稍后重试"),          // 限流切面抛
    // 领域子段示例：20010–20019 工作空间、20040–20049 文件存储……

    /* 系统基础设施 (30000–39999) */
    DB_OPERATION_FAILURE(30002, "数据库操作异常"),            // SQL 约束违反等，500 通用文案
    // FILE_GENERATION_ERROR(30001) / FILE_STORAGE_FAILURE(30003) 按需

    /* 未知兜底 (90000–99999) */
    UNKNOWN_ERROR(90000, "系统运行时错误，请联系管理员"),
    SERVICE_UNAVAILABLE(90001, "服务暂时不可用");             // 暂时性可恢复（依赖抖动/降级中）

    private final int code;
    private final String message;
}
```

## AbstractBaseException 基类

```java
/**
 * 统一异常基类：错误码 + 错误消息收敛进异常本身，全局异常处理器只读
 * getCode()/getMessage() 即可组装 ApiResult。
 */
public abstract class AbstractBaseException extends RuntimeException {

    @Getter
    private final int code;

    public AbstractBaseException(ResultCode resultCode) {
        super(resultCode.getMessage());
        this.code = resultCode.getCode();
    }

    /** 覆盖默认文案（动态消息：如「订单 123 不存在」，code 保持稳定）。 */
    public AbstractBaseException(ResultCode resultCode, String message) {
        super(message);
        this.code = resultCode.getCode();
    }

    public AbstractBaseException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 包装底层异常（系统级常用）：cause 进日志，message 对外。 */
    public AbstractBaseException(ResultCode resultCode, Throwable cause) {
        super(resultCode.getMessage(), cause);
        this.code = resultCode.getCode();
    }
}
```

## 三个分层异常（同构，只差语义）

```java
/** 业务异常：预期内失败，全局处理器转 HTTP 200 + 业务码。 */
@Getter
public class BizException extends AbstractBaseException {

    public BizException(ResultCode resultCode) { super(resultCode); }

    public BizException(ResultCode resultCode, String message) { super(resultCode, message); }

    public BizException(int code, String message) { super(code, message); }

    public BizException(int code, String message, Throwable cause) { super(code, message, cause); }

    /** 兜底构造：无专用码时的通用业务拒绝（勿长期用，补专用码）。 */
    public BizException(String message) { super(CommonResultCode.GENERIC_BUSINESS_REJECTED, message); }
}

/** 参数异常：请求参数不合法，全局处理器转 HTTP 400。构造器同 BizException。 */
public class ParameterException extends AbstractBaseException { /* 同构构造器 */ }

/** 系统异常：基础设施故障（包装底层异常），全局处理器转 HTTP 500 + ERROR 日志。 */
public class SystemException extends AbstractBaseException { /* 同构构造器，常走 (resultCode, cause) */ }
```

## ApiResult 统一响应体

```java
/** API 统一返回结果：code=0 唯一成功码，message 可直显用户，校验失败时 data 为字段错误 map。 */
public record ApiResult<T>(int code, String message, T data) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    public ApiResult {
        Objects.requireNonNull(message, "message must not be null");
    }

    /* —— 成功：只走工厂，不 new —— */

    public static <T> ApiResult<T> success() {
        return new ApiResult<>(CommonResultCode.SUCCESS.getCode(),
                CommonResultCode.SUCCESS.getMessage());
    }

    public static <T> ApiResult<T> success(T data) {
        return new ApiResult<>(CommonResultCode.SUCCESS.getCode(),
                CommonResultCode.SUCCESS.getMessage(), data);
    }

    /* —— 失败：错误码优先走枚举，动态文案用覆盖重载 —— */

    public static <T> ApiResult<T> fail(ResultCode code) {
        return new ApiResult<>(code.getCode(), code.getMessage());
    }

    public static <T> ApiResult<T> fail(ResultCode code, String message) {
        return new ApiResult<>(code.getCode(), message);
    }

    public static <T> ApiResult<T> fail(int code, String message) {
        return new ApiResult<>(code, message);
    }

    /** 校验失败：data 携带字段错误 map（字段名 → 错误消息）。 */
    public static <T> ApiResult<T> fail(ResultCode code, T errorData) {
        return new ApiResult<>(code.getCode(), code.getMessage(), errorData);
    }
}
```

## 红线

- 禁业务代码手写 `new ApiResult<>(数字, 文案, ...)`，只走静态工厂，码与文案绑定的单点在枚举。
- 禁在异常类里塞业务逻辑 / IO，异常只携带 code+message+cause。
- 禁同项目第二套响应包装 / 异常族（新团队并入时对齐既有体系，不并行两套）。
