---
name: maven-project-config
description: "Maven 配置项目化。当用户加 Maven wrapper、用 enforcer 锁 Maven 与 JDK 版本、配 settings/镜像/私仓，或想让新克隆开箱能构建时加载。"
argument-hint: "[项目根路径，如：.]"
---

# Maven 配置项目化：克隆即用

> Windows 上文中 `python3` 按 `python3 → python → py` 择一执行。

唯一验收标准：新机器克隆仓库、装好 JDK，直接 `./mvnw install` 就能成功，不靠口头约定，也不靠本机手工前置。凡是「看文档才知道要装、要拷、要先 install 某个仓」的配置，都还没跟项目走。

## 五件盘点

逐件判定现状，缺口进第二步补装。

| 件 | 跟项目走的判据 | 不跟项目走的表现 |
| --- | --- | --- |
| Maven 版本 | 仓内有 mvnw 和 `.mvn/wrapper/`，distributionUrl 锁版本 | 文档写「装 Maven 3.9.x」，脚本裸调 mvn |
| 构建前置校验 | enforcer 在构建链上验 Maven、JDK 版本 | 版本只写在项目文档里 |
| settings / 凭据 | 仓内只有占位模板，真实凭据在本机或 CI | settings.xml、镜像 URL 想进仓 |
| checkstyle 配置 | 仓根两件套与插件正典零漂移 | 手工拷贝，无漂移检查 |
| sibling 仓消费 | 一条脚本命令装好 sibling 依赖 | 文档写「cd ../base && mvn install」 |

盘点时做三件事：看仓根有没有 `mvnw` 和 `.mvn/`；grep 父 pom 链有没有 `maven-enforcer-plugin`；grep 构建脚本有没有 `command -v mvn` 之后的裸调用，再跑「checkstyle 接线与漂移检查」的漂移脚本。

## wrapper 落位

先按团队视角判断要不要 wrapper：内网要为 wrapper 多备一套下载凭据，而且 wrapper 只认 `MVNW_*`，不读 settings.xml。

- 团队已经统一维护 `~/.m2/settings.xml`、CI 又自带 Maven 工具时，只保留 enforcer 锁版本更省事。
- 内网镜像可以匿名读、或者需要离线自举时才加 wrapper。要加就按下面执行：

```bash
mvn wrapper:wrapper -Dmaven=<团队约定版本>
```

- 提交 `mvnw`、`mvnw.cmd`、`.mvn/wrapper/maven-wrapper.properties` 这三个，`maven-wrapper.jar` 用新式脚本无需入库。
- 版本号和 CI 实际用的版本对齐，问用户拍板；distributionUrl 默认官方源，内网环境改内网镜像 URL，同样问用户。
- `.gitattributes` 要声明 `mvnw text eol=lf` 和 `mvnw.cmd text eol=crlf`，否则 Windows 克隆后执行失败。
- 切换必须同批或紧随：构建脚本、CI 里的裸 `mvn` 不切 `./mvnw`，版本锁就形同虚设。存量切换细节见 [references/ci-adoption.md](references/ci-adoption.md)。
- 落点校验：`.mvn` 所在目录就是项目根（`${maven.multiModuleProjectDirectory}`）。父 pom 用它定位配置（checkstyle configLocation）时，加 wrapper 后要全量构建一次验证。
- 前后端同仓（monorepo）时，Maven 根可以在子目录（比如 `server/`）：wrapper、`.mvn/`、聚合 pom 和 checkstyle 配置一并放该目录，命令写 `./server/mvnw -f server/pom.xml`，构建脚本、CI、Dockerfile 的调用点同步切换。

## enforcer 双锁

让构建时即验版本：

- `requireMavenVersion` 锁 Maven 最低或区间版本，`requireJavaVersion` 锁 JDK。JDK 取值和 compiler 插件的 `release` 对齐，同一事实只写一处。
- 放进 `pluginManagement` 加 `plugins`，只入 pluginManagement 不生效。
- 落位按有效性排序：团队父 pom（多仓继承的那份）一次生效全团队，首选；各分组 pom 分别加，仓内自治但同一规则重复 N 份，记 note；聚合根 pom 无效，`<modules>` 不是继承关系，聚合根插件不传给子模块，写了等于没锁。
- 没有团队父 pom 时，单模块仓 enforcer 直接落该 pom 的 build 加 plugins，多模块仓各分组 pom 分别加，选第二档。
- 版本区间怎么定、dependencyConvergence 的误报代价，见 [references/enforcer-rules.md](references/enforcer-rules.md)。

## .mvn 与 settings 红线

- `.mvn/maven.config` 只放不带敏感信息的延续参数（比如 `-T 1C`），一行一个参数。
- settings.xml、镜像、私仓凭据永不进仓：真实凭据放本机 `~/.m2/settings.xml` 或 CI 凭据注入。仓内最多放 `docs/` 下的占位符模板（`${env.MAVEN_USER}` 形式），并注明怎么落到各自机器。
- 用 wrapper 且内网镜像需鉴权时，凭据放项目内 gitignored 的 `.mvn/maven-wrapper.env`（模板 `.example` 入库），在生成的 `mvnw` 顶部加三行 source，不改 shell、便于团队分发。wrapper 重新生成后要补回这三行，Windows 用 `.env.cmd`。
- 私仓发布坐标（`distributionManagement`）放团队父 pom 唯一定义处，业务仓继承，不在各仓重复。

## checkstyle 接线与漂移检查

- 正典（唯一真相源）是本 skill `assets/` 下的 checkstyle 注释配置两件套，不在下游仓建第二份维护副本。
- 接线时拷到仓根，父 pom 的 maven-checkstyle-plugin 经 `${maven.multiModuleProjectDirectory}` 引用仓根那份，多模块仓根拷一份全模块生效。
- 漂移检查只读不改文件：

```bash
python3 <skill目录>/scripts/checkstyle_drift.py --repo-root .
```

- 出参是每个文件一行 `EQUAL`、`DRIFT`（差异行数加前几行摘要）、`MISSING(仓根)`、`MISSING(正典)`。
- 退出码：0 零漂移，1 有漂移或缺件，2 路径错误。
- 漂移处置：先 `diff` 给用户确认，再以正典覆盖。覆盖属用户拍板项，下游可能在 suppressions 里有意定制。
- 插件正典升级后，在下游仓复跑本脚本。

## sibling 本地消费链

多仓协作里，基础仓（团队 base）还没发布到私服时，下游靠本地 `mvn install` 消费，把它脚本化进项目：

```bash
bash <skill目录>/scripts/install_sibling.sh --sibling ../base [--modules a,b] [--with-tests]
```

- 优先用 sibling 仓自己的 `./mvnw`（有 wrapper 则版本一致），没有就回退系统 `mvn`。
- 默认 `-DskipTests`。`--modules` 传模块目录时走 `-pl <模块> -am install`。
- 出参是判定行 `SIBLING-INSTALLED <范围>` 或 `SIBLING-INSTALL-FAILED <原因>`。
- 退出码：0 成功，1 构建失败，2 sibling 路径不存在或 mvn 不可用。
- 落位：技能脚本只是通用实现，项目内建议固化为 `scripts/install-base.sh` 薄封装，默认 sibling 路径写进项目配置，AGENTS、README 只写封装入口。

## 判例

正例：新仓接入，盘点发现缺 wrapper 和 enforcer，于是 `mvn wrapper:wrapper -Dmaven=3.9.9`（用户确认版本和内网镜像），enforcer 加进团队父 pom 锁 Maven 3.9+ 和 JDK 25，构建脚本全部切 `./mvnw`，漂移脚本报 EQUAL 入 CI 巡检。新机器克隆后只跑 `./mvnw -DskipTests install` 就通过，README 无需讲前置。

反例：

- wrapper 加了，但 CI 和 build 脚本仍裸调系统 mvn，两者版本可能不同，锁是虚设。
- enforcer 写进纯聚合根 pom，modules 不继承，等于没写。
- settings.xml 连镜像凭据一起提交进仓。
- checkstyle 文件在各仓各改各的，正典升级后没人知道哪份是准的。

## 验证清单：克隆即用五问

- [ ] 新克隆没有任何手工步骤，`./mvnw -DskipTests install` 通过（sibling 依赖已脚本化或已发布私服）。
- [ ] wrapper 锁的 Maven 版本和 CI 一致，构建脚本、CI 已全部走 `./mvnw`。
- [ ] enforcer 在有效落位（非聚合根），JDK 取值和 compiler release 一致。
- [ ] 仓内零凭据零真实镜像配置，settings 模板只有占位符。
- [ ] checkstyle 两件套和插件正典零漂移，漂移检查已入巡检。
