# 提交规范（Conventional Commits——版本与发布说明的信号层）

> 版本管理的信号层：提交的 type 是版本位的计算输入，也是发布说明的分类依据。格式细节（语言、subject 长度、scope 是否必填、扩展 type）按团队项目规范为准，本文件给通用骨架与版本映射。

## 格式

`<type>(<scope>): <subject>`

- type 必填（下方矩阵），scope 强烈建议（受影响面：模块/包/层名；团队规范可收紧为必填）。
- subject 祈使句，一行说清「做了什么」；细节与 why 进 body。
- 破坏性变更必须显式：type 后 `!`（如 `feat!:`）或 body/footer 带 `BREAKING CHANGE: <说明 + 迁移方式>`，格式校验器验不了语义，显式标记是 major 升版的唯一依据。`!` 只用于下游可见契约破坏（规则 ID / API / 档位与退出码 / JSON·hook 协议 / 命令·选项），help 文案、人读输出格式、内部重构、测试、文档即使改动大也不加 `!`（版本通胀，见 [versioning.md](versioning.md)「契约边界」）。

## type 矩阵（版本位 + 发布说明归类统一表）

| type | 版本位 | 发布说明归类 |
| --- | --- | --- |
| `feat` | minor | 新功能 |
| `fix` | patch | 修复 |
| `perf` | patch | 优化（有用户可感收益才列） |
| `refactor` / `test` / `docs` / `ci` / `build` / `chore` / `style` / `typo` | 不驱动版本 | 噪音，默认不出现（内部版可归「内部改进」） |
| 任意 type + `!` / `BREAKING CHANGE`（仅下游可见契约破坏） | major | 破坏性变更（置顶 + 迁移提示） |
| `feat-wip`（团队扩展示例） | 不驱动版本 | 不出现（WIP 不得顶高版本） |

- 一张表两个消费者：发版脚本取「版本位」列算 next version，发布说明分组取「归类」列（翻译与过滤规则见 [changelog.md](changelog.md)）。
- 团队可扩展 type（`optimize` / `revert` 等），扩展时必须同时定义「版本位」「归类」两列，不留悬空 type。

## release 提交（发版脚本的产物）

- 格式 `chore(release): vX.Y.Z`，仓库里唯一允许携带版本字段变更的提交，由发版脚本（或 AI 执行发版步骤）产出，该提交同时把 `## [Unreleased]` 归位为 `## [X.Y.Z] - <日期>`。
- 发版脚本打该提交时 `--no-verify` 过冻结门禁，见 [versioning.md](versioning.md)「开发期（版本字段冻结）」节。版本变更只出现在发版提交，发版提交即版本锚点。

## 敏感信息禁令（硬约束）

凡进 git 历史的文本禁敏感信息，提交信息（subject/body/footer）与代码注释同罪，注释随代码提交一起进历史。

- 算敏感信息的：密码/token/API key/私钥、带账号密码的连接串（JDBC/Mongo/Redis URL）、内网真实地址与拓扑细节、客户真实数据样本。
- 删除提交 ≠ 删除泄露：凭据一旦进 git 历史视同已泄露。
- 正确做法：凭据走环境变量/密钥管理（配置文件进 `.gitignore`），文档与注释一律占位符（`your-api-key` / `<token>` / `${DB_PASSWORD}`）。
- 已泄露处置：先轮换凭据，再谈改历史，轮换优先级高于抹历史（`git filter-repo` 也抹不掉已被克隆的副本）。
- 兜底门禁：`nexusops-plugins commit`（security-credential-* 凭据规则，双面：pre-commit 的 `commit-gate.sh` 扫 staged diff，注释行一并命中，commit-msg 的 `check-ai-signature.sh` 扫提交信息），检不住 ≠ 允许写，误报占位符化改写法，不绕门禁。

## AI 纪律（硬约束）

- AI 不手写版本字段：package.json `version` / pom `<revision>` / manifest.json `version` 由 `version apply` / 发版脚本按提交推导写入，AI 跑命令改、禁手工填数字（高频提交下「乱升」比「忘升」更难查）。
- AI 直接发起发版：发版步骤完成 compute → 功能点归位 → 发版脚本写版本字段 → 发版提交，不等人工指令，开发期只按功能点登记 `## [Unreleased]`，不碰版本字段。publish/deploy 与 major 执行前必须人确认，前者不可逆（发布不可重发、已发布版本不可变），后者是对外契约承诺。
- type 准确是版本正确性的上游：把 fix 写成 feat 就多升一档，AI 提交前自查 type，拿不准在 PR 描述里说明；BREAKING 必须显式标记，但内部重构 / UX / 文案不是 BREAKING。
- commit 署名口径：AI 署名与会话 id 自动注入，不剥除（`scripts/check-ai-signature.sh`，commit-msg hook）。
