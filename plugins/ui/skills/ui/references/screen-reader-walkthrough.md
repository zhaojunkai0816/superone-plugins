# 读屏走查手册（VoiceOver / NVDA）

> 键盘走查是读屏走查的前置（键盘都过不了，读屏必挂）。本机装什么读屏用什么：macOS 用 VoiceOver，Windows 优先 NVDA。

## 读屏器优先级

| 读屏器 | 平台 | 浏览器 | 优先级 |
| --- | --- | --- | --- |
| VoiceOver | macOS/iOS | Safari | 最低覆盖必测（开发机常用） |
| NVDA | Windows | Firefox/Chrome | 最低覆盖必测 |
| JAWS | Windows | Chrome | 全面覆盖加测 |
| TalkBack | Android | Chrome | 移动端加测 |

读屏器的两种模式（NVDA 最明显）：浏览模式按方向键读内容，焦点/表单模式用按键控制控件。自动切换出问题是常见 bug 源（`role="application"` 会强制焦点模式，慎用）。

## VoiceOver 命令速查（macOS）

VO = Ctrl + Option。

```
开关            Cmd + F5
下一/上一元素    VO + → / VO + ←
进入/退出分组    VO + Shift + ↓ / VO + Shift + ↑
朗读全部        VO + A（Ctrl 停止）
激活元素        VO + Space
Rotor 导航      VO + U（按 标题/链接/表单/地标 切换浏览）
下一标题        VO + Cmd + H
下一表单控件    VO + Cmd + J
下一链接        VO + Cmd + L
```

## NVDA 命令速查（Windows）

```
开关            Ctrl + Alt + N（Insert + Q 退出）
下一/上一行      ↓ / ↑
朗读全部        Insert + ↓（Ctrl 停止）
浏览/焦点切换    Insert + Space
下一标题        H（数字 1-6 按层级跳）
下一表单/按钮    F / B
下一链接        K
下一地标        D
元素列表        Insert + F7（全部链接/标题/表单/地标）
表格单元格      Ctrl + Alt + 方向键
```

## 走查脚本（两种读屏通用流程）

1. 页面加载：加载后静听，页面标题播报了吗？落在哪里（main？导航？）
2. 地标导航：D 键（VO+U rotor）过地标，nav/main/footer 都在？有标签？
3. 标题结构：H 键过标题，层级递进（H1→H2→H3）？每个区块有标题？要素列表里结构合理？
4. 链接与按钮：逐个听，目的明确？「新窗口」有播报？图标按钮有名称？
5. 表单：F 到第一个字段，label 读了吗？必填播报？填错提交，错误播报？焦点移到错误处？
6. 交互元素：Tab 过一遍，每个播报角色+状态（展开/选中/禁用）？Enter/Space 激活后结果播报？
7. 动态内容：触发更新/开模态，更新被播报？焦点进模态且被陷阱？关闭后焦点归还？

## 常见组件模式（判例对照）

### 模态对话框

```html
<div role="dialog" aria-modal="true"
     aria-labelledby="dlg-title" aria-describedby="dlg-desc">
  <h2 id="dlg-title">确认删除</h2>
  <p id="dlg-desc">此操作不可撤销。</p>
  <button>取消</button><button>删除</button>
</div>
```

行为要求：打开时焦点进模态（标题/首个控件）→ Tab 循环在模态内（陷阱）→ Esc 可关 → 关闭后焦点还原到触发元素。

### live region 播报

```html
<!-- 状态（不抢话） -->
<div role="status" aria-live="polite" aria-atomic="true"></div>
<!-- 警报（打断） -->
<div role="alert" aria-live="assertive"></div>
<!-- 进度 -->
<div role="progressbar" aria-valuenow="75" aria-valuemin="0" aria-valuemax="100"
     aria-label="上传进度"></div>
```

坑：live region 必须在内容变化前就存在于 DOM（动态插入的元素不播报）。尽量别用 assertive（打断朗读很暴力）。

### 图标按钮

```html
<!-- Bad：读屏只读「按钮」 -->
<button><svg>...</svg></button>
<!-- Good -->
<button aria-label="关闭对话框"><svg aria-hidden="true">...</svg></button>
```

### 标签页（tabs）

```html
<div role="tablist" aria-label="商品信息">
  <button role="tab" id="tab-1" aria-selected="true" aria-controls="panel-1">详情</button>
  <button role="tab" id="tab-2" aria-selected="false" aria-controls="panel-2" tabindex="-1">评价</button>
</div>
<div role="tabpanel" id="panel-1" aria-labelledby="tab-1">...</div>
<div role="tabpanel" id="panel-2" aria-labelledby="tab-2" hidden>...</div>
```

行为：方向键在 tab 间移动并激活（选中 tab tabindex=0，其余 -1），Home/End 跳首尾。

## 调试技巧

看读屏「眼里」的元素，即 name/role/state 三元组：

```javascript
function logA11yTree(el) {
  console.log({
    role: el.getAttribute('role') || el.tagName,
    name: el.getAttribute('aria-label')
      || el.getAttribute('aria-labelledby')
      || el.textContent?.trim(),
    state: {
      expanded: el.getAttribute('aria-expanded'),
      selected: el.getAttribute('aria-selected'),
      checked: el.getAttribute('aria-checked'),
      disabled: el.disabled,
    },
    visible: getComputedStyle(el).display !== 'none',
  });
}
```

> 修一个问题跑一遍「走查脚本」节 7 步，不要只验证单点，改动可能破坏播报顺序。
