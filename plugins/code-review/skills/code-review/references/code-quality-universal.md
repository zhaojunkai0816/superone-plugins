# 质量反模式（语言无关）

横切质量反模式，适合任何语言的 diff 审查。

## 代码复用审查

接受新代码前，先搜代码库里已有的工具函数。

```javascript
// ❌ 手写 debounce——项目已有 lodash 或 utils/debounce.ts
function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ✅ 用已有的
import { debounce } from "@/utils/debounce";
```

### 审查要点

新增函数与已有 utility 重名或功能重叠？inline 逻辑能否换成既有模块调用？查过 `shared/utils` 和相邻文件了吗？

## 参数膨胀

```python
# ❌ 每次新需求加一个参数
def create_user(name, email, role, team, active, avatar_url, timezone):
    ...

# ✅ 配置对象 / dataclass，可选参数带默认值
@dataclass
class CreateUserParams:
    name: str
    email: str
    role: Role = Role.MEMBER
    team: str | None = None
    timezone: str = "UTC"

def create_user(params: CreateUserParams) -> User:
    ...
```

### 审查要点

参数 ≥4 个 → options object / dataclass；布尔标志参数 → 考虑 enum 或 strategy；`enable_x` / `disable_y` 互斥参数对 → 合并。

## 抽象泄漏

```python
# ❌ 返回内部 ORM 对象——调用者被迫了解 SQLAlchemy
def get_users():
    return session.query(User).filter(User.active == True).all()

# ✅ 返回 domain 对象，隐藏持久化层
def get_active_users() -> list[UserDTO]:
    rows = user_repo.find_active()
    return [UserDTO.from_row(r) for r in rows]
```

### 审查要点

返回类型泄露底层实现（ORM、HTTP client、文件格式）？组件 / 函数直接依赖外部系统的数据结构（`apiResponse.data.results[0]` 直传组件）？破坏了已有抽象边界？

## 字符串类型化

```typescript
// ❌ 裸字符串事件名——拼写错误不报错
emitter.emit("userCreated", data);
emitter.on("usercreated", handler); // bug: typo，静默失效

// ✅ 常量对象
const Events = {
  USER_CREATED: "userCreated",
  USER_SUSPENDED: "userSuspended",
} as const;
emitter.emit(Events.USER_CREATED, data);
```

### 审查要点

字符串代替了已有 enum / union type？事件名、action type、status 值散落多个文件？字符串比较的大小写敏感约定验证过吗？

## 嵌套条件表达式

```python
# ❌ if/else 嵌套 3+ 层
def process(order):
    if order is not None:
        if order.items:
            for item in order.items:
                if item.price > 0:
                    ...

# ✅ guard clause 提前返回，主路径不缩进
def process(order):
    if not order or not order.items:
        return
    for item in order.items:
        if item.price <= 0:
            continue
        ...
```

### 审查要点

三元嵌套 ≥2 层？if/else 嵌套 ≥4 层（≥5 层为 P0 红线）？能换 lookup table、early return 或 `match` 吗？（多分支按键取值 → 查找表；卫语句 → 拍平主路径。）解析器/协议/重试类本质状态机的深嵌套先判豁免：状态是否已显式化（enum 状态 + 每状态转移方法），已显式化不报，仍是布尔标志隐式状态机（`inQuotes`/`escapedQuote` 类）才报。

## 分支密度与重复分支

嵌套深度健康不代表结构健康，扁平 if 瀑布每层深度 1，但分支数和重复度爆表：

```python
# ❌ 扁平瀑布：10 个 if 顺序堆叠，「谓词 → 返回文案」三元组重复 7 次，
#    还有一条 7 条件布尔链藏在一行里
def validate(order):
    if order.user is None: return "user required"
    if not order.items: return "items required"
    if order.warehouse is None and order.in_stock: return "warehouse required"
    if (row.a == "" or row.b is None or row.c is None or row.d == ""
            or row.e == "" or row.f is None or row.g is None):
        return "incomplete"
    # ... ×6 同构

# ✅ 规则表：校验器列表顺序即校验顺序，每条独立命名、独立可测
CHECKS = [require_user, require_items, require_warehouse, rows_complete, ...]

def validate(order):
    for check in CHECKS:
        error = check(order)
        if error is not None:
            return error
    return None
```

### 审查要点

单函数 if ≥10 或圈复杂度 >15？同一「判断 → 动作」三元组 ≥3 处（按类报）？任一布尔链 ≥3 个条件（提取命名谓词，别让人读布尔代数）？有序短路校验 ≥10 条 → 规则表化；≤5 条的卫语句瀑布不报（硬抽象比瀑布更难读）。

## 复制粘贴变种

```typescript
// ❌ copy-paste 只改了 URL
async function deletePost(id: string) {
  await fetch(`/api/posts/${id}/deletion`, { method: "POST" });
  router.push("/posts");
}
async function deleteComment(id: string) {
  await fetch(`/api/comments/${id}/deletion`, { method: "POST" });
  router.push("/comments");
}

// ✅ 参数化
async function deleteResource(resource: string, id: string) {
  await fetch(`/api/${resource}/${id}/deletion`, { method: "POST" });
  router.push(`/${resource}`);
}
```

### 审查要点

≥2 段代码只差变量名 / URL / 字符串？能提取参数化的共享函数吗？注意对照 SKILL.md「找证据（每个问题必带）」「按类报」，变种逐个点名不如报类。

## 空操作更新

```python
# ❌ 每次 loop 都写 DB——即使值没变
for item in items:
    item.status = compute_status(item)
    session.commit()

# ✅ 变了才写
for item in items:
    new_status = compute_status(item)
    if item.status != new_status:
        item.status = new_status
        session.commit()
```

### 审查要点

polling / interval / event handler 无条件更新状态？DB 写入前检查实际变化了吗？触发下游（webhook、通知、审计）的地方，值没变也触发了吗？

## TOCTOU 竞争条件

Time-of-check 到 time-of-use 之间状态会变，check 和 act 之间不是原子的。

```python
# ❌ 检查余额 → 扣款两步不原子，并发下余额可以透支
if account.balance >= amount:
    account.balance -= amount

# ✅ 原子操作或锁内完成
with account.lock:
    if account.balance < amount:
        raise InsufficientFundsError()
    account.balance -= amount
```

```typescript
// ❌ async 里 check-then-act，await 间隙文件可能已被创建
if (!fileExists(path)) {
  await writeFile(path, content);
}

// ✅ 直接原子操作 + catch
try {
  await writeFile(path, content, { flag: "wx" });
} catch (e) {
  if (e.code === 'EEXIST') { /* handle */ }
  else throw e;
}
```

### 审查要点

`if exists → operate` 能换成 `try operate → catch` 吗？多步状态变更在事务 / 锁内吗？async 里 check 和 act 之间隔着 `await` 吗？

## 过度宽泛操作

```typescript
// ❌ 加载所有 orders 再在应用层过滤
const allItems = await db.query("SELECT * FROM orders");
const pending = allItems.filter(o => o.status === "pending");

// ✅ 过滤下推到数据库
const pending = await db.query(
  "SELECT * FROM orders WHERE status = ?", ["pending"]
);
```

### 审查要点

读了整个集合 / 文件只用一小部分？过滤能推到存储层吗？API 支持 pagination / limit 却没用？（读整个文件取第一行、`User.objects.all()` 再 Python 里找一条，同款。）

## 冗余状态

```python
# ❌ 存了可推导的字段——源数据变了它就过时
class Order:
    total: float
    item_count: int
    items: list[Item]

# ✅ 推导或 property
class Order:
    items: list[Item]

    @property
    def total(self) -> float:
        return sum(item.price for item in self.items)

    @property
    def item_count(self) -> int:
        return len(self.items)
```

### 审查要点

字段能从其他字段推导？缓存值有失效机制吗？多存一份 = 多一个不一致的机会，UI 同时存 `fullName` 和 `firstName + lastName` 同理。

## 注释工程

审查注释只判内容有没有增量，不按行数，也不要求每个方法都有。

用删除测试判每一条：把它整条删掉，读代码的人是否丢信息。丢了留，不丢就删或者合并。

反例（删掉没有损失）：

```java
/** 按登录账号精确查找账号。@param usercode 登录账号 @return 匹配账号；不存在返回 null */
UserEntity findByUsercode(String usercode);
```

```python
# 计数加一
count += 1
```

正例（写代码看不出的东西：意图、约束、不变量、失败路径、单位、值域、可空性、并发和安全语义）：

```java
/**
 * 用户不存在时也跑一次哈希比对，让响应耗时与存在账号的失败路径结构等价，防时序枚举出账号是否存在。
 */
```

### 审查要点

- 签名回声：方法摘要和 `@param` / `@return` 只是方法名、参数名的翻译，删掉后读签名一点不丢，不合格。
- 契约写两遍：接口或父类已经写清楚，`@Override` 的实现又抄一遍，同一约束在两处维护。
- 只写代码看不出的：代码已经自明的（`count += 1`、`return x == null`）不加注释，要写的是约束、取舍、失败语义和并发、安全前提。
- 过期与说谎：注释描述的行为、参数、返回值和当前代码对不上，行为改了注释没改，比没有注释更糟。
- 过程痕迹：用批次编号或评审轮次这类过程语言代替机制说明，是过程记录不是持久知识。
- 与声明层重复：`@Schema`、`@Operation` 和 ORM 的 `@TableName`、`@TableField` 已经写明字段语义和表列映射，注释不再抄一遍。
- 字段/类注释写机制：括号里解释 ALWAYS / NOT_NULL、填充器、继承关系这类框架策略，或写「注入 X 收口查库，Po 不外泄」这类装配关系；字段和类只留一句「是什么」，非显然机制用短行列 1–3 条。
- 前端载体双写：props / emits 的语义已在类型字段写明，函数 JSDoc 又逐项 `@param` 抄一遍；模块头与组件函数首句同文。
- 锚点不可解析：`§8`、`TEST-DESIGN C-6`、`.claude/delivery/<会话>` 指向已改号的章节、已删的文件或过程目录，读者解析不到；锚点用可解析的稳定 ID，位置锚点写「文件名 + 节名」。
- 测试注释复述：用例 docstring 只是用例名的翻译或步骤复述，不写失败锚点（这条断言红了说明什么回归）与前置 / 隔离原因。
- 严重度：说谎或过期注释误导读者，按 important；零散的签名回声、载体双写、不可解析锚点按 suggestion；成片回声是注释门逼出来的，报类并要求从门禁源头治理，不逐行点名。

## 工程卫生

交付前现场清理信号，不是设计质量问题，是「带病交付」：调试探针、死代码、占位符、构建产物混进 diff。

```typescript
// ❌ 一段 diff 里最常见的四类卫生残留
const result = computeV2(order);
// const result = computeV1(order);  // 死代码：被替代的旧实现没删
console.log("debug order:", order);  // 调试探针：无开关裸输出
// TODO: 异常路径还没处理            // 占位残留：无 debt 标记就交付
import { orderFixture } from "./fixtures/debug";  // 临时调试数据混进生产路径

// ✅ 清理后交付：只留生效代码
const result = computeV2(order);
```

### 审查要点

- **调试残留**：无开关的裸调试输出（`console.log` / `debugger` / `print` / 临时 `fmt.Println`）？硬编码测试数据、临时 mock、注释掉的探针进了生产路径？（走 log 框架带级别开关的受控日志不报。）
- **死代码**：注释掉的代码块（连续 3+ 行注释带代码特征）？被新实现替代的旧函数 / 导出没删？不可达分支？
- **占位残留**：新增代码里的 TODO / FIXME / XXX / HACK 没有对应 `debt-` 标记与台账行？（有标记走技术债通道，归可维护性「临时实现」管；这里管的是无账占位就交付。）
- **产物误提交**：diff 新增了 `dist/` / `build/` / `coverage/` 产物、临时脚本、日志、`.DS_Store`？锁文件被动了（非依赖变更引发）？新增产物类型在 `.gitignore` 里有规则吗？
- **范围纪律**：只报本次 diff 引入或触达的。存量卫生问题按 pre-existing 单列，不混入返工清单。机械扫描级信号（Grep 信号词 + 看新增文件路径）成本最低，适合全档位常开。
