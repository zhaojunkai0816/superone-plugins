# 可访问性与无障碍审查

覆盖 WCAG 2.2 A/AA 的审查流程、判定阈值、缺陷分级与无浏览器工具兜底。

## 审查流程

1. 自动检查打底：主会话代跑 chrome-devtools MCP a11y / lighthouse（覆盖约 30–50% 问题），结果随 prompt 投喂。agent 工具集不含 MCP，自己调不到。
2. 逐条人工核：按 WCAG 2.2 A/AA 逐条清单（按 POUR 可感知 / 可操作 / 可理解 / 健壮组织）逐条标 过 / 不过 / 不适用。AA 为基准线，AAA 抽查。
3. 键盘走查：纯键盘走主路径（Tab / Shift+Tab / Enter / Space / Esc / 方向键），查焦点可达、顺序合理、指示可见、模态陷阱、无死角。
4. 读屏走查：按读屏走查手册走关键路径（macOS 用 VoiceOver），查加载播报、地标与标题导航、表单标签与错误、动态更新播报。
5. 分级出报告：每条缺陷定级，附 WCAG 条款号 + good/bad 对照改法。没有 MCP / 浏览器工具时按「无浏览器工具兜底」补。

## 判定阈值（不过即缺陷）

- 对比度：正文 ≥4.5:1，大字（18pt+ / 14pt bold）≥3:1，UI 组件与图形 ≥3:1。
- 焦点：可聚焦元素焦点指示可见且 ≥3:1，`tabindex` 只用 0 / -1，不被粘性头/底栏遮挡。
- 目标尺寸：指针目标 ≥24×24（WCAG 2.2 AA）；触摸场景 ≥44×44；桌面密集操作按 24×24，不用 44 一刀切。
- 标签：表单控件有 label，必填有标注，错误关联字段且可被读屏获取。
- 动态内容：状态更新走 live region（role=status / alert），不抢焦点，模态关闭归还焦点。
- 缩放与重排：文本放大 200% 不丢内容，320px 宽单列重排无双向滚动。
- 图片：功能性图片 alt 描述信息而非图片本身，装饰图 `alt=""`。
- 动效：`prefers-reduced-motion` 有保留状态与反馈意义的替代路径，不用全局 `0.01ms` 杀掉有用反馈。
- 非颜色编码：颜色不单独承载信息，错误/成功/警告有文本、图标或位置补充。

## 缺陷分级（按能否完成核心任务）

- **Critical（block）**：读屏或键盘用户对该功能完全不可用。
  - 功能性图片无替代文本
  - 交互元素键盘不可达
  - 表单无 label
  - 键盘陷阱
  - 自动播放媒体无控制
- **Serious（request_changes）**：特定群体严重受阻，但有绕行或部分可用。
  - 对比度不足
  - 无 skip link
  - 自定义组件不可访问
  - 页面无标题
  - 焦点指示不可见
- **Moderate（suggestion）**：体验差但有完整绕过路径。
  - 缺 lang 属性
  - 链接文本不明
  - 缺地标
  - 标题层级跳级
- 判级口径：核心任务完全做不了 → Critical，能做但障碍大 → Serious，能随手绕开 → Moderate。

## 审查纪律

- 语义 HTML 优先：原生标签能解决的绝不上 ARIA（no ARIA better than bad ARIA）。
- 自动检查 ≠ 通过：自动工具抓不全焦点顺序、读屏体验、语义合理性，键盘与读屏走查必做。
- 不只走 happy path：错误态、加载态、空态、模态、动态更新都要过，读屏问题一半在动态内容。
- 改法可执行：每条给到「改哪个元素、用什么标签/属性/结构」的粒度，优先复用项目既有 a11y 封装（Grep focus trap / aria 组件）。
- 组件级 ARIA 写法与行为要求覆盖模态、live region、标签页、图标按钮，按读屏走查手册的常见组件模式执行。

## 无浏览器工具兜底

主会话未投喂自动检查时按下面各条补齐，覆盖损失如实注明：

- 静态检查：
  - Grep `<img>` 查缺 alt，`<input>` / `<select>` 查缺 label。
  - Grep `div` / `span` 绑的 `onClick`，查缺键盘处理。
  - Grep CSS 的 `outline: none`，查缺焦点样式。
- 键盘走查：手跑流程第 3 步，不依赖任何工具。
- 对比度计算：用命令算，不靠肉眼。自动化扫页面：

  ```bash
  npx @axe-core/cli <url>
  npx pa11y <url>
  ```

  单组颜色算比值，参数按「前景色 背景色」替换：

  ```bash
  node -e 'const f=c=>{c/=255;return c<=.03928?c/12.92:((c+.055)/1.055)**2.4};const L=h=>{const n=parseInt(h.slice(1),16);return .2126*f(n>>16)+.7152*f(n>>8&255)+.0722*f(n&255)};const a=L(process.argv[1]),b=L(process.argv[2]);console.log(((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2))' '#111111' '#ffffff'
  ```

- 读屏：本机读屏（macOS VoiceOver，Cmd + F5）直接走流程第 4 步。
- 无读屏时用浏览器 DevTools 的 Accessibility 树（免 MCP）核 name / role / state。
