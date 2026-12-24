# 用例设计指引（按接口类型：写操作 · 状态切换 · 查询 · 字段校验）

> 八步推导法（见 [dev-workflow.md](../dev-workflow.md)）定下用例集后，按当前接口类型选读本文件对应节；负向直调 AO、动态 message 用 contains、自建自清三条纪律全文通用。

## 前置：用例与需求追踪（ID 纪律）

- 每个用例用 `@pytest.mark.ac(...)` 标注 AC ID（如 `@pytest.mark.ac("ORDER-003-ac5")`），只标本用例直接证明的 AC（通常 1 条，最多 2–3 条）。
- docstring 只写契约一句话与失败锚点（这条断言红了说明什么回归），不写 AC ID，不复述用例名或操作步骤。
- ID 写全（域前缀），禁裸 `AC5` / `§4.1` / 过程语言（二轮 / 拍板 / 待确认），不写 URL / 链接。
- 不关联 AC 的用例用原生 `def test_...`，不硬挂标注；需求 → 用例的追溯矩阵由 `@pytest.mark.ac` 标注汇总生成，不手维护第二份。

## 写操作（新增 / 修改 / 删除）

> 适用：`@PostMapping` 写入类接口（接口只允许 GET / POST），管写操作特有契约（重复/唯一性、不存在 id、批量、乐观锁），字段级校验矩阵见「字段校验」。

## 写操作用例集模式

- [ ] 正向：走 Service 建一条，验业务终态（能查回、字段对）。
- [ ] 字段参数化：每个校验注解一组参数（矩阵见「字段校验」）。
- [ ] 重复/唯一性：建一条再建同唯一键，期望失败（见下）。
- [ ] 不存在 id：改/删不存在的 id，测后端实际契约（报错 or 静默成功）。
- [ ] 批量契约：`List<Entity>` 入参的取首/整批/空列表。
- [ ] 乐观锁 `ver`（若实体带）：ver 不匹配期望失败。

## 字段参数化（指向「字段校验」）

字段级「校验注解 → 参数组 → 期望」矩阵以「字段校验」节的映射表为单一真相源。写操作场景套用要点：

- 参数组只测注解声明过的边界，后端没声明校验的字段进「字段校验」的 skip 策略。
- 负向直调 AO（不走 Service）：

```python
@pytest.mark.parametrize(
    ("desc", "username"),
    [("空字符串", ""), ("纯空格", "   ")],
    ids=["empty", "blank"],
)
@allure.title("创建用户：username 非空校验——{desc}")
def test_create_username_invalid(self, user_ao, user_factory, desc, username):
    request = user_factory.build_create_request(username=username)
    result = user_ao.create(request)          # 负向直调 AO
    check_failed(result)
    check_msg_contains(result, "用户名")
```

## 重复 / 唯一性

- 建一条 → 再建同唯一键（同 username / 同 code）→ 期望失败，断「已存在」语义 code。
- 陷阱：唯一索引含软删标志。后端唯一索引是 `(username, deleted)` 且删除是物理删时，软删后同值可再建。
  - 索引不含 `deleted` 而删除是软删（`deleted=1` 仍在表里）时，同值重建撞唯一索引返回 500。
  - 先用 DB 断言或 Grep 后端 DDL 确认索引构成，再决定期望值，别凭感觉写「应该能重建」。
- 唯一性冲突的 message 常是数据库异常透传（不带业务 code），这类用 `xfail(strict=False)` 或只断失败。

## 不存在 id

- 修改/删除不存在的 id（如 `999999999`）：
  - 后端有校验 → 期望失败 + 「不存在」语义 code。
  - 后端无校验（update 影响 0 行也返回成功）→ 测实际契约，断成功 + DB 断言确认没写进脏数据。写用例前 grep 后端 Service 确认走哪条路。

## 批量契约（`List<Entity>` 入参）

后端批量接口的实际行为三种可能，grep 实现确认后测实际行为：

| 后端实现 | 契约 | 用例 |
| --- | --- | --- |
| 循环逐条处理 | 整批生效 | 传 2 条验 2 条都生效 |
| `selectByIds(...).get(0)` / `list.get(0)` | 只处理首元素 | 传 2 个 id 验只有第一个被改（这是契约不是 bug 时记入用例注释） |
| 先校验再全删 | 原子性 | 传「1 个存在 + 1 个不存在」验整批失败（若后端如此） |

- 空列表 `[]`：期望失败（多数后端 `@NotEmpty` 拦）或静默成功，测实际契约。

## 乐观锁 `ver`（若实体带）

- 流程：查详情拿 `ver` → 携带正确 `ver` 修改 → 成功且 `ver+1`。
- 并发语义：旧 `ver` 再改一次 → 期望失败（「数据已被修改」类 code）。
- 缺 `ver` / `ver=-1`：测后端实际行为，有的框架当作无条件更新（契约漏洞），用例如实记录并标注。

## 断言选择速查

- 正向 → Service（隐式硬断言）+ 终态查询断言。
- 负向 → 直调 AO + `check_failed(code)` + `check_msg_contains`（动态 message 禁精确等）。
- 落库终态（软删/审计字段）→ DB 只读断言（见 [assertion-rules.md](../assertion-rules.md) 的 DB 只读断言节）。

## 写操作反例

- 反例：负向用例走 Service，被 Service 内硬断言挡掉，测不到负向契约。
- 反例：参数化只测非法值不测边界合法值（`@Size(min=2)` 只测 1，min/max 双侧都要过）。
- 反例：批量接口只传单元素，测不出取首/整批契约差异。

## 状态切换（启用 / 禁用 / 发布 / 归档）

> 适用：改变实体状态的接口（`updateStatus` / `enable` / `disable` / `publish` 等），坑集中在批量语义、幂等、前置状态三点。

## 状态切换用例集模式

- [ ] 正向切换：建数据 → 切换 → 验终态（status 变了）。
- [ ] 幂等：同一状态再切一次 → 测后端实际契约（成功 or 报「已处于该状态」）。
- [ ] 前置状态：从「不该能切的状态」发起切换 → 测后端是否拦截。
- [ ] 批量切换：多 id 的实际批量语义（见下「selectByIds.get(0) 陷阱」）。
- [ ] 不存在 id：切换不存在的 id → 按后端实际契约断言。

## 核心陷阱：`selectByIds.get(0)`（只处理首元素）

后端批量状态切换常见实现：

```java
// 后端 Service 疑似实现
entity = selectByIds(idList).get(0);   // ← 只取第一个
entity.setStatus(target);
updateById(entity);
```

测试要做的：传 2 个 id，断言只有第一个被切换（第二个 status 不变）。这是测后端实际契约而非测理想行为，团队判定是 bug 时用例先按实际行为断言并标 `@allure.issue` 关联缺陷，修复后再翻期望值。

```python
def test_disable_batch_only_first(self, user_service, user_ao, user_factory):
    with allure.step("建两个启用用户"):
        id_a = user_service.create()["id"]
        id_b = user_service.create()["id"]
    with allure.step("批量禁用两个 id"):
        user_ao.update_status([int(id_a), int(id_b)], 0)   # 直调 AO（契约验证不走 Service 假设）
    with allure.step("断言批量语义：只有首个被禁用"):
        check_field_equals(user_ao.get_by_id(id_a), "status", 0)
        check_field_equals(user_ao.get_by_id(id_b), "status", 1)   # 未被切换
```

> 先 grep 后端确认批量实现（`get(0)` / 循环 / 流式），按实际语义写期望值。

## 幂等（重复切换）

- 已禁用再禁用：后端静默成功（幂等设计）或报「已禁用」业务错，两种都是合法契约，grep 后端前置状态校验按实际断言。
- 已禁用再启用再禁用：状态往返一轮，验终态正确（防「状态机单向」实现）。

## 前置状态依赖（按确定性分类处理）

「草稿才能发布」「启用才能归档」这类前置状态校验属于八步法第 4 步的状态依赖类：

- 断言只到「失败」（`check_failed`），不硬等 message，前置状态文案跨环境最不稳。
- 构造非法前置状态的方式：直接用 AO 绕过业务流把数据拧到非法状态（如直调删除接口制造「已删除再启用」），比凑业务路径快。

## 状态断言：选 API 还是 DB

| 场景 | 断言手段 |
| --- | --- |
| 详情/列表接口返回 status | API 断言（`check_field_equals(path, "status", 0)`），首选 |
| 切换接口返回体不含新状态 | 切换后再查详情断终态（两步） |
| status 与软删/审计字段联动（禁用同时 `deleted=1`？） | DB 只读断言（见 [assertion-rules.md](../assertion-rules.md) 的 DB 只读断言节） |
| 怀疑「响应说成功但库里没改」 | DB 断言兜底验证（API 不可信场景） |

## 数据清理

状态切换用例会把数据拧到中间态，收尾 `finally` 里删除自建数据，别把「已禁用」残留给后续用例当前置（下个用例假设「新建即启用」会被污染）。

## 状态切换反例

- 反例：批量切换只传 1 个 id，永远测不出 get(0) 陷阱。
- 反例：幂等用例硬等「已禁用」message（状态依赖文案跨环境不稳）。
- 反例：切换后只断响应 success 不验终态。

## 查询（分页 / 列表 / 详情 / 标量）

> 适用：只读接口。查询没有「负向业务校验」主战场，重心在结构契约、边界、空结果。

## 查询用例集模式

- [ ] 有数据正向：预置 ≥1 条匹配数据，断结构 + total。
- [ ] 无匹配：断空结果契约（`total == 0` + 空 records，不是报错）。
- [ ] 过滤条件参数化：每个过滤字段「命中 / 不命中」两组。
- [ ] 分页边界：page 语义、超界、pageSize 边界。
- [ ] 详情不存在 id：404 语义 / 空对象 / 报错，测实际契约。
- [ ] 标量接口：项目响应包装类泛型（示例 `ApiResult[T]`）直接断值。

## 核心纪律：断结构，不只断 code

查询用例的主断言是响应结构契约，不是「接口返回成功」：

```python
def test_page_default(self, user_service, user_ao):
    user_service.create()   # 前置建一条（走 Service 隐式信任硬断言）
    result = user_ao.page(PageRequest(page_num=1, page_size=10))
    check_success(result)
    check_field_exists(result, "data.records")        # 结构存在
    check_list_length(result, "data.records", None, at_least=1)   # 有数据
    check_field_type(result, "data.total", int)       # 类型契约
    check_field_exists(result, "data.records.0.userCode")   # 元素字段契约
```

> 反例：只 `check_success` 的查询用例等于没测（接口删掉 records 字段照样绿）。

## total 语义

- 预置数据 + 命中过滤 → `total ≥ 1`，用 ≥ 不用 ==，并行/残留数据下 == 会 flaky。
- 无匹配 → `total == 0` 且 `records == []`（断「空列表」而非「null」，两者契约不同，测后端实际返回）。
- total 是「过滤后总数」还是「当前页条数」，用分页翻页用例验证（page=1 和 page=2 的 total 应一致）。

## 分页边界

| 输入 | 期望（按后端实际契约校准） |
| --- | --- |
| `page=1, size=10`（默认页） | 正常返回 |
| `page=0` | 后端当第 1 页 or 报参数错，grep 校验注解确认 |
| 超界页（数据 2 条，`page=999`） | 空 records + total 不变，不报错 |
| `size=0` / 负数 | 后端 `@Min(1)` 拦 or 框架默认值，按实际 |
| 超大 `size=100000` | 后端有 `@Max` 上限则测越界；无上限的记契约风险 |
| 数据 > size | 翻页：page=2 返回剩余，无重复无遗漏（全量 id 对比） |

## 过滤条件参数化

- 每个过滤字段独立参数化：「命中值」（预置数据能查到）+「不命中值」（查不到但合法）。
- 组合过滤：抽 1~2 个高频组合（非全笛卡尔积）。
- 模糊匹配（LIKE）：前缀 / 中缀 / 特殊字符（`%`、`_`），特殊字符测后端是否转义（未转义是 bug，如实记录）。

```python
@pytest.mark.parametrize(
    ("desc", "keyword", "expect_hit"),
    [("命中用户名前缀", "autotest_u", True), ("不命中", "no_such_prefix_zzz", False)],
)
@allure.title("按关键字模糊查用户：{desc}")
def test_filter_keyword(self, user_ao, desc, keyword, expect_hit):
    result = user_ao.page(PageRequest(keyword=keyword))
    if expect_hit:
        check_field_min(result, "data.total", 1)
    else:
        check_field_equals(result, "data.total", 0)
```

## 详情接口

- 存在 id：断全字段契约，建时传入什么查回应是什么（双向断言）。
- 不存在 id：后端可能返回 `data=null` + 成功码、业务错「不存在」或 404，grep 后端实现按实际契约断言，别按 REST 教科书猜。
- 越权 id（别人的数据）：有归属校验则期望查不到，无校验则记 IDOR 契约风险（越权矩阵归 pytest 编排，不放查询用例）。

## 标量接口（`data` 是 bool / int / str）

- 直接用项目响应包装类泛型 `ApiResult[T]`（如 `ApiResult[bool]`），禁为标量造空 `XxxResponse`（见 [architecture.md](../architecture.md) 的 Request/Response 分离命名规则）。
- 断言直接断值：`check_field_equals(result, "data", True)`。

## 数据预置策略

- 查询用例的前置数据自建自清（`service.create()` + `finally` 删），不依赖库里恰好有的存量数据（环境漂移会 flaky）。
- 「无匹配」用例用确定不存在的关键字（带时间戳/随机后缀），防与并行数据撞车。

## 字段校验（必填 / 格式 / 长度 / 枚举 / 金额日期）

> 适用：以「验证字段约束」为主体的接口（八步法第 2 步扫出的校验注解密集时）。本节是「校验注解 → 用例组」矩阵的单一真相源。核心方法：基线 + 篡改 + 双向断言。

## 核心方法：基线 + 篡改 + 双向断言

1. 基线：走 Service 建一条全合法数据（隐式信任其硬断言），证明合法输入能通过。
2. 篡改：每次只改一个字段为非法值，其余保持合法（直调 AO 发请求），隔离变量失败归因唯一。
3. 双向断言：失败 code 用 `check_failed`，message 语义用 `check_msg_contains`。只断 code 时「用户名必填」错报成「手机号必填」测不出来。

```python
@pytest.mark.parametrize(
    ("desc", "field", "value", "code_hint"),
    [
        ("手机号格式非法", "phone", "123", "手机号"),
        ("邮箱格式非法", "email", "not-an-email", "邮箱"),
        ("性别越界", "gender", 99, "性别"),
    ],
    ids=["phone", "email", "gender"],
)
@allure.title("创建用户：{desc}")
def test_create_field_invalid(self, user_ao, user_factory, desc, field, value, code_hint):
    request = user_factory.build_create_request()   # 基线：Factory 出全合法值
    setattr(request, field, value)                 # 只篡改一个字段
    result = user_ao.create(request)               # 直调 AO
    check_failed(result)
    check_msg_contains(result, code_hint)          # 双向：code + message 语义
```

> Factory 的 `build_*` 未传参数自动生成合法值，基线天然成立，篡改用 `setattr` 或 `build_<field>=value` 传入。

## 校验注解 → 用例映射（单一真相源）

| jakarta 注解 | 用例组 | 断言要点 |
| --- | --- | --- |
| `@NotBlank` | `""` / `"   "`（纯空格）/ 缺字段 | 失败 + 字段名进 message |
| `@NotEmpty` | `[]` / `null` | 失败 |
| `@NotNull` | `null`（字段置 None 且序列化带出） | 失败 |
| `@Size(min,max)` | min-1 / min / max / max+1 | 越界失败，边界过（双侧） |
| `@Pattern` | 合法样本 / 非法样本 / 边界字符 | 非法失败 |
| `@Email` | 缺 @ / 双 @ / 中文 / 合法 | 非法失败 |
| `@Min` / `@Max` / `@DecimalMin` | 边界 / 边界±最小步长 | 越界失败 |
| `@Positive` | `0` / `-1` | 失败 |
| `@Past` / `@Future` | 过去 / 未来各一 | 方向错失败 |
| 枚举字典（`@Range` 或业务校验） | 合法值 / 非法值（如 -1、999） | 非法失败（配置依赖类只断失败不硬等 message） |
| 金额（`@DecimalMin("0.00")`） | 0 / 0.01 / 负数 / 超精度（0.001） | 负数失败；超精度测后端舍入契约 |

> 字段名进 message 的断言用字段中文名 `contains`（后端 message 常是「手机号不能为空」），别等整句。

## 校验注解对账矩阵（设计产物，硬性，禁静默遗漏）

映射表解决「每条注解怎么测」，对账矩阵解决「测没测、怎么证明没漏」。凡 Request DTO 带 jakarta 校验注解的接口（写操作为主，需求侧/实现侧两入口都算），设计产出必须含注解 → 用例对账矩阵，每个 DTO 每条注解一行，三态必居其一：

| 状态 | 含义 |
| --- | --- |
| covered | 有对应用例（按上映射表出参数组，负向 + 边界合法双侧） |
| n-a | 对账在别处，`@Valid` 级联转嵌套 DTO 自身对账、groups 转分组子类用例，写明去向 |
| skip | 后端实际无此校验（注解缺失且业务代码不 check），按下方 skip 策略记录契约风险 |

```markdown
<!-- 模板：跟用例设计产物走（补测设计 / 覆盖报告附表 / 测试模块 CASE_MATRIX.md），Grep 可查 -->
| DTO.字段 | 注解 | 状态 | 用例 / 依据 |
| --- | --- | --- | --- |
| UserCreateRequest.username | @NotBlank | covered | test_create_username_invalid[empty/blank] |
| UserCreateRequest.phone | @Pattern | covered | test_create_field_invalid[phone] + 边界合法 1 组 |
| UserCreateRequest.deptIds | @Valid 级联 | n-a | 转 DeptItemRequest 自身对账 |
| UserCreateRequest.nickname | （无注解） | skip | 后端无校验，非法值可写入——契约风险已记录 |
```

- 对账不依赖 AC：AC 是业务行为视角，注解是实现契约，真相源在后端 DTO，story 没提也照样扫（八步法第 2 步）。
- 禁静默遗漏：矩阵里不允许「没扫到」状态，扫了没测就写 skip/n-a 及理由。连矩阵都没有 = 字段校验没做（审查按 P1 拦，见 [architecture.md](../architecture.md) 的用例集对账审查节）。
- 矛盾上抛：注解约束与 story 业务规则冲突（如 `@Size(max=20)` vs 产品说 50）时上抛调用方/需求侧裁决回写 story，不私改期望值。

## 三方一致性（前端规则 × 后端注解 × DB 约束）

注解对账只覆盖后端一侧。同一条约束还写在前端表单规则和 DB DDL 里，三处漂移会导致「UI 拦得住但 API 可绕」「DB 报 500 透传」等契约风险。做字段用例前先跑三方对账（前端规则 / 后端注解 / DB 约束，逐字段判定一致 / 前端严 / 后端严 / DB 严 / 缺失），矩阵模板、边界口径与处置见 [field-contract.md](field-contract.md)。UI 负向用例不能替代后端负向用例，前端可绕过，反之亦然。

## 后端无校验的字段：skip 策略

八步法扫完校验链后，没有校验注解、业务代码也不 check 的字段：

- 别写「传非法值期望失败」用例，后端不拦用例必红，碰巧失败也是随实现漂移的脆弱用例。
- 显式记录契约现状：

```python
@pytest.mark.skip(reason="后端 nickname 无格式校验（UserController.create 无 @Pattern），非法值可写入——契约风险已记录")
def test_create_nickname_invalid(self): ...
```

- skip 的 `reason` 写清「后端现状 + 风险」，它是活的契约清单，review 时一眼看出哪些字段裸奔。
- 若团队决定补校验：修复后去掉 skip 翻转期望，用例资产不丢。

## 动态 message：contains / 正则，禁精确等

- 失败 message 常带动态片段（插入的值、时间戳、字段长度），用 `check_msg_contains(result, "不能为空")` 而非 `check_msg(result, "用户名不能为空")`。
- 需要更强匹配用 `check_msg_matches`（正则）：`r"用户名.*长度.*2.*20"`。
- 确定性分类（八步法第 4 步）在此落地：确定性 message 可 contains，配置/状态依赖（字典文案、环境变量拼接）只断 `check_failed`。

## jakarta groups（分组校验）

后端同一 Request 多组必填（新增组 / 修改组）时：

- OpenAPI schema 不表达 jakarta groups：生成模型覆盖基础字段约束，分组用例在 `models/` 手写分组请求模型（私有基类 + 分组子类，见 [architecture.md](../architecture.md) 的校验分组规则）。
- 用例按组分类：每组一套必填缺失参数化（只测该组声明的必填字段，别跨组）。

## 字段校验反例

- 反例：一次篡改多个字段，失败归因不明（不知道哪个校验拦的）。
- 反例：交付大批用例但注解对账矩阵缺失，30+ 条注解静默无着落，happy path 一路绿而字段校验只测了个位数。
- 反例：只断失败不断 message，错误码张冠李戴测不出。
- 反例：给无校验字段硬写失败期望，产出脆弱用例。
- 反例：`check_msg` 精确等整句，文案一改全红。
