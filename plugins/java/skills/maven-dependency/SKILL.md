---
name: maven-dependency
description: "Maven 依赖治理。当用户新增、升级或删除依赖、定版本落位、BOM 收敛、选 scope、排查冲突或做依赖体检时加载。"
argument-hint: "[任务描述，如：新增 easyexcel 依赖 / 依赖体检 / 升级 jjwt]"
---

# Maven 依赖全生命周期治理

> Windows 上文中 `python3` 按 `python3 → python → py` 择一执行。

依赖治理的唯一目标：版本只有一个真相源，每个依赖的声明位置都可解释。pom 里一旦出现第二个版本说法（模块字面、兄弟 pom 属性、未定义占位符），就是漂移的开始。

边界（各归各处，本 skill 不越界）：自身模块版本的 freeze、bump 归版本管理规则；红线拦截走 lint CLI 仓的规则流程；漏洞审查归安全审查流程；框架级升版走重构的 uplift 轨。本 skill 只做依赖口径和收敛。

## 落位判定树

新增一个依赖前，先判「版本真相源放哪」，按类型分四支：

1. 内部坐标（本仓或 sibling 仓的模块构件）：真相源是目标模块自己的 pom。本仓分组 pom 的 dM 加版本属性引用，模块 pom 引无版本。禁模块字面版本，禁引用兄弟 pom 定义的属性。
2. 第三方、团队多仓共用（或属团队技术栈契约）：进团队父 pom（base 仓根）的版本属性加 dM，或 BOM import，下游仓零声明直接引无版本。
3. 第三方、仅本仓多模块共用：进本组（分组 pom）版本属性加本组 dM，模块引无版本。
4. 第三方、单模块独用：仍走分组 pom 属性化，模块字面属违规；单模块仓没有分组层时，属性和 dM 可以直接放该 pom。

灰色判例：跨分组共用但不属团队级的（本地开发工具类，其他仓不用），各分组各自属性化，域内自治，属性注释互指同一个版本。不硬拉进团队父 pom，避免 base 背本仓的工具债。

## scope、exclusions 与 optional 纪律

- scope 判定：只测试用给 `test`；容器或运行环境提供给 `provided`；编译不直接引用、运行时才加载（驱动、实现）给 `runtime`；默认 `compile` 不放宽。
- exclusions 每处必须带一行注释，写剔除哪个传递依赖、剔除理由（防旧漏洞、防双栈、防日志实现冲突）。无理由的 exclusion 等于埋雷，不写。
- optional 只对库型构件用，给下游选择权。应用模块内部依赖禁 optional，下游拿不到会运行时报错。
- 删除依赖前先查引用面（代码 import、配置引用、反射或 SPI 字符串），确认零引用再删。删后全量编译验证，不靠单模块编译通过就下结论。

## 冲突排查与收敛

```bash
./mvnw dependency:tree -Dverbose -Dscope=runtime    # 有 wrapper 用 wrapper；无则 mvn
```

- 按模块缩小面（`-pl <模块> -am`）。输出重定向到文件再判读，别在控制台扫。
- 四类关键行、dM 仲裁规则、收敛三步法见 [conflict-resolution](references/conflict-resolution.md)。
- 收敛的主战场在 dM 和属性，改模块声明顺序治标不治本。

## 健康巡检

一次性体检整个仓，纯静态，不调 mvn、不联网：

```bash
python3 <skill目录>/scripts/dependency_audit.py --repo-root . \
  --sibling-root ../base --parent-pom ../base/pom.xml \
  --report .claude/reports/java/dependency-audit-<YYYYMMDD>.md
```

- 入参：`--repo-root` 仓根（缺省 `.`）；`--sibling-root` 内部坐标基准仓（可重复）；`--parent-pom` 外部父 pom，补有效属性和 dM；`--report` 落盘路径（缺省仅 stdout）；`--rules R1,R4` 跑子集；`--known-pairs` 扩展双栈、命名对照表。
- 规则集：R1 第三方字面版本、R2 同 GA 多版本、R3 未定义属性引用、R4 内部版本混引。续：R5 双栈坐标、R6 命名口径分裂、R7 文档版本漂移、R8 悬空内部引用、R9 属性跨 pom 复制。
- 判定细节见脚本头注释。
- 退出码：0 零发现，1 有发现，2 环境错误（pom 缺失、XML 不合法）。这是分析工具语义，禁止接进 pre-commit 当门禁；拦截需求走 lint CLI 仓的规则流程。
- 报告落 `.claude/reports/java/`，首次落 `.claude/reports/.gitignore`（`*` 加 `!.gitignore`），不入库。

判读和修复的排序：先修会炸的（R3 未定义属性、R4 混引、R8 悬空），再修双口径（R9），然后卫生项（R1、R2、R5、R6），最后文档（R7）。修不修、哪些记 debt，由用户拍板。

## 升级专项

升级按 patch、minor、major、框架级分四档。框架级（Spring Boot、Cloud、JDK 大版本线）走上面边界的 uplift 轨出口，其余三档的判据和动作清单见 [references/upgrade-playbook.md](references/upgrade-playbook.md)。

发布动作（`mvn deploy`）永远由用户确认，本地 `install` 足够完成联动验证。

## 判例

正例：新增一个仅本仓两个模块用的库，版本属性和 dM 进分组 pom，模块两处引无版本，`dependency:tree` 确认解析到目标版本、无 conflict 行，再全量编译加受影响单测，对应单元的功能点变更记录一条（仅下游可感知时），体检报告 R1、R2 不新增。

反例：

- 在 web 模块 pom 直接写 `<version>4.0.0</version>`，另一模块再写一遍，同 GA 两处字面，升级时漏一处。
- 引用兄弟分组 pom 里定义的属性，解析成字面量占位符。
- 升级时只改下游仓不动 base，base install 后下游仍解析旧版本。
- 用 `mvn deploy` 当本地验证。

## 验证清单

- [ ] 新依赖通过了落位判定树，版本真相源唯一（无模块字面、无兄弟 pom 属性引用）。
- [ ] scope 合理，exclusions、optional 各带理由注释。
- [ ] `dependency:tree` 无新增 conflict 行，同 GA 单版本。
- [ ] 内部坐标版本与目标仓当前版本一致（audit R4 零发现）。
- [ ] 升级批次有前后依赖树快照和测试证据，跨仓按 base → 下游顺序验证。
- [ ] 巡检报告落 `.claude/reports/java/`，修复排序经用户拍板。
