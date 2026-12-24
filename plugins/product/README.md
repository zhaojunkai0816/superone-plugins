# product

团队产品需求与契约规范插件：需求文档分流、epic/feature 与 story 契约、技术规格与 ADR 边界，加需求文档守卫 hook。

## 组成

| 类型 | 组件 | 作用 |
| --- | --- | --- |
| skill | `product:requirements-design` | 需求文档分流与路由、story/契约/技术设计边界、需求文档独立质检 |
| skill | `product:spec-design` | 技术设计边界、ADR 产出规则（契约只装需求与验收） |
| skill | `product:pm-prd` | 写 epic 与 feature 划分（`features/features.json`） |
| skill | `product:pm-story-split` | 拆 story（`features/<epic>/<feature>/contract.json`，纵向切片 + 粒度判据） |
| skill | `product:pm-story-split` | 拆 story（`features/<epic>/<feature>/contract.json`，纵向切片 + 粒度判据） |
| hook | `requirement-guard` | PostToolUse 守卫 `features/` 契约写入，调项目 `scripts/features.py check`；旧路径写入提示迁移 |

## 相关

- 通用产品方法论（脑暴、优先级排序）在公共市场 `product-design` 插件。
- 通用需求与契约流程的做法看本插件各 skill 正文；依赖的交付编排在 `superteam`。

## 安装

```text
/plugin install product@nexusops-team-plugins
```
