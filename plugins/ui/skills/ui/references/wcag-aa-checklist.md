# WCAG 2.2 A/AA 审查清单（按 POUR 组织）

> 审查时逐条勾：过 / 不过（记位置）/ 不适用。AA 为基准线，AAA 按需抽查。

## 原则 1：Perceivable 可感知

### 1.1 文本替代

#### 1.1.1 非文本内容（A）

- [ ] 所有图片有 alt 文本（描述传达的信息，不是描述图片本身）
- [ ] 装饰性图片 `alt=""`（不是「装饰线」）
- [ ] 有含义的图标有可访问名称
- [ ] 复杂图表有长描述

```html
<!-- Good -->
<img src="chart.png" alt="销售额 Q1 到 Q2 增长 25%">
<img src="divider.png" alt="">

<!-- Bad -->
<img src="chart.png">
<img src="divider.png" alt="分割线">
```

### 1.3 适配性

#### 1.3.1 信息与关系（A）

- [ ] 标题用 h1-h6，层级不跳级
- [ ] 列表用 ul/ol/dl
- [ ] 表格有 `<th scope="...">` 表头
- [ ] 表单输入有关联 label
- [ ] 有 landmark（header/nav/main/footer）

#### 1.3.2 有意义的顺序（A）

- [ ] DOM 顺序 = 阅读顺序 = 视觉顺序（CSS 定位不破坏）
- [ ] 焦点顺序与视觉顺序一致

#### 1.3.3 感官特征（A）

- [ ] 指令不单靠形状/颜色/位置表达，例：「点红色按钮」改为「点提交（红色）」

### 1.4 可辨别

#### 1.4.1 颜色使用（A）

- [ ] 颜色不是传达信息的唯一手段（错误态加图标/文字，链接加下划线）

#### 1.4.3 对比度最低要求（AA）

- [ ] 正文 ≥ 4.5:1，大字（18pt+/14pt bold）≥ 3:1
- [ ] UI 组件/图形对象 ≥ 3:1

#### 1.4.4 文本缩放（AA）

- [ ] 文本放大 200% 不丢内容、不出横向滚动

#### 1.4.10 重排（AA）

- [ ] 320px 宽（400% 缩放）下内容单列重排，无双向滚动

#### 1.4.11 非文本对比度（AA）

- [ ] 输入框边框、焦点指示、图标 ≥ 3:1

#### 1.4.12 文本间距（AA）

- [ ] 行高 1.5 倍、段距 2 倍、字距 0.12 倍、词距 0.16 倍时不丢内容

## 原则 2：Operable 可操作

### 2.1 键盘可访问

#### 2.1.1 键盘（A）

- [ ] 所有功能纯键盘可操作（Tab/Enter/Space/方向键/Esc）
- [ ] 自定义组件处理键盘事件

```html
<!-- Good：自定义可激活元素 -->
<div role="button" tabindex="0"
     onkeydown="if(event.key==='Enter'||event.key===' ') activate()">

<!-- Bad：只能鼠标点的 div -->
<div onclick="activate()">
```

#### 2.1.2 无键盘陷阱（A）

- [ ] 焦点能离开所有组件
- [ ] 模态的焦点陷阱是「受控的」（关闭后可回页面）

### 2.2 足够时间

#### 2.2.1 时间可调（A）

会话超时可延长、超时前有警告

#### 2.2.2 暂停/停止/隐藏（A）

- [ ] 动效尊重 `prefers-reduced-motion`

```css
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
}
```

### 2.3 闪烁

#### 2.3.1 三闪（A）

无每秒超 3 次的闪烁内容

### 2.4 可导航

#### 2.4.1 绕过区块（A）

- [ ] 有 skip link
- [ ] 有 landmark

```html
<a href="#main" class="skip-link">跳到主内容</a>
<main id="main">...</main>
```

#### 2.4.2 页面标题（A）

每页唯一、描述性 `<title>`

#### 2.4.3 焦点顺序（A）

tabindex 只用 0/-1，不用正值

#### 2.4.4 链接目的（A）

- [ ] 链接文本脱离上下文可理解（无裸「点这里」「了解更多」）

```html
<!-- Bad --><a href="report.pdf">点这里</a>
<!-- Good --><a href="report.pdf">下载 Q4 销售报告（PDF）</a>
```

#### 2.4.6 标题和标签（AA）

标题/标签描述内容或用途

#### 2.4.7 焦点可见（AA）

- [ ] 所有可聚焦元素焦点指示可见且 ≥3:1，不删 outline

```css
:focus { outline: 3px solid #005fcc; outline-offset: 2px; }
```

#### 2.4.11 焦点不被遮挡（AA，2.2 新增）

粘性头/底栏不遮住聚焦元素

## 原则 3：Understandable 可理解

### 3.1 可读

#### 3.1.1 页面语言（A）

`<html lang="zh-CN">`

#### 3.1.2 部分语言（AA）

外文片段标 `lang` 属性

### 3.2 可预测

#### 3.2.1 聚焦触发（A）

仅聚焦不引发上下文变化（无 onfocus 跳转/弹窗）

#### 3.2.2 输入触发（A）

输入不自动提交/跳转，变化前有告知

#### 3.2.3 一致导航（AA）

重复导航跨页面一致（顺序/位置）

#### 3.2.4 一致识别（AA）

同功能同标签，图标用法一致

### 3.3 输入辅助

#### 3.3.1 错误标识（A）

- [ ] 错误以文字指出、描述问题、关联到字段、可被读屏获取

```html
<input id="email" aria-describedby="email-error" aria-invalid="true">
<span id="email-error" role="alert">请输入有效的邮箱地址</span>
```

#### 3.3.2 标签或说明（A）

可见 label + 必填标注 + 格式提示

#### 3.3.3 错误建议（AA）

错误给具体修正建议，不只说「无效」

#### 3.3.4 错误预防（AA）

法律/财务表单可回退、提交前可检查

## 原则 4：Robust 健壮

### 4.1 兼容

#### 4.1.2 名称、角色、值（A）

- [ ] 自定义组件有可访问名称、role 正确、状态变化播报（aria-checked/expanded/selected）

```html
<div role="checkbox" aria-checked="false" tabindex="0"
     aria-labelledby="terms-label"></div>
<span id="terms-label">接受条款</span>
```

#### 4.1.3 状态消息（AA）

- [ ] 动态更新用 live region 播报，不抢焦点

```html
<div role="status" aria-live="polite">已添加 3 件商品</div>
<div role="alert" aria-live="assertive">提交失败：网络错误</div>
```

> 4.1.1 Parsing 在 WCAG 2.2 已废弃。重复 ID、标签闭合作 good practice 顺带查。

## 自动化工具（初筛用，非结论）

- chrome-devtools MCP a11y 审查 / lighthouse `--only-categories=accessibility`
- axe-core（`npx @axe-core/cli <url>`）、pa11y

> 自动检查通过 ≠ a11y 通过，焦点顺序、读屏体验、语义合理性必须人工核。
