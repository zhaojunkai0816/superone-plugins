# 全局异常处理器与特殊链路模板

> 配合 [`error-infrastructure.md`](error-infrastructure.md) 的异常族使用；示例类名为示意，按项目替换。

## GlobalExceptionHandler 完整模板

```java
@Slf4j
@Hidden                                    // swagger 文档隐藏
@RestControllerAdvice
public class GlobalExceptionHandler {

    // ============ 401：认证异常族（只兜控制器内路径；过滤器路径见「统一响应体」） ============

    // 按 IDE 提示替换为项目认证异常族（如 InvalidTokenException/TokenExpiredException/TokenRevokedException）
    @ExceptionHandler({InvalidTokenException.class, TokenExpiredException.class, TokenRevokedException.class})
    public ResponseEntity<ApiResult<String>> handleTokenException(AbstractBaseException e) {
        log.warn("认证异常 [traceId={}]: code={}, message={}", TraceUtil.getTraceId(), e.getCode(), e.getMessage());
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResult.fail(e.getCode(), e.getMessage()));
    }

    // ============ 403：权限不足（控制器/方法级；过滤器链由 AccessDeniedHandler 直返） ============

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiResult<String>> handleAccessDenied(AccessDeniedException e) {
        log.warn("权限不足 [traceId={}]: message={}", TraceUtil.getTraceId(), e.getMessage());
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiResult.fail(CommonResultCode.ACCESS_DENIED));
    }

    // ============ 200：业务异常（预期内失败，body code 表达） ============

    @ExceptionHandler(BizException.class)
    public ResponseEntity<ApiResult<String>> handleBizException(BizException e) {
        log.warn("业务异常 [traceId={}]: code={}, message={}", TraceUtil.getTraceId(), e.getCode(), e.getMessage());
        return ResponseEntity.status(HttpStatus.OK)          // ← 业务级失败就是 200，不是笔误
                .body(ApiResult.fail(e.getCode(), e.getMessage()));
    }

    // ============ 400：参数异常（非 JSR-303 的语义级参数错） ============

    @ExceptionHandler(ParameterException.class)
    public ResponseEntity<ApiResult<String>> handleParameterException(ParameterException e) {
        log.warn("参数异常 [traceId={}]: code={}, message={}", TraceUtil.getTraceId(), e.getCode(), e.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResult.fail(e.getCode(), e.getMessage()));
    }

    // ============ 400：JSR-303 校验失败 —— 两路都要 ============

    /** POST @RequestBody 校验失败。 */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResult<Map<String, String>>> handleValidation(MethodArgumentNotValidException e) {
        Map<String, String> errors = collectFieldErrors(e.getBindingResult());
        log.warn("参数校验失败 [traceId={}]: {}", TraceUtil.getTraceId(), errors);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResult.fail(CommonResultCode.INVALID_PARAM_VALUE, errors));  // data 带字段错误 map
    }

    /** GET query 对象绑定（@Valid 标在 model attribute 上）校验失败，漏这路会兜成 500。 */
    @ExceptionHandler(BindException.class)
    public ResponseEntity<ApiResult<Map<String, String>>> handleBindException(BindException e) {
        Map<String, String> errors = collectFieldErrors(e.getBindingResult());
        log.warn("参数绑定校验失败 [traceId={}]: {}", TraceUtil.getTraceId(), errors);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResult.fail(CommonResultCode.INVALID_PARAM_VALUE, errors));
    }

    private Map<String, String> collectFieldErrors(BindingResult result) {
        Map<String, String> errors = new HashMap<>();
        result.getAllErrors().forEach(error ->
                errors.put(((FieldError) error).getField(), error.getDefaultMessage()));
        return errors;
    }

    // ============ 400：请求格式类（聚合成一个 handler） ============

    @ExceptionHandler({
            HttpMessageNotReadableException.class,          // JSON 不可读
            MissingServletRequestParameterException.class,   // 缺必填参数
            MethodArgumentTypeMismatchException.class,      // 类型不匹配（?page=abc）
            ConstraintViolationException.class              // 方法参数级约束（非 body 对象）
    })
    public ResponseEntity<ApiResult<String>> handleBadRequest(Exception e) {
        log.warn("请求参数错误 [traceId={}]: {}", TraceUtil.getTraceId(), e.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResult.fail(CommonResultCode.BAD_REQUEST.getCode(), CommonResultCode.BAD_REQUEST.getMessage()));
    }

    /** 上传超限：multipart 解析器抛出、早于 Controller，不拦会兜成 500+90000。 */
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiResult<String>> handleMaxUploadSize(MaxUploadSizeExceededException e) {
        log.warn("上传文件超限 [traceId={}]: {}", TraceUtil.getTraceId(), e.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResult.fail(CommonResultCode.BAD_REQUEST.getCode(), "文件大小超过上限"));
    }

    // ============ 404：接口地址不存在（Boot 3.2+） ============

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiResult<String>> handleNoResourceFound(NoResourceFoundException e) {
        log.debug("资源未找到 [traceId={}]: {}", TraceUtil.getTraceId(), e.getMessage());  // DEBUG：正常 404 不是错误，不进异常指标
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiResult.fail(CommonResultCode.RESOURCE_NOT_FOUND));
    }

    // ============ 500：系统级（通用文案，堆栈只进日志） ============

    /** SQL 完整性约束违反：DB 兜底；业务唯一性冲突应先查后抛业务码（200），不该走到这里。 */
    @ExceptionHandler(SQLIntegrityConstraintViolationException.class)
    public ResponseEntity<ApiResult<String>> handleSqlConstraint(SQLIntegrityConstraintViolationException e) {
        log.warn("数据库操作异常 [traceId={}]: {}", TraceUtil.getTraceId(), e.getMessage());
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResult.fail(CommonResultCode.DB_OPERATION_FAILURE));
    }

    @ExceptionHandler(SystemException.class)
    public ResponseEntity<ApiResult<String>> handleSystemException(SystemException e) {
        log.error("系统异常 [traceId={}]: code={}, message={}", TraceUtil.getTraceId(), e.getCode(), e.getMessage(), e);  // ERROR + 异常对象
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResult.fail(e.getCode(), e.getMessage()));
    }

    // ============ 500：兜底两级——最后防线 ============

    @ExceptionHandler(RuntimeException.class)
    public ResponseEntity<ApiResult<String>> handleRuntimeException(RuntimeException e) {
        log.error("捕获到运行时异常 [traceId={}]: ", TraceUtil.getTraceId(), e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResult.fail(CommonResultCode.UNKNOWN_ERROR));   // 通用文案，不泄堆栈
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResult<String>> handleException(Exception e) {
        log.error("捕获到未处理的异常 [traceId={}]: ", TraceUtil.getTraceId(), e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResult.fail(CommonResultCode.UNKNOWN_ERROR));
    }
}
```

扩展点：

- 可选指标挂钩：构造注入 `ObjectProvider<ExceptionCounterMetrics>`，用 `getIfAvailable()` 判空再记，observability 不在类路径时安全跳过。
- 同档不同类型须单独 handler：平行异常（不继承 Biz/System 的领域异常，如 FileStorageBizException）不会被父类 handler 接住，继承体系或独立 handler 二选一别漏。
- handler 方法不加 public 之外的修饰，返回 `ResponseEntity<ApiResult<...>>`，别直接返回 ApiResult 丢失状态码控制。

## 过滤器内异常处理模板（到不了 ControllerAdvice）

过滤器抛出的异常到不了 `@RestControllerAdvice`，须就地捕获，委托 EntryPoint 直接写响应：

```java
/**
 * JWT 校验过滤器：认证失败在这里写掉，不能往外抛。
 * 覆盖 401 的两条路径：
 *  1) 本过滤器（访问令牌校验失败）——就地捕获 + EntryPoint 直写；
 *  2) 刷新令牌接口控制器内抛出——走 DispatcherServlet → GlobalExceptionHandler → 401。
 */
@RequiredArgsConstructor
public class JwtTokenFilter extends OncePerRequestFilter {

    private final JwtAuthenticationEntryPoint authenticationEntryPoint;

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String token = resolveToken(req);
        if (token == null) {
            authenticationEntryPoint.commenceWithCode(req, res, new AbstractBaseException(
                    CommonResultCode.AUTH_HEADER_INVALID) {});   // 未带 token：同样 401（匿名访问受保护资源）
            return;
        }
        try {
            authentication.setAuthentication(tokenVerifier.verify(token));
        } catch (TokenExpiredException e) {                       // 先子类：过期 → 11002（前端可刷新）
            authenticationEntryPoint.commenceWithCode(req, res, e);
            return;
        } catch (InvalidTokenException e) {                       // 后父类：无效 → 11003（前端清凭证跳登录）
            authenticationEntryPoint.commenceWithCode(req, res, e);
            return;
        }
        chain.doFilter(req, res);
    }
}
```

```java
/** 认证入口点：区分过期/吊销/无效时沿异常链查找，不能只看最内层 cause。 */
public class JwtAuthenticationEntryPoint implements AuthenticationEntryPoint {

    @Override
    public void commence(HttpServletRequest req, HttpServletResponse res,
                         AuthenticationException authException) throws IOException {
        commenceWithCode(req, res, findBaseException(authException));
    }

    /** 过滤器调用路径：直接拿项目异常写 401 + code。 */
    public void commenceWithCode(HttpServletRequest req, HttpServletResponse res,
                                 AbstractBaseException tokenException) throws IOException {
        int code = tokenException != null ? tokenException.getCode()
                                          : CommonResultCode.UNAUTHORIZED.getCode();
        writeJson(res, HttpStatus.UNAUTHORIZED.value(), ApiResult.fail(code, messageOf(code)));
    }

    /** 沿 cause 链向上找第一个项目异常类型——只看最内层会把「过期」误判成「无效」（内层套着 JWT 库异常）。 */
    private AbstractBaseException findBaseException(Throwable exception) {
        Throwable t = exception;
        while (t != null) {
            if (t instanceof AbstractBaseException base) {
                return base;
            }
            t = t.getCause();
        }
        return null;
    }
}
```

JWT 校验器里先子类后父类（先捕父类会把过期吞成无效）：

```java
public JwtAuthentication verify(String token) {
    try {
        return verifier.verify(token);
    } catch (TokenExpiredException e) {                           // ① 先子类：过期
        throw new TokenExpiredException(CommonResultCode.EXPIRED_TOKEN, e);
    } catch (JWTVerificationException e) {                         // ② 后父类：其余一律无效
        throw new InvalidTokenException(CommonResultCode.INVALID_TOKEN, e);
    }
}
```

## 异步任务内异常模板（不传播，须就地处理）

```java
@Async
public void asyncExport(Long taskId) {
    try {
        doExport(taskId);
    } catch (Exception e) {
        // 异步异常不传播：不捕获即静默丢失，提交方与全局处理器都感知不到
        log.error("异步导出失败 [traceId={}]: taskId={}", TraceUtil.getTraceId(), taskId, e);
        markTaskFailed(taskId, e.getMessage());                    // 失败状态回写，别让任务永远「进行中」
    }
}
```

需要向提交方回传失败语义时走 Future 异常通道（`CompletableFuture<T>` 抛出后 `join()/get()` 处 rethrow），提交方再决定抛业务异常还是补偿，不在任务里一抛了之。

## 常见坑与正反例

### 过滤器抛的异常到不了 @RestControllerAdvice

- 反例：JWT 过滤器里直接抛 TokenExpiredException，冒泡成 Spring Boot 默认 500。
- 正例：过滤器内就地 try-catch，委托 AuthenticationEntryPoint 写 401 加业务码，不往外抛。

### 认证三码 catch 顺序错

- 反例：先 catch JWTVerificationException 父类，过期被当成无效，前端放弃刷新。
- 正例：先子类 TokenExpiredException 后父类，过期可刷新、无效清凭证、吊销提示别处登录。

### 只看最内层 cause 误判

- 反例：只看最外层或最内层异常类型，漏掉中间层的项目业务异常。
- 正例：沿 cause 链向上找第一个项目内异常类型。

### 异步任务异常被静默吞

- 反例：`@Async` 方法里抛异常不捕获，提交方和全局处理器都感知不到。
- 正例：任务体内 try-catch 记 ERROR 加 traceId，失败状态回写；要回传语义走 Future 通道。

### 新异常漏加 handler 落 500

- 反例：新通信异常语义该是 400 或 401，却没加 @ExceptionHandler，落 RuntimeException 兜底变 500。
- 正例：新增通信或系统级异常同步加专属 handler；业务码走业务异常自动 200 加 code。
