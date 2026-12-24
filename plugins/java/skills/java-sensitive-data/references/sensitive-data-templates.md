# 脱敏与加密自建模板

> 项目没有等价基建（Grep `@Desensitize`、`@Encrypt` 无命中）时，按本模板自建。两个模块平级互不依赖：只脱敏不加密（内部系统展示合规就够）或只加密不脱敏（接口不出敏感值）都合法，按需引入或建。装配注册不在本文件。类名和包名按项目改。

## 脱敏（输出层）

### 1. 策略枚举 + 字段注解

```java
/** 脱敏策略：内置典型格式 + CUSTOM 自定义。 */
public enum DesensitizeType {
    PHONE,       // 138****5678（留头 3 尾 4）
    ID_CARD,     // 110***********1234（留头尾）
    EMAIL,       // z***@example.com（local 部分打码）
    NAME,        // 张*（留姓）
    BANK_CARD,   // 6222***********1234
    ADDRESS,     // 前 6 位后打码
    CUSTOM       // 自定义 start/end 保留位数
}

@Target(ElementType.FIELD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Desensitize {
    DesensitizeType type();
    int start() default 0;      // CUSTOM 时保留前缀长度
    int end() default 0;        // CUSTOM 时保留后缀长度
}

/** 类级跳过：导出原始数据等场景显式声明。 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
public @interface DesensitizeIgnore { }
```

### 2. Jackson 序列化层拦截（不改内存值的关键）

```java
/** 装配阶段为带 @Desensitize 的字段注入脱敏序列化器。 */
public class DesensitizeSerializerModifier extends BeanSerializerModifier {

    @Override
    public List<BeanPropertyWriter> changeProperties(SerializationConfig config,
                                                     BeanDescription beanDesc,
                                                     List<BeanPropertyWriter> properties) {
        if (beanDesc.getClassInfo().hasAnnotation(DesensitizeIgnore.class)) {
            return properties;                       // 类级跳过
        }
        for (BeanPropertyWriter writer : properties) {
            Desensitize anno = writer.getAnnotation(Desensitize.class);
            if (anno != null) {
                // assignSerializer 返回 void + 泛型要 raw 转换
                writer.assignSerializer(new DesensitizeSerializer(anno));
            }
        }
        return properties;
    }
}

/** 脱敏序列化器：序列化时打码，null 直通。 */
public class DesensitizeSerializer extends JsonSerializer<String> {

    private final Desensitize anno;

    public DesensitizeSerializer(Desensitize anno) { this.anno = anno; }

    @Override
    public void serialize(String value, JsonGenerator gen, SerializerProvider sp) throws IOException {
        if (value == null) {
            gen.writeNull();
            return;
        }
        if (DesensitizeContext.isSuppressed()) {     // 线程级开关：块内输出明文
            gen.writeString(value);
            return;
        }
        gen.writeString(mask(value, anno));
    }

    private String mask(String value, Desensitize anno) {
        return switch (anno.type()) {                // 按策略打码；CUSTOM 用 start/end
            case PHONE -> value.replaceAll("(\\d{3})\\d{4}(\\d{4})", "$1****$2");
            // …… 其余策略
            default -> value;
        };
    }
}
```

注册到容器 ObjectMapper（非 web 库纯净写法，见 `java-autoconfigure`「何时抽公共库」）：

```java
@Bean
InitializingBean desensitizeRegistrar(ObjectMapper objectMapper) {
    return () -> objectMapper.registerModule(new SimpleModule()
            .setSerializerModifier(new DesensitizeSerializerModifier()));
}
```

### 3. 线程级开关（API 封闭，try-finally 强制清理）

```java
/** 线程级动态开关：runWithout... 块内输出明文，块外恢复。 */
public final class DesensitizeContext {

    private static final ThreadLocal<Boolean> SUPPRESSED = ThreadLocal.withInitial(() -> false);

    public static void runWithoutDesensitize(Runnable runnable) {
        SUPPRESSED.set(true);
        try {
            runnable.run();
        } finally {
            SUPPRESSED.remove();                     // 强制清理：异常路径不泄漏
        }
    }

    public static <T> T runWithoutDesensitize(Supplier<T> supplier) {
        SUPPRESSED.set(true);
        try {
            return supplier.get();
        } finally {
            SUPPRESSED.remove();
        }
    }

    public static boolean isSuppressed() { return SUPPRESSED.get(); }

    private DesensitizeContext() { }
}
```

## 加密（存储层）

### 1. 字段注解 + 算法枚举

```java
@Target(ElementType.FIELD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Encrypt {
    Algorithm algorithm() default Algorithm.SM4_GCM;
    String keyId() default "default";
}

public enum Algorithm {
    SM4_GCM      // Bouncy Castle 国密；IV 每次随机 12 字节
}
```

### 2. 密钥 SPI（可换 KMS，密钥不进日志）

```java
/** 密钥提供 SPI：默认从配置读，可换 KMS 实现。 */
public interface KeyProvider {
    SecretKey getKey(String keyId);
}

public class ConfigKeyProvider implements KeyProvider {
    private final Map<String, String> base64Keys;    // 配置注入，含 default 与 blind（HMAC）

    @Override
    public SecretKey getKey(String keyId) {
        String b64 = base64Keys.get(keyId);
        if (b64 == null) {
            throw new SystemException(CommonResultCode.ENCRYPT_KEY_MISSING);  // 只报缺 key，不回显内容
        }
        return new SecretKeySpec(Base64.getDecoder().decode(b64), "AES");
    }
}
```

### 3. 加密 TypeHandler（写加密读解密，null 直通）

```java
/** 加密列 TypeHandler：写库前加密、读库后解密；继承覆盖 algorithm/keyId 支持多密钥字段。 */
public class EncryptTypeHandler extends BaseTypeHandler<String> {

    protected Algorithm algorithm() { return Algorithm.SM4_GCM; }
    protected String keyId() { return "default"; }

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, String parameter, JdbcType jdbcType)
            throws SQLException {
        ps.setString(i, cipher().encrypt(parameter));       // 写：明文 → 密文（IV 随机）
    }

    @Override
    public String getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return decryptSafely(rs.getString(columnName));     // 读：密文 → 明文，失败按策略降级
    }

    private String decryptSafely(String cipherText) {
        if (cipherText == null) { return null; }
        try {
            return cipher().decrypt(cipherText);
        } catch (Exception e) {
            // NULL 策略：告警只记列名/异常类型，不记明文/密文/密钥；返回 null 不阻断
            // THROW 策略（轮换期）：抛 SystemException
            log.warn("解密失败降级为 null: type={}", e.getClass().getSimpleName());
            return null;
        }
    }

    private CipherService cipher() { /* 取单例 CipherService(KeyProvider) */ return null; }
}
```

> 依赖版本注意：`BaseTypeHandler` 用 mybatis **3.5.x**（泛型版），别拿父 pom 里 mybatis-spring-boot-starter 的版本属性当 core 版本（3.0.x 非泛型、方法签名不同，编译即报错）。

### 4. 盲索引 TypeHandler（精确匹配专用）

```java
/** 盲索引：HMAC(明文) 存哈希列——查询参数经同一 handler 转哈希，WHERE phone_blind_index = ? 命中。 */
public class BlindIndexTypeHandler extends BaseTypeHandler<String> {

    @Override
    public void setNonNullParameter(PreparedStatement ps, int i, String parameter, JdbcType jdbcType)
            throws SQLException {
        ps.setString(i, hmac(parameter));            // HMAC-SM3/SHA256 + blind 密钥，确定性输出
    }

    @Override
    public String getNullableResult(ResultSet rs, String columnName) throws SQLException {
        return rs.getString(columnName);             // 读出来就是哈希，无「解密」语义
    }
}
```

### 5. 多密钥/多算法字段

```java
/** 继承覆盖即可——@TableField(typeHandler=X.class) 只给类名带不了参数。 */
public class StrongEncryptTypeHandler extends EncryptTypeHandler {
    @Override protected Algorithm algorithm() { return Algorithm.SM4_GCM; }
    @Override protected String keyId() { return "strong"; }   // 高敏字段独立密钥
}

// PO：
@TableField(typeHandler = StrongEncryptTypeHandler.class)
@Encrypt(keyId = "strong")
private String idCard;
```

## 常见坑与正反例

### 内存态被改成掩码

- 反例：查询后把 phone 字段 set 成 `138****5678` 再返回，缓存、equals、二次写库全被污染。
- 正例：内存始终明文，脱敏只在 Jackson 序列化那一刻，原对象不动。

### 对加密列做唯一索引或等值查询

- 反例：加密列上建唯一索引或 `WHERE phone = #{phone}`，随机 IV 使每次密文不同，比较必然不等、唯一约束必冲突。
- 正例：另存盲索引列，`WHERE phone_blind_index = ?` 精确查，唯一约束建在盲索引列上。

### XML 手写 SQL 绕过加密

- 反例：`<if test="phone != null">AND phone = #{phone}</if>`，`#{}` 不带 typeHandler，直接写明文。
- 正例：`AND phone_blind_index = #{phone, typeHandler=...BlindIndexTypeHandler}`，或改用 `LambdaQueryWrapper`。

### 脱敏当访问控制

- 反例：无权看手机号的接口，Vo 里仍放 phone 只返回掩码。
- 正例：无权看的字段根本不放进 Vo，脱敏只管展示层打码。

### 线程级开关泄漏 ThreadLocal

- 反例：手动 `DesensitizeContext.setX(true)` 后忘清，线程池复用污染下一个请求。
- 正例：走 `runWithout(块)` API，内部 try-finally 清理。
