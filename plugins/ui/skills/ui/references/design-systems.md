# 设计系统与规范治理

设计系统是长期、跨页面的设计资产：令牌、组件规范、模式、文档与演进。它让多个页面和功能保持一致、可复用、可持续演进。

## 设计系统的三层表达

| 层次 | 回答 | 载体（本项目） |
| --- | --- | --- |
| 规范性约束 | 哪些值和使用方式必须一致 | 项目根 `design-tokens.json`（令牌唯一真相） |
| 设计意图 | 为什么采用这样的视觉表达 | `DESIGN.md`：母题、方向、`preset:` 锚、版式骨架决策、组件语义说明 |
| 实现映射 | 如何变成 CSS 变量、Tailwind 主题、组件配置 | 生成物 `tokens.generated.css/ts` + 项目组件与 lint |

- `DESIGN.md` 不复制令牌值；值只认 `design-tokens.json` 与生成物。前端代码、评审、测试不从 `DESIGN.md` 取值。
- `DESIGN.md` 的完整记录与刷新归设计系统文档化工作；新建视觉方向、重设计或版式骨架决策变化时，由设计工作更新其中母题、方向、`preset:` 锚与版式骨架决策节，已有内容先确认再改。
- 令牌单一真相：改值只改 JSON → `generate` → 跟进受影响组件 → JSON 与生成物一起提交。
- 预设卡与外部知识库只提供候选视觉值；选定值必须经设计系统归一化写入 `design-tokens.json`，不形成第二套正式标准。
- 组件规范描述角色、状态与变体，不锁死实现细节；组件用语义令牌引用基础令牌，不重复写裸值。

令牌字段结构、校验与生成命令按令牌规范执行。

## 设计系统的判断框架

- **令牌分层**：primitive（原始色/尺寸）→ semantic（角色：canvas/text/action/semantic）→ component（组件引用语义）。换主题重映射语义角色，不逐个组件改值。
- **语义命名**：按用途命名（`primary` / `on-primary` / `canvas`），不按色值命名（`blue-500`）。
- **组件规范**：shape、颜色角色、内边距、各状态（hover/focus/active/error/disabled）、变体与尺寸；只把真正复用且意图一致的实现抽为共享组件。
- **文档化**：机器可读令牌 + 人类可读意图与使用规则；不发明不存在的规则来填满文档。
- **演进**：增量演进，不一次全量重写；记录决策与偏离理由；存量按「改到即迁」收敛。

---

## 接入设计令牌（四步）

1. 在项目根建 `design-tokens.json`，作为令牌唯一真相源。
   - 名称用 kebab-case 语义名（`primary` / `on-primary` / `canvas`），不用色值名（如 `blue-500`）。
   - 主题切换只换 JSON 值再重新生成，语义名让组件引用保持不动。
   - 按 colors / typography / rounded / spacing / layout / density / components 分层。
   - `layout` 放页面级宽度与容器（`page-max` / `form` / `reading` / `detail`）。
   - `density` 放产品密度（表行 / 表头 / 单元格 / 控件高度）。
   - 组件用 `{colors.primary}` 这类跨键引用基础令牌，不重复写裸值。
   - `DESIGN.md` 只留视觉母题 / 方向 / preset 锚 / 版式骨架决策，不复制令牌值。
   - 预设卡与参考板只作视觉值来源：选定值一律写进 `design-tokens.json`，由本 skill 生成消费产物，不把令牌值写进 `DESIGN.md`。
   - 版式骨架写页面宽度、列表形态、页头形态与密度档位；数值落 `layout` / `density` 组。
   - 结构与必填键按令牌规范（colors / typography / rounded / spacing / layout / density / components）。
2. 拷脚本到项目 `scripts/design-tokens.mjs`。
   - 源：`${CLAUDE_PLUGIN_ROOT}/skills/ui/scripts/design-tokens.mjs`。
   - 拷进项目后自包含，CI 不依赖插件安装。
   - `${CLAUDE_PLUGIN_ROOT}` 不可用时用 Glob 定位。
   - 模式：`**/skills/ui/scripts/design-tokens.mjs`。
3. 在 `package.json` 加两个脚本。
   ```json
   "tokens:generate": "node scripts/design-tokens.mjs generate --tokens design-tokens.json --out src/styles/generated",
   "tokens:check": "node scripts/design-tokens.mjs check --tokens design-tokens.json --out src/styles/generated"
   ```
4. 跑 `node scripts/design-tokens.mjs validate --tokens design-tokens.json`，失败先修 JSON。
   - 再跑 `pnpm tokens:generate`，产出 CSS 主题变量与 TS 常量。
   - 全局 CSS 的手写令牌块换成 import 生成物。
   - 生成物入库，clone 后无需先生成，CI 只跑 check 不写盘。
   - lint 阶段跑 `pnpm tokens:check`，生成物与 JSON 不一致即 exit 1。
   - 改令牌唯一流程：改 JSON → `pnpm tokens:generate` → 跟进受影响组件 → JSON 与生成物一起提交。

## 设计红线进 eslint

设计约束分三类：可 lint / 可测试 / 只能评审。可 lint 的必须落项目 eslint 门（项目特有红线进 `eslint.design-rules.mjs`；shadcn/ui 项目的组件使用规则走 `@shadcn/lint`），只写文档等于没有门。

- 布局拓扑（外层卡、居中限宽、页头行数、行高与控件高）默认归「只能评审」：写进版式骨架，评审用截图与参考板对照，不要硬塞进 ESLint。
- `tokens:check` 只报生成物漂移，不报版式；别把它当版式门。
- 禁组件 / 样式 / `DESIGN.md` 出现令牌裸值。裸值绕过漂移门，主题切换时漏改。
- 禁非选定组件库、禁绕过项目图标层。混用两套库会带来不一致的 props、a11y 与主题行为。
- 禁原生 `confirm/alert/prompt` 与整页跳转。原生交互破坏组件库的焦点管理与路由状态。
- shadcn/ui 项目：组件重塑、任意值、内联样式、未声明 token、未知类等设计系统规则用 `@shadcn/lint`；应用侧与组件库侧档位相反，存量先 `warn` + 存量帽渐进升档。
- 规则接入 `eslint.config.js`，命中即门禁红。误报改选择器作用域，不用 eslint-disable 绕过。

约束分类表、React flat config / Vue 模板适配片段、门禁接线按设计红线规范执行。

## 设计资产现状识别（bootstrap）

设计系统建设、重构或治理任务（含缺资产时的初始化）按本节识别项目现状；日常页面设计只读取已有资产，不重复初始化：

- 读 `PRODUCT.md`、`DESIGN.md`、`design-tokens.json`、组件库与页面现状，已有就沿用，不重复初始化。
- 缺 `PRODUCT.md`：问 1 到 3 个产品问题后补，不臆造产品定位。
- 缺 `DESIGN.md` 且有既有 UI：新项目或已有好基线时提炼视觉系统入文档；重设计不做提炼，改用现状评审结论 + 参考板。
- 全新项目还没有 UI：跳过文档提炼，直接从设计规格开始。
- 缺视觉锚：选预设卡或视觉方向法；产品内版式的密度与结构按参考板与骨架决策，不继承营销卡 Layout；选定值落 `design-tokens.json`，`DESIGN.md` 记 `preset:` 锚与版式决策。
- 项目已有设计现状识别或视觉提炼工具时按本节流程使用；工具不可用时按本节继续并如实标注，不阻断任务。

## 存量迁移

- 有 DESIGN.md 令牌 frontmatter、无根 JSON：把令牌值搬进 JSON，DESIGN.md 只留叙述与 `preset:` 锚。
- 搬法：DESIGN.md frontmatter 的令牌键原样搬进根 `design-tokens.json`，DESIGN.md 删值留叙述与 `preset:` 锚，全局 CSS 改为引用生成物，跑 `generate` 后逐页回归。
- 已有组件库：不重复造基础组件，令牌与红线对齐现有库。
- 没有设计系统也没有 DESIGN.md 令牌：从现有组件反推。
  - Grep className / 内联样式 / 主题文件，取实际色值与字号。
  - 先落最小 colors + typography，再逐步补全。
- 无主题切换需求：单主题也走 JSON 单一真相，不把值写死在组件里。
- 项目 `scripts/design-tokens.mjs` 已存在：与插件现行版本逐字比对，不同默认覆盖，它是机械件。
- 项目无 `eslint.design-rules.mjs` 时落项目规则。
- 规则形态按设计红线规范（可 lint / 可测试 / 只能评审三类分开）。
- 规则接入 `eslint.config.js`。
- 存量违规按「改到即迁」处理，不为存量一次性开 eslint-disable。
- prettier 唯一性：同目录同时有 `.prettierrc` 与 `prettier.config.mjs`。
  - `.prettierrc` 优先，Tailwind 插件静默失效，确认后删 `.prettierrc`。
- 存量迁移逐页回归，不一次全量替换。

## 异常与降级

- `validate` 失败：按报错修 JSON 后再生成，不带着非法结构往下走。
- `tokens:check` exit 1：先重跑 `pnpm tokens:generate`。仍红说明有人手改生成物或漏提交 JSON 变更。
- Monorepo：根 JSON 唯一，每个前端各自生成到自己的 `src/styles/generated/`，前端各自跑一次 check。
- 生成物手改会被下次生成覆盖且 check 必红，改令牌只走 JSON。

## 设计系统文档化（document）

把现有设计系统沉淀为可读、可用的设计知识。`DESIGN.md` 的正式约定以本项目「设计意图」为准；不复制令牌值。

- 触发时机：新视觉首次落地完成、既有系统无文档、设计系统已漂移、大改前。
- 已有 `DESIGN.md` 不静默覆盖：先展示给用户，确认 refresh / overwrite / merge 后再写。
- 扫描来源（由确定到模糊）：

  1. CSS 自定义属性（`--color-` / `--font-` / `--spacing-` / `--radius-` / `--shadow-` / `--ease-` / `--duration-`）。
  2. `tailwind.config.*` 的 `theme.extend`。
  3. CSS-in-JS 主题（`theme.ts` / `tokens.ts`）。
  4. 令牌文件（`design-tokens.json`、Style Dictionary 等）。
  5. 核心组件文件（按钮、卡片、输入框、导航、对话框）。
  6. 根全局样式表。
  7. 可用浏览器工具时的计算样式。

- 只记录项目真正使用且复用的令牌与组件，不发明未使用令牌或缺失组件。
- 自动提取颜色角色、字体角色与尺度、阴影/层级、布局与断点、圆角、组件解剖。
- 定性语言（创意北极星、语气、色彩命名、层级哲学）最多两轮问题确认，尊重既有产品文档。
- 文档结构建议：Overview / Colors / Typography / Layout / Elevation & Depth / Shapes / Components / Do's and Don'ts；与项目无关的节省略，不编造规则。视觉意图与使用语境进正文，规范值只引用令牌文件。
- 写完展示全文，说明命名的创意与规则含义，可继续迭代。

## 模式提取（extract）

从实际产品中提取真正值得复用的组件、令牌与模式。

1. **查找现有系统**：组件库/共享 UI 目录的结构、命名、导入导出与令牌组织。没有系统时不先行新建，先问清位置与结构。
2. **识别候选**：重复组件（同一意图出现 3 次以上）、硬编码颜色/间距/字体/阴影、同类概念的多套实现、重复构成模式（表单行、工具栏组、空态）、重复文字样式、重复动效缓动与时长。
3. **价值判断**：只有重复 3 次以上且意图相同才抽取；看似相似但意图不同的（两个按钮）保持独立；过早抽象比重复更糟。
4. **规划**：抽哪些组件、建哪些令牌、支持哪些变体、命名沿用现有模式、迁移路径。
5. **提取并补充**：清晰 props/API、合理默认、变体内置可达性（ARIA、键盘、焦点管理）、用法示例；语义令牌说明何时用。
6. **迁移**：找全部实例、系统替换、视觉与功能对等验证、删旧实现。
7. **更新文档**：组件库、令牌用法、示例与规范同步更新。

避免：为一次性实现抽通用组件；造出无用的通用组件；跳过类型与文档；为每个值建令牌；按代码外观而非设计意图合并。

## 设计系统演进与治理

- 增量演进：只抽当下明确复用且意图一致的部分；不为「以后可能用到」预建。
- 一致性检查：令牌漂移、组件使用纪律、视觉一致性与 a11y 用确定性门（tokens check、lint、评审）共同守住。
- 设计变更必须同步受影响契约与实现；系统规则与设计规格冲突时先改规格再改规则。
- 规范分层：Mandatory / Platform Convention / Design Principle / Recommended Practice / Contextual Guidance，避免审美偏好升级为硬规范。
- 设计系统不是只产一份文档，而是系统本身的建立、维护与演进。
