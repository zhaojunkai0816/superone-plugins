---
name: mysql-query
description: "MySQL 查询通道（直接用 mysql 客户端），查表结构/元数据/数据、执行只读 SQL。当用户要「查 MySQL 表结构 / 看数据库表 / 连库核对数据 / 查 schema / 执行 SQL / MySQL 里有什么表 / 这个字段什么意思 / 对一下库里的数据」时使用。"
allowed-tools: Bash
---

# mysql-query —— MySQL 查询通道

直接调本机 `mysql`（或 `mariadb`）客户端，不写包装脚本。

## 前置检查

```bash
command -v mysql || command -v mariadb || echo "缺少 MySQL client，先装 mysql-client（brew install mysql-client / apt install default-mysql-client）"
```

没装就把安装命令给用户，不静默跳过、不伪造结果。

## 连接配置

连接键从 `nexusops.env` 读：`MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_DATABASE`。
团队共享值（host / port / user / 库名）写项目 `project.yaml` 的 `nexusops.env`。
密码与个人账号写 `project.local.yaml` 的 `nexusops.env`（gitignore）。

取值交给 CLI，不自己解析 YAML：

```bash
set -a
eval "$(nexusops-plugins env)"
set +a
```

只取单个键：

```bash
nexusops-plugins config env.MYSQL_HOST
```

缺 CLI 或键缺失时向用户要连接参数，不猜凭据。

密码经 `MYSQL_PWD` 传给客户端，不进命令行参数、不进插件仓库。
不用 `~/.my.cnf` 等第二个配置文件。

远程库把 `MYSQL_HOST` 指向远端。
需要跳板机时先建 SSH 隧道，再把 host / port 指向本地转发端口：

```bash
ssh -N -L 13306:db.internal:3306 ops@bastion.example.com
# 另开终端：MYSQL_HOST=127.0.0.1 MYSQL_PORT=13306
```

## 常用命令

标准 `mysql -e` 用法直接写。
非显然点：显式带 utf8mb4，防中文乱码与旧 `utf8`（utf8mb3）截断：

```bash
mysql --default-character-set=utf8mb4 \
  -h "$MYSQL_HOST" -P "${MYSQL_PORT:-3306}" -u "$MYSQL_USER" \
  -e "SHOW CREATE TABLE db.table"
```

探索大表或宽表先 `LIMIT`，只选需要的列。
读二进制 / 大字段用 `--binary-as-hex`（8.0.19+）或 `HEX(col)`，别把原始字节灌进终端。

## 连接排障（按报错对号）

- 连不上（`Connection refused`）：核对 `$MYSQL_HOST` / `$MYSQL_PORT`，确认端口在听与隧道存活。
- 认证失败（`Access denied for user`）：核对 `$MYSQL_USER` / `$MYSQL_PWD`。
  - 授权主机要匹配，`127.0.0.1` 与 `localhost` 是两条不同记录。
- 超时（`Lost connection` / `connect timeout`）：加 `--connect-timeout=5` 复测，再查网络、安全组与 SSH 隧道。
- 权限不足（`command denied` / 看不到目标表）：跑下方授权查询，确认只读账号的授权范围。
  - 缺权限找 DBA 补，不换高权账号。
- 库不存在（`Unknown database`）：`SHOW DATABASES;` 核对库名大小写，再确认 `$MYSQL_DATABASE`。

端口探活与授权查询：

```bash
nc -zv "$MYSQL_HOST" "${MYSQL_PORT:-3306}"
mysql --default-character-set=utf8mb4 -h "$MYSQL_HOST" -P "${MYSQL_PORT:-3306}" -u "$MYSQL_USER" -e "SHOW GRANTS FOR CURRENT_USER();"
```

## 使用纪律

- 先只读：默认用只读账号，写操作（INSERT / UPDATE / DELETE / DDL）走 `db:db-design-migration` 的受控流程。
- 大表探索加 `LIMIT`，确认口径后再聚合。
- 跨库用 `库名.表名`，先 `SHOW DATABASES`。
- 结果如实报告：连接失败 / 权限不足 / 库不存在，原样报 stderr 并给排查方向（host / port / 账号 / 网络），不猜数据。
- 不做迁移：DDL / 数据修复的方法论归 `db:db-design-migration`。
