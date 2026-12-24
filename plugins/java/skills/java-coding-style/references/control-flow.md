# 控制流结构与分支密度

## 让每个分支层级有名字

写控制流时不要追求消灭 if/else。硬压嵌套只会产出更难读的嵌套三元表达式；要做的是让每一层都有名字、有预算。提取降维后，嵌套深度变成调用深度，读调用点就知道这一段在做什么。

先把两类复杂度分开处理：

- 本质复杂度是业务本身带来的，例如 CSV 引号转义、帧协议解析、事务重试。它不消灭，改用状态机把它写明白。
- 偶然复杂度是生成代码的惯性产物，例如防御式堆叠、for-if 累积、else-if 链、复制粘贴分支。它要消灭。

生成代码时逐条自查下面五种惯性产物：

1. AC 直译：把每个验收条件或边界情况直接写成一个 if，需求分支树长成了控制流树。
2. 防御式堆叠：把「健壮」理解成到处判空判边界，逐点内联检查，而不是在入口集中放卫语句。
3. 局部性缺陷：写 for 时看不到三十行之后还要套的 if，没有全局结构预算，于是一路嵌套到第四层。
4. 补丁式生长：修 bug 时往最深的分支里塞 if，因为局部 diff 最小，结果嵌套只增不减。
5. 领域放大器：解析器、协议、重试本质是状态机，却用布尔标志加嵌套 if 表达，把偶然复杂度叠在本质复杂度上。

## 复杂度预算

只看嵌套深度会漏掉扁平的 if 瀑布：每层深度都是一，但十个 if 顺序堆叠。按下面三条轴分别设预算，任一轴越过拦截线就当场拦下。

| 轴 | 指标 | 拦截线 | 重构线 |
| --- | --- | --- | --- |
| 嵌套深度 | if、for、while、switch、try 的层数 | 五层 | 四层 |
| 分支密度 | 圈复杂度，if、for、case、`&&`、`||` 各加一 | 超过 20 | 超过 15，或单函数超过 80 行 |
| 重复模式 | 同一形态的分支三元组 | 不机检 | 同一模式出现三处 |

评审时再补看三项：布尔标志写成的隐式状态机、反复出现的「遍历、判断、返回文案」三元组、超过三个条件的布尔链。

解析器、协议、重试这类代码允许超过深度预算，但唯一合法的豁免方式是状态机显式化：豁免的是深度数字，不是结构要求。豁免处要在方法注释里写明「状态机显式化豁免」，评审不再报。

另有一条防过度抽象护栏：五条分支以内的卫语句瀑布不要抽成规则表，硬上规则表比瀑布更难读。六到九条先提取命名谓词；到十条以上，或出现三个以上条件的布尔链，才上规则表。

## 五个重构手法

按下面的顺序套用。每个手法先改结构，再回头看预算。

### 手法一：卫语句前置

把非法输入和边界态在函数头部提前返回，让主路径保持零缩进。不要在函数中段逐点补判空。

```java
// 反例：防御堆叠，主逻辑被挤到第三层
if (id != null) {
    Payment payment = repository.findById(id).orElse(null);
    if (payment != null) {
        if (payment.getStatus() == SUBMITTED) {
            return assembleDetail(payment);
        }
    }
}
return null;

// 正例：卫语句先排掉非法态，主逻辑零缩进
public PaymentDetailVo detail(Long id) {
    Payment payment = id == null ? null : repository.findById(id).orElse(null);
    if (payment == null || payment.getStatus() != SUBMITTED) {
        throw new BizException(ErrorCode.PAYMENT_NOT_FOUND);
    }
    return assembleDetail(payment);
}
```

### 手法二：提取降维

嵌套到第四层必须停：从这一层起，把整块提取成有名字的私有方法，嵌套深度就变成调用深度。

```java
// 反例：for 里套三层 if，真实生成代码里的 CSV 换行处理段
for (int index = 0; index < length; index++) {
    char current = text.charAt(index);
    if (current == '\r' || current == '\n') {
        boolean crlfPair = current == '\r' && index + 1 < length && text.charAt(index + 1) == '\n';
        if (inQuotes) {
            cell.append(current);
            if (crlfPair) { cell.append('\n'); index++; }
        } else { /* 收尾当前行 */ }
        continue;
    }
    /* 引号与分隔符处理 */
}

// 正例：第三层起提取成方法，主循环降一层且每一步有名字
for (int index = 0; index < length; index++) {
    char current = text.charAt(index);
    if (isLineBreak(text, index)) {
        handleLineBreak(crlfAt(text, index));
        continue;
    }
    handleRegularChar(current);
}
```

### 手法三：表驱动替代分支链

else-if 到第三个分支就考虑查表，机检在第五个分支拦截。把链改成集合或 Map 后，加一种状态只加一行数据，不用加一个分支，漏改分支的 bug 也一并消失。

```java
// 反例：哪些码是终态、哪些码要重试，全埋在 if 条件里
if (code == 90004 || code == 90006 || code == 90007 || code == 90100) {
    throw neutralSecurityError(code);
}
throw new SecurityRetry(code, "security failure");

// 正例：把语义放进数据
private static final Set<Integer> TERMINAL_SECURITY_CODES = Set.of(90004, 90006, 90007, 90100);

if (TERMINAL_SECURITY_CODES.contains(code)) {
    throw neutralSecurityError(code);
}
throw new SecurityRetry(code, "security failure");
```

映射关系复杂、每个 key 对应不同处理逻辑时，改用 `Map<K, Handler>` 加 `getOrDefault`，不要写一长串 `instanceof` 或 equals 分支。

### 手法四：声明式集合操作，但有边界

「遍历、判断、累积」三件套里，单值判定可以用流式谓词，多值累积不要硬套 Stream。多值累积优先提取成有名字的方法，不要为了 Stream 而 Stream。

```java
// 反例：双循环加 continue，四个变量各自累积
for (PaymentReceiptLine line : lines) {
    for (var item : line.getItems()) {
        var dbItem = dbItemMap.get(item.getReceiptItemId());
        if (dbItem == null) { continue; }
        inQty = inQty.add(nvl(dbItem.getInQty()));
        inAmount = inAmount.add(nvl(dbItem.getInAmount()));
        /* 另有四个字段 */
    }
}

// 正例：单值判定用流式谓词一行表意
boolean planIncomplete = planRows.stream().anyMatch(PaymentPlanItem::isIncomplete);

// 正例：多值累积提取成命名方法，双层循环各自消失
for (PaymentReceiptLine line : lines) {
    fixateLineSnapshot(line, dbItemMap);
}
```

### 手法五：状态机显式化

用布尔标志加嵌套 if 表达的隐式状态，要改成把状态放进 enum，每个状态一个转移方法，主循环保持零嵌套。解析器、协议、重试类代码靠这个手法才能合法豁免深度预算。

```java
// 反例：inQuotes、escapedQuote 两个标志加三层嵌套，隐含三个状态
if (inQuotes) {
    if (current == CSV_QUOTE) {
        if (escapedQuote) { cell.append(CSV_QUOTE); index++; }
        else { inQuotes = false; }
    } else { cell.append(current); }
}

// 正例：状态数等于 enum 常量数，加状态不加嵌套，主循环恒为一层
CsvState state = CsvState.NORMAL;
for (int index = 0; index < text.length(); index++) {
    state = state.onChar(text.charAt(index), parseCtx);
}
```

## 扁平 if 瀑布

深度全不超过两层，不代表结构健康。典型形态是校验函数几十行、九个 if 顺序堆叠、「谓词、返回文案」三元组重复六七次、一条七个条件的布尔链藏在某一行。嵌套轴看着满分，分支密度轴已经爆表。

出现下列任一情况，先提取命名谓词，达到规则表阈值再表化：单函数 if 达到十个、圈复杂度超过 15、同构三元组出现三处、任一布尔链超过三个条件。

```java
// 反例：顺序敏感却没有显式结构，加一条规则要在六十六行里找位置，七条件链读成布尔代数题
public String validate(PaymentFormSnapshot s) {
    for (var field : requiredFields) {
        if (field.isBlank()) { return message.required(field); }
    }
    if (!s.hasContract()) { return message.required("contract"); }
    if (s.inStock() && s.warehouseBlank()) { return message.warehouseRequired(); }
    if (planIncomplete(s)) { return message.incomplete(); }
    if (ratioOutOfRange(s)) { return message.ratioRange(); }
    /* 另有九条 */
    return null;
}

// 正例：用规则表，列表顺序就是校验顺序，每条校验器独立命名、独立可测
private static final List<Checker<PaymentFormSnapshot>> CHECKS = List.of(
    PaymentFormChecks::requireFields,
    PaymentFormChecks::requireContract,
    PaymentFormChecks::requireWarehouseIfInStock,
    /* 另有九条 */
);

public String validate(PaymentFormSnapshot s) {
    for (Checker<PaymentFormSnapshot> check : CHECKS) {
        String error = check.apply(s);
        if (error != null) { return error; }
    }
    return null;
}
```

每条校验器控制在三到八行，用命名谓词消灭长布尔链；加一条规则就是列表里加一行。前端同款毛病用同一个解法：校验器数组加一个执行引擎。

## 机检与评审

写完后分三步核对。

1. 机检自动拦：落盘 `.java` 时 hook 跑 `java-deep-nesting`（控制关键字缩进达到二十列，即五层）和 `java-else-if-chain`（同一条链里 `} else if` 累计达到四个，即五个分支）。命中就按上面五个手法重构，不要静默绕过。
2. 评审对照：圈复杂度、重复三元组、布尔链长度、隐式状态机这四项机检查不了，按「复杂度预算」的预算逐轴核对。
3. 豁免标注：状态机显式化后转移逻辑仍然深，在方法注释里注明豁免，评审不再报。
