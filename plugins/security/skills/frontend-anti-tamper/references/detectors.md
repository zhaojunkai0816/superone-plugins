# 8 种 DevTools 探测器：原理与选型

> frontend-anti-tamper SKILL.md 的探测器展开。每种：原理 + 实现 + 误报面 + 适用。全部为 disable-devtool 类通用方案的公开技术，定时轮询并行运行、任一触发即判定。

## console 序列化劫持

变体：RegToString / DateToString / FuncToString，三种对象同原理，多维度提高跨浏览器覆盖率。

原理：DevTools 关闭时 `console.log()` 是空操作，浏览器不序列化参数。DevTools 打开时，控制台面板渲染输出会调用参数的 `toString()`，重写 `toString()` 设标记，被调用即 DevTools 在运行。

```js
const reg = /./;
reg.toString = function () { flagged = true; return ''; };
console.log(reg);          // 周期性触发；检测后 console.clear() 清输出
```

- 误报面：极低，正常代码不会重写这些内置 toString
- 注意：检测对象会真实打进控制台，用户可见，用 `console.clear()` 清输出或收敛触发频率
- 适用：桌面站主力探测器

## DefineId（DOM 属性 getter）

原理：DevTools 的 Elements 面板打开时会主动读取 DOM 元素属性渲染 DOM 树。给假元素的 `id` 属性挂 getter，读取即触发。

```js
const el = document.createElement('div');
Object.defineProperty(el, 'id', { get() { flagged = true; } });
console.log(el);
```

- 误报面：极低，正常代码不会读这个私有假元素的 id
- 注意：依赖 Elements 面板激活状态，与序列化类互补覆盖
- 适用：桌面站，与 console 序列化类联用

## 窗口尺寸（Size）

原理：DevTools 以侧边/底部内嵌时挤占视口，`outerWidth/Height`（窗口总尺寸）与 `innerWidth/Height`（内容区）差值显著增大，超阈值（经验值 160px）判定开启。

```js
setInterval(() => {
  if (outerWidth - innerWidth > 160 || outerHeight - innerHeight > 160) {
    flagged = true;
  }
}, 300);
```

- 误报面：全家族最高，浏览器缩放、贴边分屏、侧边栏插件、浏览器自带侧面板都会放大差值
- 阈值：160px 只是经验值，必须按目标用户真实环境（缩放比例/外接屏/分屏习惯）实测校准
- 覆盖缺口：独立窗口（undocked into separate window）模式 DevTools 不占页面空间，完全探测不到
- 适用：辅助手段，禁止单独使用，误伤代价高的消费者站慎用

## 无限 debugger（断点计时）

原理：`debugger` 语句在 DevTools 打开且 Sources 激活时触发断点暂停。`performance.now()` 计时，正常执行 <1ms，被暂停即远超阈值（~100ms）。用 `(function(){}).constructor('debugger')()` 动态生成而非字面书写，防静态分析与压缩器移除。

```js
setInterval(() => {
  const t0 = performance.now();
  (function(){}).constructor('debugger')();
  if (performance.now() - t0 > 100) flagged = true;
}, 300);
```

- 误报面：低-中，极低端设备/虚拟化环境执行慢可能误判，用户恰好停在 Sources 断点上即触发
- 反制成本：低，「Never pause here」一键永久绕过，但对多数普通用户仍是最强威慑
- 注意：对开发者骚扰最强（一开 DevTools 就被断点卡住），开发者占比高的产品慎用，或降级为只记录
- 适用：内容/素材类站的强对抗场景

## Performance（大数据 console 计时）

原理：DevTools 关闭时 `console.log` 近零开销（输出直接丢弃）。打开时控制台要真实渲染超大字符串，耗时从微秒级涨到数十毫秒。

```js
setInterval(() => {
  const t0 = performance.now();
  console.log(new Array(1e6).fill('x').join(''));
  console.clear();
  if (performance.now() - t0 > 10) flagged = true;
}, 800);
```

- 误报面：低，耗时受机器性能影响，阈值留足裕量
- 注意：给控制台刷垃圾体验差，触发频率放最低档
- 适用：补充维度，覆盖序列化劫持被中和的场合

## DebugLib（移动调试工具检测）

原理：eruda / vConsole 是流行的移动端页内调试工具，检查其全局变量与特征 DOM 即可识别。

```js
if (window.eruda || window.VConsole ||
    document.querySelector('#eruda') || document.querySelector('.vc-switch')) {
  flagged = true;
}
```

- 误报面：无，正常站点不存在这些对象
- 覆盖缺口：只认已知工具，自研调试面板识别不了
- 适用：移动端站必配，桌面站不需要

## 组合选型基线

- 桌面站：序列化三变体 + DefineId（误报极低的默认组合）+ Size（宽松阈值、仅辅助）
- 移动站：DebugLib + 序列化变体
- 强对抗站：再加无限 debugger + Performance
- 实现：优先 disable-devtool 类现成库，8 探测器内置、组合与降级有社区维护
- 自研前置：需要特殊惩罚/上报联动时才做，探测器逻辑照本文实现即可
- 所有轮询带总开关与采样率（灰度用）
- 检测触发走冷却窗口防抖动
- 信号先上报后处置，处置设计见 [punishment-design.md](punishment-design.md)
