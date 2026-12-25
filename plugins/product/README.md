# product

产品需求与契约规范：需求分流、epic/feature/story 契约、技术规格与 ADR 边界。

## 安装

```bash
claude plugin install product@superone-plugins --scope project
```

## 能力

- `requirements-design`：需求文档分流、契约与技术设计边界、独立质检。
- `spec-design`：技术设计边界与 ADR 产出规则。
- `pm-prd` / `pm-story-split`：epic / feature 划分与 story 拆分。
- hook `requirement-guard`：守卫 `features/` 契约写入。
