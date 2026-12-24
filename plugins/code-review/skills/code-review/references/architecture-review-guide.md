# 架构审查

## SOLID 识别信号

| 原则 | 代码信号 | 审查问自己 |
| --- | --- | --- |
| **SRP** | 类名带 `And` / `Manager` / `Handler` / `Processor` 等泛化词；单类 >200-300 行或 >5-7 个公共方法；不同方法操作完全不同的数据 | X 需求变化要改哪些方法？Y 变化呢？多于一组改动理由就该拆 |
| **OCP** | switch / if-else 链分派类型；加新类型要改核心类；`instanceof` / `typeof` 散布各处 | 加一个新 X 类型要碰几个文件？这个 switch 会随类型增长吗？ |
| **LSP** | 显式类型转换（casting）；子类抛父类未声明的异常；子类空实现 / 直接 `return`；用基类的地方还得先查具体类型 | 拿子类替换父类，调用方要改吗？子类行为符合父类契约吗？ |
| **ISP** | 接口 >5-7 个方法；实现类有空调用 / 抛 NotImplemented；接口名过泛（`IManager` / `IService`）；不同客户端只用接口的一部分 | 每个实现类真的用全了接口吗？ |
| **DIP** | 高层直接 `new` 低层具体类；import 具体实现而非抽象；连接串 / 配置硬编码在业务逻辑里；这个类没法 mock 测试 | 换 DB / API 实现要改几处？依赖能在测试里被替掉吗？ |

## 反模式

**致命级**：

| 反模式 | 识别信号 | 影响 |
| --- | --- | --- |
| 大泥球 | 无清晰模块边界，任何代码都可能调任何代码 | 难理解、难改、难测 |
| 上帝类 | 单类承担过多职责，知道太多做太多 | 高耦合，难重用难测 |
| 意大利面 | 控制流混乱、深层嵌套，执行路径难追踪 | 难维护 |
| 熔岩流 | 没人敢动的古老代码，缺文档缺测试 | 债务累积 |

**设计级**：

| 反模式 | 识别信号 | 建议 |
| --- | --- | --- |
| 金锤子 | 什么问题都用同一技术 / 模式 | 按问题选方案 |
| 过度工程 | 简单问题复杂方案、滥用模式 | YAGNI，先简单后复杂 |
| 船锚 | 为「将来可能需要」写的未使用代码 | 删，需要时再写 |
| 复制粘贴编程 | 相同逻辑多处出现 | 提公共方法 / 模块 |

## 耦合与内聚

**耦合类型**（好 → 差）：

| 类型 | 描述 | 判 |
| --- | --- | --- |
| 消息耦合 | 只通过参数传数据 `calculate(price, quantity)` | 好 |
| 数据耦合 | 共享简单数据结构 `processOrder(orderDTO)` | 好 |
| 印记耦合 | 传整个复杂结构只用一部份（传整个 User 只用 name） | 可接受 |
| 控制耦合 | 传标志控制行为 `process(data, isAdmin=true)` | 可接受 |
| 公共耦合 | 多模块读写同一全局状态 | 差 |
| 内容耦合 | 直接操作另一模块内部（改别类私有属性） | 差 |

**内聚**（好 → 差）：功能 > 顺序 > 通信 > 时间 > 逻辑 > 偶然。逻辑内聚与偶然内聚差（方法只是「恰好都在这」而非服务同一目的）。

**量化参考**：LCOM4 >3 该拆类；类间耦合 CBO >10 危险。

## 分层与依赖规则

**源代码依赖只能向内**（Domain ← Application ← Adapters ← Frameworks）。Domain 层不认识数据库、HTTP、文件系统。

```typescript
// ❌ Domain 依赖 Infrastructure——依赖方向反了
// domain/User.ts
import { MySQLConnection } from '../infrastructure/database';

// ✅ Domain 定义接口，Infrastructure 实现（依赖倒置）
// domain/UserRepository.ts
interface UserRepository {
  findById(id: string): Promise<User>;
}
// infrastructure/MySQLUserRepository.ts
class MySQLUserRepository implements UserRepository {
  findById(id: string): Promise<User> { /* ... */ }
}
```

- [ ] Domain 层有外部依赖（DB / HTTP / FS）？→ block 级
- [ ] Application 层直接操作数据库或调外部 API？
- [ ] Controller 里含业务逻辑？
- [ ] 跨层调用（UI 直调 Repository）？
- [ ] 配置散在业务逻辑里？

## 过度设计（Patternitis）

- [ ] 简单 if/else 被换成策略 + 工厂 + 注册表
- [ ] **只有一个实现的接口**（为「以后可能」预留）
- [ ] 「将来可能需要」的抽象层
- [ ] 行数因套模式大幅增加；新人很久看不懂结构

反问三连：这个模式解决了什么**具体**问题？不用它会怎样？这层抽象的价值大于它的复杂度吗？

## 扩展性

```typescript
// ❌ 硬编码所有副作用——加一种就要改核心
class OrderService {
  async createOrder(order: Order) {
    await this.sendEmail(order);
    await this.updateInventory(order);
    await this.notifyWarehouse(order);
    return await this.save(order);
  }
}

// ✅ hooks / 事件留扩展点
class OrderService {
  private hooks: OrderHooks;
  async createOrder(order: Order) {
    await this.hooks.beforeCreate?.(order);
    const result = await this.save(order);
    await this.hooks.afterCreate?.(result);
    return result;
  }
}
```

- [ ] 加新功能要改核心代码？有扩展点（hooks / plugins / events）吗？配置外部化了吗？
- [ ] 水平扩展障碍：session 本地态、本地缓存、单点依赖
- [ ] 数据模型能加字段？查询有索引支撑增长？

## 目录与体量

- **按功能 / 领域组织**（`user/` 内聚实体+服务+仓储+接口）优于**按技术层组织**（`controllers/` `services/` `repositories/` 大筐，同一领域的知识被技术层切碎）。
- 体量阈值（超限先问该不该拆，不是机械报）：文件 <300 行、函数 <50 行、类 <200 行、参数 <4 个、嵌套 <4 层。

## 红旗速查

block 级：上帝类（单类 >1000 行）、循环依赖（A→B→C→A）、Domain 层含框架依赖、硬编码密钥、外部服务调用无接口包装。

important 级：CBO >10、参数 >5、嵌套 >4 层、重复代码块 >10 行、只有一个实现的接口。
