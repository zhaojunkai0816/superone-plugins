# 工具类选用（优先成熟实现，非必要不自造）

选用优先级。新增工具能力前，按优先级查现成的，找到就不自建：

| 优先级 | 包 | 典型场景 |
| --- | --- | --- |
| 1 | JDK `java.util` / `java.time` / `java.util.stream` | 集合 / 时间 / 流操作 |
| 2 | Spring `org.springframework.util.*` | `CollectionUtils.isEmpty`、`StringUtils` |
| 3 | Apache Commons（`commons-lang3` / `commons-collections4`） | `StringUtils`（更全）、集合工具 |
| 4 | 项目已有（base / util 包） | 项目聚合工具 |

何时可自建。仅项目特定业务模型 / 格式约定 / facade 聚合才自建：

- 业务格式约定（traceId 生成规则、标准日期格式常量）。
- facade 聚合（封装第三方库如 EasyExcel / yauaa 的统一入口）。
- 业务模型工具（项目特有的 JSONB / 扩展属性解析）。

纯重复的（与社区库 1:1）迁移删除。

反向禁用：

- 反例：引入大而全的工具包（如 hutool）做字符串 / 集合判空。
- 正例：字符串判空 / trim 用 `org.apache.commons.lang3.StringUtils`（`isBlank` / `isNotBlank` / `trim`，null-safe）；集合判空用 `org.springframework.util.CollectionUtils.isEmpty`（commons-lang3 只有数组版 `ArrayUtils`，集合判空走 Spring 零新增依赖）。
- 踩坑：大而全工具包引入 JWT / 加密 / HTTP 等无关能力，违背工具最小化。
- 反例：跨服务 / 跨模块抄一份逐字相同的通用工具，公共包改了下游不跟，维护面翻倍。
- 正例：通用工具先 Grep 公共包 / base 有无同名，有就用、别自建。
