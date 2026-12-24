# UI 自动化视图（Playwright）

从 story 到覆盖回填，每步给交接物。只写用例时跳过第 1~4 步，从第 5 步落码。

1. 读 story，逐条 AC 标层（UI / E2E），视觉与交互类 AC 拆成可观察断言。交接：AC 分层表。
2. 扫交互面（页面态 × 角色 × 数据态 × 操作 × 浮层），逐项标 covered / gap / manual / n-a。交接：交互面清单。
3. 字段三方对账（前端规则 × 后端注解 × DB 约束），逐字段判定一致。交接：字段矩阵。方法与处置见 [case-design/field-contract.md](case-design/field-contract.md)。
4. 出场景矩阵：输入 AC，输出正向、负向、边界、状态、权限、空载错误、并发防重、导航回退各一行。交接：矩阵表。
5. 用例落码：输入矩阵行，输出 spec 路径与用例名，用标注引用 AC ID（标题与注释不写 AC ID）。交接：spec 文件。
6. 搭工程结构：PO 四层（Page / Flow / Factory / API），locator 只在 Page。交接：目录骨架。
7. 配环境：baseURL 环境注入、账号池、storageState 按角色分文件。交接：环境配置。
8. 运行：只跑受影响 spec，发版与联调才全量 e2e。交接：运行结果与退出码。
9. 失败归三类（选器失效 / 断言失败 / 环境问题），分别走自愈、报缺陷、报环境。交接：三类标签。
10. 选器失效走自愈三层，候选待人工复核，不静默改。交接：旧到新候选单。
11. 跨步骤页面流程进 `tests/bdd/e2e/`，剧本写法见 [bdd.md](bdd.md)。

## 按任务读

- 写或改用例：按「选器优先级」到「自愈优先（语义锚点 + 失败自愈）」落码。
- 设计 UI 场景：读 [case-design/ui.md](case-design/ui.md) 全文。
- 只写用例：不加载 [case-design/ui.md](case-design/ui.md) 全文，按矩阵行直接落码。
- 视觉 AC 映射断言：读 [case-design/ui.md](case-design/ui.md)「视觉层 AC」节。
- 字段三方对账：读 [case-design/field-contract.md](case-design/field-contract.md)。
- 搭或改用例工程：读本文「工程结构」节。
- 多环境与受保护环境：读 [environment-config.md](environment-config.md)。
- 起本地前后端服务联调：读本篇「本地应用验证」节。
- 按覆盖率补 UI 用例：走 `autotest:autotest-loop` 的 UI 运行时轮。
- 覆盖率缺口归因：读 [case-design/ui.md](case-design/ui.md)「覆盖率缺口 → 补 UI 场景（UI 运行时轮）」。

## 选器优先级

优先级 role（`getByRole`）→ label（`getByLabel` / `getByText`）→ test-id（`getByTestId`）→ css 兜底（`locator('.cls')`）。

- 业务组件可交互元素强制带 `data-testid`。
- 命名 `<domain>-<element>`（如 `order-list-row`），用例里用 `getByTestId('order-list-row')`。
- 禁写 `locator('[data-testid="…"]')` 裸属性选择器：绕过 `testIdAttribute` 配置与转义，改属性名时要全仓搜。
- 组件库吞 `data-testid` 时用稳定 `id` / `name`（见下方组件库透传坑）。
- 缺锚点即补：交互元素缺 `data-testid` 是前端债，落码时直接补到组件上（改到即迁），不为测试塞无用 class。

禁用的脆弱定位（DOM 一变即失效）：

- 第 N 个子元素定位（`:nth-child` / `:nth-of-type`）与 `.nth(N)` 位置取元素。
- 动态生成的 class、选择器串内 `${}` 插值（动态 class/id 信号）。
- xpath 定位（`//` 开头 / `xpath=` / 轴）。
- ElementHandle 旧 API（`page.$` / `page.$$` / `$eval` / `$$eval` / `$x`，绕过自动等待）。

### 组件库 test-id 透传坑

ProForm / ProField 这类包装组件，顶层写 `data-testid` 不透传到底层 input。

- 定位失效先 Grep 项目组件库是否吞 testid（pro-components、自研 Form 封装）。
- 首选改法：把 testid 放进 `fieldProps`，随字段属性落到真实 input。
- 例：`<ProFormText name="name" fieldProps={{ 'data-testid': 'order-form-name' }} />`。
- 取不到时退回字段稳定属性：`id`（常拼成 `{formName}_{fieldName}`）或 `name`。
- 兜底例：`locator('#orderForm_name')` 或 `locator('[name="name"]')`，只在这一处兜底。
- 补 testid 是前端债，落到组件层，不在用例里塞 class。

lint 拦截：上述脆弱定位器由 `nexusops-plugins` CLI playwright 栈 lint 拦截，共 6 条，`nexusops-plugins list --stack playwright` 可查。css 兜底定位（`playwright-locator-css-fallback`）为 WARN 提醒。

## 断言与等待

- 断言用 `expect(locator)`（`toBeVisible` / `toHaveText` 等），自动重试到超时。
- action 自带等待，禁 `waitForTimeout` / `sleep` 补偿时序，改 web-first 断言或 `waitFor` 事件。
- 等网络响应用 `waitForResponse` / `waitForLoadState`。
- 视觉取证先断言状态：截图前先断言目标状态成立，如截「选中态」先断言已选中，不拿错误状态截图比对。

## 用例隔离

- 每条用例独立 `BrowserContext`（`test.use({ storageState: ... })` 或新建 context），不共享登录态与 cookie。
- 用例间数据隔离：每条自建自清，不依赖前一条副作用，写法见本文「工程结构」的 Fixtures 与隔离。
- 登录页用例必须 fresh context：显式 `test.use({ storageState: undefined })`。
- 带预登录态或共享 storageState 访问 `/login` 可能表单不就绪或行为异常。

## 稳定性策略

- flaky 先归因再修：时序改 web-first 断言，隔离改独立 context，选器换稳健选器，不靠 `retries` 掩盖。
- 仅环境类 flaky 允许重试，断言与选器失败不重试。
- `playwright codegen` 只录初稿，选器与断言人工稳定化后再用。
- 改动或返工只跑受影响 spec：

```bash
playwright test <spec>
playwright test --grep "<场景>"
playwright test --last-failed
```

- 退出码 0 = 全过，1 = 有用例失败，含重试后仍红。
- 定位调试用单 spec 加 `--headed` 或 trace viewer，不整轮全量重跑。
- 全量 E2E 只在交付基线、发版、跨页面公共改动时跑。
- 虚拟滚动与懒加载列表：用组件库滚动容器 + `scrollIntoViewIfNeeded()` + `expect.poll(...)` 等目标行出现。
- 禁页面整体滚动与 `.nth()` 位置取元素，定位稳定后再跑该 spec 完整场景。

## strict mode 多元素匹配

locator 匹配多个元素时 action 报 `strict mode violation`。

- 期望唯一元素却匹配多个：选器不够精确，加 role 或 text 限定收紧。
- 确实要操作多个中的某一个：`.first()` / `.nth(n)` 显式指定。
- 断言多个错误提示：用 `.first()` 或遍历，直接 `expect(locator).toHaveText()` 会报 strict。

## 失败分类

每条失败用例归入三类之一，驱动后续动作：

- 选器失效（DOM 结构变 / 选器脆性）：走「自愈优先」路径，重跑。
- 断言失败（实际行为与预期不符）：报缺陷，不擅自放宽断言。
- 环境问题（服务未起 / 网络 / 超时）：报环境，标记重跑。

## 自愈优先（语义锚点 + 失败自愈）

选器失效按自愈处理：语义锚点、locator 集中、先语义重定位后手改。

### 写：语义锚点，locator 集中可替换

- page object 与用例引用目标一律用业务语义名（如 `搜索输入框`、`提交订单按钮`），用例正文不散落裸 locator。
- locator 实现集中在 page object 元素区一处定义，DOM 变了只改实现一处。
- 每个语义名按「选器优先级」选当前最优实现，修选器即替换实现，不碰断言与流程。

### 修：失败先自愈，治愈必复核

选择器失效类失败按三层走，不直接红也不盲改：

1. 语义重定位：拿语义名在当前页面找候选。
   - role / label 换同义变体（文案改了试近义词）、test-id 改名前后缀对比。
   - 结构化属性（`name` / `placeholder` / `aria-label`）匹配。
2. 候选验证：候选必须同时过三条，缺一不算。
   - 可见可交互：`expect(candidate).toBeVisible()` 通过，目标可被 action。
   - 唯一匹配：`expect(candidate).toHaveCount(1)` 通过，不触发 strict violation。
   - 行为一致：对候选执行原动作，看到与原用例相同的副作用（提交 / 跳转 / 行高亮）。
   - 只凭文本相似、DOM 位置相近不算候选。
3. 人工复核固化：新 locator 作为候选报告（旧选器 → 新选器加重定位依据），人工确认后固化回 page object。
   - 自愈结果不静默生效，业务变更不能被自愈掩盖。

边界：自愈只管「目标还在、找法失效」。重定位找不到合理候选即目标本身没了，按断言失败或产品变更报缺陷，不自愈。自愈不是重试，不靠重跑掩盖失败，每次自愈留「旧 → 新」痕迹待复核。

## 工程结构

### 目录组织（跟项目框架约定，无约定用默认骨架）

```text
tests/e2e/
├── pages/                  # Page Object：locator + 页面动作
│   ├── login.page.ts
│   └── order-list.page.ts
├── flows/                  # Flow Object：跨页面业务步骤
│   └── create-order.flow.ts
├── fixtures/               # 自定义 fixture：auth / data / cleanup
│   └── index.ts
├── data/                   # Factory：测试数据构建（纯函数）
│   └── order.factory.ts
├── api/                    # API 客户端：用接口准备数据（不经 UI）
│   └── order.api.ts
├── <epic>/<feature>/       # 用例按需求层级镜像
│   └── order-create.spec.ts
└── setup/                  # global setup / storageState
    └── auth.setup.ts
```

- 用例目录镜像需求层级（epic / feature），与后端 `tests/epic_*/feature_*/` 同构。
- 项目已有 E2E 目录则跟随现状，不另起一套。
- 单元/组件测试不混放（归 `web:web-unit-test` 的 vitest 目录）。
- Python 栈（pytest-playwright）复用后端 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」的目录与 marker 约定，PO/Flow/Factory/API 四层概念一一对应。

### Page Object 四层（语义与实现分离）

| 层 | 职责 | 禁止 |
| --- | --- | --- |
| Page | 页面语义 locator（只读属性）+ 页面级动作（`fillSearch` / `submit`） | 断言业务规则、跨页流程 |
| Flow | 跨页面/跨组件业务步骤编排（登录 → 建单 → 校验） | 裸 locator、直接 `page` 操作 |
| Factory | 纯数据构建，合法基线 + 覆盖参数，无副作用 | 网络、浏览器、读写文件 |
| API | 用接口准备/清理数据（不走 UI） | 用于「测 UI」，API 只做前置与后置 |

- locator 集中在 Page 层，用例正文只消费语义名（`orderPage.searchInput`）。
- DOM 变了只改 Page 一处，用例与断言不动（自愈前提，见「自愈优先」）。
- Factory 基线 + 篡改：`buildOrder({ status: 'paid' })` 默认全合法，只传要变的字段。
- 数据准备走 API 不走 UI，用 UI 造前置数据会把「造数据失败」混进「被测流程失败」。
- 纯 UI 流程（如注册链路）例外，需在用例注释说明。
- 清理放 fixture teardown，用例内 `try/finally` 兜底，不依赖全局种子数据。

### Fixtures 与隔离

- 登录态：`auth.setup.ts` 登录一次生成 `storageState`，按角色分文件（`storageState.admin.json` / `user.json`），用例按角色 `test.use({ storageState })`。
- 登录页用例显式 `storageState: undefined`（fresh context）。
- 数据隔离：每条用例自建自清，唯一值带时间戳/随机后缀防并行撞车，不依赖前一条用例副作用。
- 清理：数据清理 fixture 统一 teardown，失败也执行，清理失败只告警不掩盖用例结果。
- 并行：用例无隐式顺序，`workers` / 分片配置在 `playwright.config.ts`，不靠 `--workers=1` 苟且。
- 角色矩阵：权限类用例按角色参数化（管理员 / 普通用户 / 未登录），storageState 对号入座。

### Playwright 配置基线

```ts
// playwright.config.ts —— 形态按项目现状，以下为必含项
export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: process.env.E2E_BASE_URL,        // 禁写死域名；按环境注入
    trace: 'retain-on-failure',               // 失败留证
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  retries: process.env.CI ? 1 : 0,            // 仅环境类 flaky；断言失败不重试
  reporter: [['html', { open: 'never' }], ['junit', { outputFile: 'reports/junit.xml' }]],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'] } },   // 有响应式 AC 才开
  ],
})
```

- `baseURL` 只从环境注入，用例一律相对路径 `page.goto('/orders')`，多环境见 [environment-config.md](environment-config.md)。
- 重试只给环境类，断言/选器失败要修根因（见「稳定性策略」）。
- 报告三件套：HTML 报告 + JUnit XML（CI 消费）+ 失败 trace/screenshot/video。
- 产物路径进 `.gitignore`，CI 作 artifact 上传。
- sharding：大量用例用 `--shard=i/N` 水平拆分，不靠单机堆超时。

### 网络策略（mock 边界）

- 不 mock 自己的后端：mock 掉被测后端 = 测了个页面壳。
- 允许 mock / 拦截的场景：第三方服务（支付、地图、短信）、故障注入（500/超时/慢响应验错误态）、跨环境不可达依赖。
- 等待网络用 `waitForResponse`，不用固定 sleep。
- 断言以 UI 终态为准，不以响应体为准。
- 接口造数走 `api/` 层真实调用（非 mock），失败时用例如实报环境问题。

### Tag / 分层运行

| tag / marker | 用途 | 默认 |
| --- | --- | --- |
| `@smoke` | 核心链路冒烟 | PR 必跑 |
| `@e2e` | 完整前后端栈的页面流程 | 默认屏蔽，发版/联调窗口跑 |
| `@ui` | UI 层用例（PO 动作） | 按批次跑 |
| `@flaky-env` | 已知环境类不稳定 | 允许重试，需登记原因 |

- 受保护环境禁跑写真实业务数据的 E2E（见 [environment-config.md](environment-config.md)）。
- tag 与 AC 层标注一致。

### Checklist（搭/改用例工程时）

- [ ] 目录镜像 epic/feature，PO/Flow/Factory/API 四层齐，locator 只在 Page。
- [ ] 数据自建自清、唯一后缀、不依赖前例副作用；前置数据走 API。
- [ ] 登录态按角色 storageState，登录页 fresh context。
- [ ] baseURL 环境注入、用例相对路径；无写死域名。
- [ ] trace / screenshot / video 失败留证，HTML + JUnit 报告进 CI artifact。
- [ ] 不 mock 自有后端；错误态用故障注入。
- [ ] tag/marker 分层，e2e 默认屏蔽，受保护环境禁写。

## 运行口径与落点

多环境：

- `baseURL` 环境注入（pytest-playwright `--base-url`，JS `use.baseURL`），禁写死域名。
- `page.goto("/path")` 一律相对路径。
- 登录凭据走账号池，`storageState` 按环境分文件，不跨环境复用。
- 受保护环境禁跑写真实业务数据的 E2E。
- 完整规则见 [environment-config.md](environment-config.md)。

落点：

- story 级 UI 用例（PO 模式页面动作）落 `tests/epic_*/feature_*/ui/test_*.py`，目录自动打 `ui` 标。
- JS 侧用例落 `tests/e2e/<epic>/<feature>/*.spec.ts`。
- 页面级真 e2e（从 UI 出发、依赖完整前后端栈）落 `tests/bdd/e2e/` runner，pytestmark 为 ui + e2e。
- 默认 `-m "not e2e"` 屏蔽，发版或联调窗口显式 `-m e2e` 跑。
- 其 steps 走 pages/ PO，剧本共享 `tests/bdd/features/` 池，剧本写法见 [bdd.md](bdd.md)。

Python 栈目录与 marker 五件套真相源在 [architecture.md](architecture.md)「测试目录组织（tests/ 镜像 requirements + marker 体系）」，路径打标样板同节。JS 侧结构见本文「工程结构」。

## 需求追溯

用例用项目约定的标注（如 `ac(ids, title, fn)`）引用 AC ID（`<story-id>-ac<n>`），只标本用例直接证明的 AC；UI/E2E 型 AC 必须在对应层有引用，API 用例引用不能替代。标题与注释只写场景描述与失败锚点，不写 AC ID。视觉与交互呈现类 AC 逐条映射到断言行，人工验收显式标 manual，不虚标 covered。项目契约工具的 trace 据此核对层级覆盖。

## 规则来源（项目特化靠 agent Grep 现状，不读项目本地 rules、不凭记忆）

- 组件库选器偏好（antd / MUI / 自研组件的选器习惯、testid 是否透传）：Grep 项目现有 page object 与用例。
- test-id 命名约定、page object 四层结构（Page / Flow / Factory / API）：Grep 项目现有 UI 测试目录结构。
- 业务页面路由与登录态管理：Grep 项目 globalSetup 与 storageState 配置。

## 本地应用验证（服务器编排 + 侦察-行动）

> 要起本地服务看真实页面或跑自动化时读：多服务器生命周期、侦察-行动模式、networkidle 陷阱。

### 服务器生命周期（scripts/with_server.py）

本插件自带编排脚本 `<插件根>/scripts/with_server.py`。插件根解析：本 reference 位于 `<插件根>/skills/pytest-autotest/references/`，插件根即其上三级目录，Bash 里 `PLUGIN_ROOT="$(cd "$(dirname "<本文件绝对路径>")/../../.." && pwd)"`。脚本起一个或多个服务，等端口就绪，跑你的命令，结束后统一清理。先 `--help` 再用，脚本当黑盒调不读源码（防上下文污染）。

```bash
# 单服务：前端 dev server（Windows 无 python3 常名时用 python/py）
python3 "$PLUGIN_ROOT/scripts/with_server.py" --server "npm run dev" --port 5173 -- python3 verify.py

# 前后端双服务（后端 3000 + 前端 5173）
python3 "$PLUGIN_ROOT/scripts/with_server.py" \
  --server "mvn spring-boot:run" --port 8080 \
  --server "pnpm dev" --port 5173 \
  -- python3 verify.py
```

要点：

- `--server`/`--port` 成对可重复，顺序对应。每服务默认 30s 就绪超时（`--timeout` 调）。
- 验证脚本里只写 Playwright 逻辑，服务器启停由编排脚本管，脚本结束时自动 terminate。
- 服务起不来（端口等待超时）先排查命令本身：单独跑 `--server` 的命令看报错，再回到编排。

### 侦察-行动模式（reconnaissance-then-action）

对不熟悉的页面，先侦察后操作，不盲写选器：

```
1. 打开页面 + 等就绪（见「断言与等待」）
2. 侦察：整页截图 + page.content() / locator('button').all() 列交互元素
3. 从侦察结果定选器（对照 SKILL「选器优先级」）
4. 用确定的选器执行动作
```

> 盲写的选器十有八九对不上真实 DOM（组件库包装、异步渲染都会改变结构），先截图看一眼再动手。

### networkidle 陷阱（动态应用必守）

动态应用（React/Vue SPA）JS 渲染是异步的，没等 networkidle 就查 DOM，查到的是空壳：

```python
page.goto('http://localhost:5173')
page.wait_for_load_state('networkidle')   # 先等 JS 执行完
# 之后才能截图 / 查 DOM / 定选器
```

静态 HTML（file:// 直开）不需要 networkidle，直接读文件定选器即可。

> networkidle 一直不达（长连接/轮询页面）：改用 `wait_for_selector` 等关键元素出现，或 `wait_for_load_state('domcontentloaded')` + 元素级等待。

### 验证脚本骨架

```python
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)   # 自动化用 headless；人要看的验证用 headless=False
    page = browser.new_page()
    page.goto('http://localhost:5173')            # 服务已由 with_server.py 起好
    page.wait_for_load_state('networkidle')
    page.screenshot(path='inspect.png', full_page=True)   # 侦察（相对 cwd，避免 /tmp 在 Windows 下不可用）
    # ... 按 SKILL 选器/断言方法论执行验证
    browser.close()
```

### 何时用哪条路（决策树）

```
验证目标页面是静态 HTML？
├─ 是 → 读 HTML 文件定选器，file:// 直开跑 Playwright
└─ 否（动态应用）→ 服务已在跑？
    ├─ 否 → with_server.py 起服务（前端 dev / 前后端双起）
    └─ 是 → 直接侦察-行动
```
