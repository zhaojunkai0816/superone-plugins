# DAO 层单测

## PageUtil：纯逻辑单测

不起 Spring 容器，纯 JUnit + AssertJ，`@Nested` + 中文 `@DisplayName` 分组，方法名 snake_case 语义化：

```java
@DisplayName("PageUtil 分页工具")
class PageUtilTest {

    @Nested
    @DisplayName("createPage(两参)：默认上限 10/100")
    class CreatePageTwoArgs {

        @Test
        @DisplayName("pageSize 为 null 时回退到默认 10")
        void createPage_whenPageSizeNull_sizeIsDefault10() {
            Page<Object> page = PageUtil.createPage(3, null);
            assertThat(page.getSize()).isEqualTo(10L);
        }

        @Test
        @DisplayName("pageSize 超过 100 时钳制到 100")
        void createPage_whenPageSizeOver100_cappedTo100() {
            Page<Object> page = PageUtil.createPage(1, 999);
            assertThat(page.getSize()).isEqualTo(100L);
        }
    }

    @Nested
    @DisplayName("createPageResult：IPage → PageResult 透传")
    class CreatePageResult {

        @Test
        @DisplayName("正常分页数据透传且总页数计算正确")
        void createPageResult_normalData_passedThrough() {
            Page<String> page = new Page<>(2L, 10L);
            page.setTotal(25L);
            page.setRecords(List.of("a", "b", "c"));

            PageResult<String> result = PageUtil.createPageResult(page);

            // 期望值独立计算，不复用被测内部逻辑：25/10=2 余 5 → 3 页
            assertThat(result.getPages()).isEqualTo(3L);
            assertThat(result.getRecords()).containsExactly("a", "b", "c");
        }

        @Test
        @DisplayName("total 恰好整除 pageSize 时无余页")
        void createPageResult_exactDivision_noExtraPage() {
            Page<String> page = new Page<>(1L, 10L);
            page.setTotal(20L);
            page.setRecords(List.of());

            PageResult<String> result = PageUtil.createPageResult(page);
            assertThat(result.getPages()).isEqualTo(2L);
        }
    }
}
```

- 期望值独立计算（pages 手算，不复用 `calculatePages`）：避免测试与被测共享同一套逻辑自我印证。
- 覆盖 null / 越界 / 上限钳制 / 整除 / 空结果各分支。

## MetaObjectHandler：需注册 TableInfo

`strictInsertFill/strictUpdateFill` 依赖 MyBatis-Plus 的 TableInfo（按实体 `@TableField(fill)` 元数据判定），被测实体带 `@TableName + @TableField(fill=...)`，并在启动时注册：

```java
@BeforeAll
static void registerTableInfo() {
    MybatisConfiguration configuration = new MybatisConfiguration();
    MapperBuilderAssistant assistant = new MapperBuilderAssistant(configuration, "");
    TableInfoHelper.initTableInfo(assistant, AuditEntity.class);
}
```

- 测试实体字段名与处理器 strictFill 声明一一对应（createdAt、createdBy、updatedAt、updatedBy、deleted、recordVer）。
- 当前用户经安全上下文注入：构造带 userCode 的认证对象 set 进 SecurityContextHolder；测未登录分支时清空上下文。
- MetaObject 用 `SystemMetaObject.forObject(entity)` 包装。

- insertFill：已登录时 createdBy、updatedBy 为当前用户，deleted 为 0，recordVer 为 1，时间字段非空。
  - 未登录时 user 字段为 null，但 deleted、recordVer 照填。
- updateFill：只填 update 侧，create 侧原值不被覆盖。
  - strict 语义：updatedBy 已有非空值不被覆盖。
  - 不触碰 deleted、recordVer（仍为 null）。

## TypeHandler：mock JDBC 三件套

PreparedStatement / ResultSet / CallableStatement 全部 mock（Mockito），不起 DB：

```java
@ExtendWith(MockitoExtension.class)
class ExtAttrsTypeHandlerTest {

    private ExtAttrsTypeHandler handler;

    @BeforeEach
    void setUp() {
        handler = new ExtAttrsTypeHandler();
    }

    @Test
    @DisplayName("非空 Map 序列化为 JSON 字符串写入 PreparedStatement")
    void setNonNullParameter_normalMap_writesJson(@Mock PreparedStatement ps) throws SQLException {
        Map<String, Object> attrs = new LinkedHashMap<>();
        attrs.put("env", "prod");
        attrs.put("weight", 5);

        handler.setNonNullParameter(ps, 2, attrs, JdbcType.VARCHAR);

        verify(ps).setString(2, "{\"env\":\"prod\",\"weight\":5}");
    }

    @Test
    @DisplayName("空 Map 视为 null，调用 setNull")
    void setNonNullParameter_emptyMap_setsNull(@Mock PreparedStatement ps) throws SQLException {
        handler.setNonNullParameter(ps, 1, Map.of(), JdbcType.VARCHAR);
        verify(ps).setNull(1, JdbcType.VARCHAR.TYPE_CODE);
    }

    @Test
    @DisplayName("按列名读取合法 JSON 返回 Map")
    void getNullableResult_byColumnName_parses(@Mock ResultSet rs) throws SQLException {
        when(rs.getString("ext")).thenReturn("{\"env\":\"dev\",\"port\":8080}");

        Map<String, Object> result = handler.getNullableResult(rs, "ext");

        assertThat(result).containsEntry("env", "dev").containsEntry("port", 8080);
    }

    @Test
    @DisplayName("null 值返回 null")
    void getNullableResult_nullString_returnsNull(@Mock ResultSet rs) throws SQLException {
        when(rs.getString("ext")).thenReturn(null);
        assertThat(handler.getNullableResult(rs, "ext")).isNull();
    }

    @Test
    @DisplayName("非法 JSON 抛出 SQLException")
    void getNullableResult_invalidJson_throws(@Mock ResultSet rs) throws SQLException {
        when(rs.getString("ext")).thenReturn("{not-json");

        assertThatThrownBy(() -> handler.getNullableResult(rs, "ext"))
                .isInstanceOf(SQLException.class)
                .hasMessageContaining("Failed to deserialize");
    }
}
```

覆盖：写入侧（非空 Map→JSON、空 Map/null→setNull）、读取侧（按列名/列下标/CallableStatement、null/空串/空白→null、非法 JSON→SQLException）。

## 验证清单

- [ ] PageUtil 单测期望值独立计算（不复用被测内部逻辑）。
- [ ] MetaObjectHandler 单测启动时注册 TableInfo。
- [ ] TypeHandler 单测 mock JDBC 三件套。

## 踩坑与正反例

- 反例：分页工具单测复用被测的 `calculatePages` 算期望值。后果：测试与被测共享逻辑、自我印证，测不出错。正例：期望值手算。
- 反例：审计填充器测试的实体不带 `@TableName`/`@TableField(fill)`。后果：strictFill 依赖 TableInfo 元数据，测不出真实行为。正例：实体带注解并在 `@BeforeAll` 注册 TableInfo。
- 反例：TypeHandler 测试起真实 DB。后果：慢且不稳。正例：mock JDBC 三件套，断言 setString/setNull 与解析结果。
