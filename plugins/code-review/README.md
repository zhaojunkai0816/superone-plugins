# code-review

代码审查方法论与多角度并行审查入口，审查者与被审者双视角。

## 安装

```bash
claude plugin install code-review@superone-plugins --scope project
```

## 组成

- `/code-review:review`：按规模/栈/影响半径分诊角度，派 `angle-reviewer` 并行审查，合并去重出报告。
- `pr-reviewer`：PR/MR 阶段独立审查，结论绑定 head SHA。
- `code-review` skill：审查流程与横切审查信号库。
