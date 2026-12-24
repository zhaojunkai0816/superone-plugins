# 插件反模式红线（known-bad-patterns）

## 一、通用方法论 skill 自包含（P0）

通用方法论 skill 不读项目本地 `.claude/rules/`，项目专属靠 agent 运行时 Grep 代码；例外：superteam 编排入口可读项目 rules 拿机制实例化（存在则读、缺失标待确认、不阻塞）。引用方向单向 agent → skill，用完整 `插件名:skill名`，已收录同源用自家版。

## 二、不硬编码具体项目业务名（P0）

需求标识从 `$ARGUMENTS` / `args` 传入；agent 只给方法论框架，项目需求源运行时 Grep。

## 三、同名 agent 跨插件靠命名空间共存（P1）

同名 agent 跨插件靠命名空间共存（`superteam:code-reviewer` 与 `feature-dev:code-reviewer` 不冲突），禁删同名 agent 解冲突。

## 四、交付链用入口编排，不用 workflow 脚本（P0）

主会话用 Agent 工具按复杂度动态调度交付链，门控失败当场返工；不用 workflow 脚本；入口形态见 `plugin-authoring.md`。

## 五、skill description 必须有触发词（P0）

写用户会自然说的关键词；写法见 `better-harness:better-skill` 的 `authoring-workflow.md`「description 硬口径」。

## 七、hook 脚本静默、不阻塞 Claude（P0）

失败 / 诊断一律静默 exit 0，不弹 stderr、不阻塞；实现见 `plugin-authoring.md` 失败静默节。

## 八、description 只写正向触发（P0）

不写否定边界与归属路由；跨引用只允许顺序前置与必须换入口的语义区分；判据见 `better-harness:better-skill` 的 `authoring-workflow.md`「description 硬口径」。

## 九、反模式/规范条目分级（P1）

机检只判事实：存在性、解析性、结构合法性（文件 / 引用 / frontmatter / 编号 / 围栏）；语感、比例、长度、符号意图不机检，交 `better-harness:better-writing` 与组件评审。合规改写无损信息且不依赖上下文才判 ERROR；风格规则大面积报官方语料 ERROR 则降 WARN 或删除。

## 十、人读文档用链接，AI 加载内容用路径（P0）

- 人读文档（spec / 审查报告 / memory / 知识文档 / README）引用项目内文件用 markdown 相对链接，禁绝对路径；行内代码只给标识符 / 命令 / 目录。
- AI 加载内容（SKILL.md、references、commands、agents）用行内代码路径加决策点触发句（如 `需要完整字段表时读 references/x.md`）；跨插件引用写 `插件:skill`；插件内容不链仓库 docs；reference 不回指 SKILL.md。
- 引用只留决策点：禁自指、装饰性点名、同一行重复挂同一目标（逐节证据 / 变更同步清单除外）；已在上下文的自动加载 / 自动触发 / 预载载体不再写引用（跨工具回退例外：不支持 frontmatter 预载时保留核心 skill 加载句）。
- 链接图单向：入口 → 细节、消费者 → owner、索引 → 页面；主子关系可双向引用；对等 peer 无 owner 互指才判环，两边互指时选 owner，共享内容抽公共 owner。

## 十一、新 skill 落地要接线（P0）

生产端进角色 agent 装配清单，审查端进审查门对照；中继 ≤ 一跳，工具 / 直驱型不接。

## 十二、插件文案不写项目来源归属（P0）

「提炼自 XX」整句删，不写项目文档锚点、不绑项目专属库名；外部借鉴只放插件 README。

## 十三、可执行脚本落 scripts/（P0）

文档只写调用 + 出参 + 退出码；模板即产物豁免；收录插件禁改。语言与跨平台约束见 `plugin-authoring.md`「脚本规范」。

## 十五、正文不写死环境专属命令流水线（P1）

方法论留正文，可变参数进 `scripts/`；文档只写调用 + 出参 + 退出码。

## 十六、目录结构跟随生态/框架约定（P0）

Vue `views/`、React `pages/`、Umi / Next / Nuxt 路由目录；页面域私有代码就近，≥2 业务域共用才提顶层；不硬推自造体系。

## 十七、文档索引层不堆料（P0）

description 一句话（≤150 字）；表格只做索引、单格 ≤1 句；明细沉插件 README；插件 README 不链其他插件文件。

## 十八、插件内容只放执行事实（P0）

无「暂缓 / 待定 / 预研」表述；讨论与迁移路线落 `docs/topics/`，插件与 docs 不互相引用。

## 十九、skill description 短、祈使、正向触发在前（P0）

只写触发不写工作流总结；1–1024 字符（+ `when_to_use` 合计 1536 截断），触发短语 ≤10、关键词 ≤8。判据见 `better-harness:better-skill` 的 `authoring-workflow.md`「description 硬口径」。

## 二十一、command 正文不写跨入口边界矩阵（P0）

正文只留「不在本命令做 X → `/plugin:cmd`」重定向；分工写 description 一句 + 插件 README。

## 二十二、reference 按消费者拆分（P1）

一份 reference 服务 ≥3 种互不相干工作流就按消费者拆文件；跨文件引用写文件名 + 节名。判据见 `better-harness:better-skill` 的 `authoring-workflow.md`「正文与 reference 边界」与 `design-criteria.md`「结构模式与拆分」。

## 二十三、配置 schema 只写一处（P0）

同一字段表只写一处；唯一载体与读取约定见 `plugin-development.md`「配置载体」。

## 二十四、用户可见文本说人话（P0）

结论先行、下一步在后；禁裸内部代号；评审枚举翻成人话；报告先写 3–5 行人话摘要。

## 二十五、上下文载体卫生（P0）

同一事实同一加载域只留一份（AGENTS / rules / docs / skill / README）；常驻层只放判定；checklist 只留产物验证或纪律收尾；跨域副本首行写投影。判据见 `better-harness:better-architecture` 的 `architecture-method.md`「加载域与重复判定」；经验纪律见 `better-harness:better-writing` 与组件评审。

## 二十六、living 文档只写现状（P0）

删 / 迁对象时引用句一并删光，不写「已退役 / 已迁移 /（原 X）」；判据见 `decision-hygiene.md`。

## 二十八、手动 command 不带 disable-model-invocation（P0）

手动入口一律不带 `disable-model-invocation`（v2.1.332 实测该键连用户 `/` 菜单一并藏掉）。

## 二十九、skill 内容压缩与引用（P0/P1）

压缩三层：删掉后模型仍做对且非团队硬门的通识删；模型知道但压力下会跳的纪律压成一句祈使句并留后果；团队裁定、非显然判断、选型陷阱留。骨架只留最小团队形，模板与后果句不删；合并轴是「每次写都用吗 + 触发词是否与 hub 竞争」，不按行数合并。引用只允许决策点加载、顺序交接、边界排除；禁裸「见 X」、禁 reference 回指自身 SKILL.md、拷贝件自包含。操作手册口吻，能调 CLI 就不手写格式。

## 三十、删除跨插件引用句要整句删（P0）

删除文档中的其他插件名或归属分流引用时，整句删除，不改写成「不在本插件范围 / 范围外事项 / 由外部 Owner 负责」的泛化边界残句。文档只写本插件做什么和何时用，不写不负责什么给别人。判据：删掉这句后，文档仍完整描述现状 → 它是边界残句，直接删。例：「只审查 Harness 资产；项目知识库文档表达交 X」整行删除，不改写成「项目知识库文档表达不在本插件范围」。
