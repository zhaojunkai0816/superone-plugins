---
name: java-validation
description: "当用户给 Request/Vo/QO 字段加校验、用 jakarta validation、选校验注解、做分组校验，或要自定义校验约束注解时加载。"
user-invocable: false
paths:
  - "**/*.java"
---

# Java 入参校验与自定义约束注解

入参校验只放在 web 层边界。能用 jakarta 内置注解表达的用内置，内置表达不了的业务规则自己写一个约束注解，禁把规则散写成 if。

## 只在 web 层入参校验

| 层 | 用 jakarta validation | 说明 |
| --- | --- | --- |
| web（Request、Vo、QO） | 用 | Controller 方法参数标 `@Valid` |
| domain、biz | 不用 | 领域校验走业务代码，抛业务异常，不经 jakarta validation |
| infra | 不用 | 仓储层不校验入参 |

校验失败的 400 响应由全局异常处理器统一处理，`MethodArgumentNotValidException` 与 `BindException` 双路转换归 `java:java-error-handling`。

## 内置注解优先，不造等价物

- 非空三件套：`@NotNull`（对象）、`@NotBlank`（字符串非空白）、`@NotEmpty`（集合、数组、字符串非空）。
- 格式与值域：`@Size`、`@Pattern`、`@Email`、`@Min`、`@Max`、`@Positive`、`@PositiveOrZero`。
- 格式注解对 `null` 一律放行，非空才校验。必填与否交给非空注解，别让格式注解兼任必填：

```java
@NotBlank
@Pattern(regexp = "^1[3-9]\\d{9}$")
private String phone;   // null 由 @NotBlank 拦，非空时 @Pattern 校验格式
```

- 集合元素级联必须写 `List<@Valid T>`，只在外层标 `@Valid` 不够。

## 自定义约束注解：内置表达不了时

内置注解覆盖不了业务规则（手机号、身份证、枚举 code、值域、日期格式）时，定义一个约束注解加校验器，禁把同一规则散写成多段 if：

```java
@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = PhoneValidator.class)
public @interface Phone {
    String message() default "手机号格式不正确";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
```

校验器实现 `ConstraintValidator`，`null` 返回 `true`，非空才判：

```java
public class PhoneValidator implements ConstraintValidator<Phone, String> {
    private static final Pattern P = Pattern.compile("^1[3-9]\\d{9}$");
    @Override
    public boolean isValid(String value, ConstraintValidatorContext ctx) {
        return value == null || P.matcher(value).matches();
    }
}
```

- `message()`、`groups()`、`payload()` 三个成员必须齐，缺任一个 Bean Validation 启动即报错。
- `null` 一律放行，必填交给 `@NotBlank` 这类非空注解，格式注解只管「填了就合法」。
- 失败要列出合法值集合时，用 `ctx.buildConstraintViolationWithTemplate(...)` 自定义消息，别只回一句不合法。
- 枚举 code 校验器读 `getCode()`，入参 Integer 或 String 都能兜住。别和持久层的 `@EnumValue`（MyBatis-Plus 的 DB 映射注解）混为一谈，两者同名不同义。
- 注解放 web 模块的校验包，随 web 基建分发，业务模块直接可用。

## 分组校验

新增、更新、删除复用同一 DTO 时，用方法参数级 `@Validated(分组.class)`，不用类级 `@Validated`；字段注解配 `groups`：

```java
@NotNull(groups = Update.class)
private Long id;
```

- 分组接口自定义即可（`Create`、`Update`、`Delete`），放在 web 校验包。
- 自定义注解与内置注解的 `groups` 属性同样支持。
- 坑：Bean Validation 的 groups 不随 `@Valid` 级联传递，嵌套对象按 Default 组校验。跨组级联必须写 `@ConvertGroup(from = Default.class, to = Update.class)`，漏了它，嵌套对象的分组注解静默不生效。

## 验证清单

- [ ] 校验注解只出现在 web 层入参，domain、biz、infra 不标。
- [ ] 格式注解对 null 放行，必填交给非空注解。
- [ ] 集合元素级联写了 `List<@Valid T>`。
- [ ] 自定义约束注解三成员齐全，validator 对 null 返回 true。
- [ ] 嵌套对象跨组校验标了 `@ConvertGroup`。
