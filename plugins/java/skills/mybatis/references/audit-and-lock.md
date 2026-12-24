# 审计字段自动填充 + 乐观锁 + 软删除

## 标准审计字段

表内统一一组审计列（列 snake_case、字段 camelCase）：

| 列 | 字段 | fill | 语义 |
| --- | --- | --- | --- |
| created_at | createdAt | INSERT | 创建时间 |
| created_by | createdBy | INSERT | 创建人（当前用户编码，未登录 null） |
| updated_at | updatedAt | INSERT_UPDATE | 更新时间 |
| updated_by | updatedBy | INSERT_UPDATE | 更新人 |
| deleted | deleted | INSERT | 软删除 0/1（@TableLogic） |
| record_ver | recordVer | INSERT | 乐观锁版本号，初值 1（@Version） |

只增、只改少量字段的表可豁免 update 侧与 version 字段。

- 例：只增、只改某状态列的表不设 updated_by、updated_at、record_ver。
- 删减时 PO 注释说明原因：不为没必要的表背乐观锁、审计更新成本。

## MetaObjectHandler（项目自建）

```java
public class MybatisPlusMetaObjectHandler implements MetaObjectHandler {

    @Override
    public void insertFill(MetaObject metaObject) {
        // 当前用户编码从项目安全上下文取（未登录返回 null），同一请求只读一次复用引用
        String currentUserCode = SecurityUtils.getCurrentUserCodeOrNull();

        // insert 同时填 create + update 侧
        strictInsertFill(metaObject, "createdAt", LocalDateTime.class, LocalDateTime.now());
        strictInsertFill(metaObject, "createdBy", String.class, currentUserCode);
        strictInsertFill(metaObject, "updatedAt", LocalDateTime.class, LocalDateTime.now());
        strictInsertFill(metaObject, "updatedBy", String.class, currentUserCode);

        // deleted=0 软删除默认未删态；recordVer=1 乐观锁初值，后续更新由 MP 版本号校验防并发覆盖
        strictInsertFill(metaObject, "deleted", Integer.class, 0);
        strictInsertFill(metaObject, "recordVer", Integer.class, 1);
    }

    @Override
    public void updateFill(MetaObject metaObject) {
        String currentUserCode = SecurityUtils.getCurrentUserCodeOrNull();
        strictUpdateFill(metaObject, "updatedAt", LocalDateTime.class, LocalDateTime.now());
        strictUpdateFill(metaObject, "updatedBy", String.class, currentUserCode);
    }
}
```

- insert 同时填 create 加 update 侧：四条审计加 deleted、recordVer 全填。
- update 只填 update 侧：不触碰 create 侧（createdAt、createdBy 原值保留）与 deleted、recordVer。
- strict 语义：字段非 null 时不覆盖（strictFillStrategy 默认仅在字段为 null 时填）。
  - updateFill 对已有 updated_by 的记录不动。
- 字段名要与 PO `@TableField(fill=...)` 的 Java 字段名一一对应，否则 strictFill 找不到 TableInfo 元数据不生效。
- 注册为 Bean 见 [config.md](config.md)。

## PO 注解

```java
/** 主键：雪花 ID，MP 生成，不依赖 DB 自增 */
@TableId(value = "id", type = IdType.ASSIGN_ID)
private Long id;

@TableField(value = "created_by", fill = FieldFill.INSERT)
private String createdBy;

@TableField(value = "updated_by", fill = FieldFill.INSERT_UPDATE)
private String updatedBy;

@TableField(value = "created_at", fill = FieldFill.INSERT)
private LocalDateTime createdAt;

@TableField(value = "updated_at", fill = FieldFill.INSERT_UPDATE)
private LocalDateTime updatedAt;

/** 乐观锁版本号 */
@TableField(value = "record_ver", fill = FieldFill.INSERT)
@Version
private Integer recordVer;

/** 软删除 */
@TableField(value = "deleted", fill = FieldFill.INSERT)
@TableLogic
private Integer deleted;
```

- @Version 加 record_ver 是乐观锁：更新时 MP 自动 `WHERE ... AND record_ver = ?`，成功后代 +1。
  - 版本不符影响行数为 0，防并发覆盖。
  - 更新路径必须走 `updateById`、`update`（经乐观锁插件）。
- @TableLogic 加 deleted 是软删除。
  - `removeById`、`removeByIds`、`delete(wrapper)` 自动转 `UPDATE ... SET deleted=1`。
  - 查询自动拼 `AND deleted=0`。
- `IdType.ASSIGN_ID`：雪花 ID 由 MP 内置生成。
  - 雪花 ID 出参到前端注意 JS 精度丢失，序列化为 String。
- 所有 `@TableField` 显式给 value（snake_case 列名），禁依赖驼峰隐射。

## 兜底语义

- 未登录用户：createdBy/updatedBy 填 null（不抛异常），deleted/recordVer/时间照填。
- 禁业务代码手动 set 审计字段（MetaObjectHandler 统一）。

## 验证清单

- [ ] PO fill 注解字段与 strictFill 声明一一对应（不一致静默不生效）。
- [ ] 雪花 ID 出参序列化为 String（JS 精度）。

## 踩坑与正反例

- 反例：业务代码手动 `set(createdBy, ...)`。后果：与 MetaObjectHandler 双写，口径不一致。正例：全部交给处理器自动填充。
- 反例：PO `@TableField(fill=...)` 的 Java 字段名与 strictFill 声明的字段名不一致。后果：strictFill 找不到 TableInfo 元数据，静默不填充。正例：字段名逐字对应。
- 反例：乐观锁更新走自定义 SQL，绕开 `updateById`/`update`。后果：不经乐观锁插件，不加 `AND record_ver = ?`，防不住并发覆盖。正例：更新路径走 `updateById`、`update`。
- 反例：软删除表用物理 `delete`。后果：丢历史、破坏 `@TableLogic` 语义。正例：`removeById`/`delete(wrapper)` 由 `@TableLogic` 转软删。
