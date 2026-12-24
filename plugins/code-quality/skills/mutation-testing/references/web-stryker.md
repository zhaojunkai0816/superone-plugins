# StrykerJS（前端源码变异）

## 版本与前置

- `@stryker-mutator/core` `10.1.1`。
- Vitest runner：`@stryker-mutator/vitest-runner` `10.1.1`，要求 `vitest >= 2.0.0`。
- Vitest 0.34.x 不兼容；Vue 2 + vue-cli 项目先升级 Vitest 再上 Stryker。
- pnpm 严格依赖布局下，`stryker.config.json` 必须显式声明 `plugins`；否则 Stryker 报 `Cannot find TestRunner plugin "vitest"`。

## 配置

`stryker.config.json`：

```json
{
  "testRunner": "vitest",
  "plugins": ["@stryker-mutator/vitest-runner"],
  "mutate": ["src/{api,lib,utils,stores}/**/*.ts", "!**/*.test.ts", "!**/*.gen.ts"],
  "reporters": ["html", "json", "clear-text"],
  "thresholds": { "high": 80, "low": 60, "break": 50 },
  "concurrency": 4,
  "timeoutMS": 10000,
  "incremental": true,
  "incrementalFile": "reports/stryker-incremental.json"
}
```

## 命令

```bash
npx stryker run --incremental
```

- `thresholds.break` 低于阈值非零退出，直接做门禁。
- `incremental` 只跑变动文件；首次全量。
- 报告：`reports/mutation/index.html`、`reports/mutation/mutation.json`。

## 范围

- 只跑纯逻辑：api / lib / utils / stores / 表单 schema。
- 不跑展示组件、布局、样式分支；这些变异体大量等价，ROI 低。
- `.vue` 单文件组件没有成熟变异方案，不做。
- 单文件位点多时先拆模块或收窄 glob。

## 坑

- Vitest 版本不满足时 runner 直接报错；先核对 `vitest` 版本。
- `.tsx` 展示组件即使能跑，也常因渲染分支产生大量等价变异体；先用 `mutate` glob 排除。
- 测试里的 `expect` 太宽（只断言渲染成功）会让变异体大面积幸存；先补行为断言。
