# AGENTS.md / docs/ / MEMORY.md 上下文模板

本文件是初始化 command 生成 ML1 起点骨架时参照的纯模板骨架，不含生成判定；占位符 `<...>` 按项目实际填，不臆造，扫到真实信息就替换。判定与方法（docs 结构选型、装配流程）在本插件其余 reference 与命令正文，docs 设计归 `superteam:project-knowledge`。载体分层只写地图与「AI 不知道就会写错」的事实，机制约束在 `.claude/rules/`，why 与长尾在 `docs/`，同一事实只留一处、其他载体写指针，判据见 `better-project:project-harness` 的 `carrier-placement.md`「加载分层与判重」。

## AGENTS.md 骨架（约 100-200 行，地图而非手册）

可复制模板是 [AGENTS.md.tmpl](../../assets/templates/AGENTS.md.tmpl)，按项目填实占位符。git 项目保留工作树隔离段，非 git 项目整段删除，`<发起时所在分支>` 按 `git branch --show-current` 填实，不臆造。目录段默认只写 `docs/` 一行指针加已建目录，不预列未建目录。

multi 工作区或 monorepo 多模块项目，在「目录结构」段后增设「仓库布局」表（模块、技术栈、职责加分流说明，multi 行对象是子仓、monorepo 行对象是模块目录），模板见 [structure.md](../../skills/project-knowledge/references/structure.md)「落位」节；monorepo 另有模块级 `<module>/AGENTS.md` 薄版（约 30-60 行，经确认确有独有复杂度的模块才生成，在该子树工作才按需加载，模板同 `structure.md`「落位」节），单仓项目不增设。

## docs/ README 骨架

`docs/README.md` 是知识库唯一入口（目录表、知识地图、跨目录约定），由 `nexusops-knowledge docs new readme` 生成，已存在跳过；知识目录按需用 `docs new <type>` 创建，不另设目录 README。

## MEMORY.md 骨架（根，空索引，本地记忆）

运行 `nexusops-knowledge memory init` 建空索引，已存在跳过。新建记忆走 `nexusops-knowledge memory new --slug <kebab> --description <摘要> --type <user|feedback|project|reference>`，自动补索引行；校验用 `nexusops-knowledge memory check`。

## `project.local.yaml` 骨架（项目根，机器私有信息收口）

`project.local.yaml` 是每台机器不一样的私有信息（仓外参考仓、基座仓绝对路径、连接信息、凭据）的唯一配置文件。纯 YAML，顶层 `nexusops.env` 分节（`KEY: value`），由 `nexusops-plugins` CLI 读取并深合并覆盖 `project.yaml`；shell 取值用 `nexusops-plugins env` 输出 `KEY=value` 供 `eval`，bash hook 不解析 YAML。本体 gitignore 不进仓，入库模板 `project.example.yaml` 跟 repo 走。

生成物（AGENTS.md、docs、rules）涉及本机绝对路径或个人信息时一律引用 KEY，禁写实际值。KEY 用语义化大写名，不加组织或品牌前缀（`project.local.yaml` 是项目级单文件，不存在跨项目键名冲突）；按服务或组件归属加限定词（`MYSQL_HOST`），避免与通用环境变量（`HOST`、`PORT`、`USER`、`PATH`、`HOME`、`SHELL`、`TZ`）同名。

`project.example.yaml` 可复制模板是 [project.example.yaml.tmpl](../../assets/templates/project.example.yaml.tmpl)（只放占位符）。`project.local.yaml` 本体按实情填实、不进 git（项目 `.gitignore` 补 `project.local.yaml`），已存在则只补缺失 KEY、不覆盖，不依赖 Claude Code 的 settings 注入。

## project-workspace 命令骨架

新成员 clone 后跑 `/project-workspace`，按项目基线检查环境、装依赖、装 git hooks、补齐插件，最后复核，用它替代静态环境清单。团队共享、入库，不写机器私有值（路径、账号、凭据都进 `project.local.yaml`）。可复制模板是 [project-workspace.md.tmpl](../../assets/templates/project-workspace.md.tmpl)。

生成判定（能力清单列哪些、每步填什么）在 project-workspace 命令的对应步骤，不在本骨架重复。纯文档仓的能力清单与依赖写「无」，步骤不删（保持结构稳定，update 好对账）；外部工具的安装命令由各插件 skill 与 README 自持，命令只做项目侧体检与编排。
