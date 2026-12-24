# mysql

MySQL 查询通道——**skill，零常驻进程**。agent 直接用本机 `mysql`/`mariadb` 客户端查表结构、元数据与数据；不注册 MCP server，也不写包装脚本。

## 能力

skill 教 agent 用标准客户端命令：

| 能力 | 命令 |
| --- | --- |
| 连通性 | `mysql -e "SELECT 1"` |
| 库 / 表 | `SHOW DATABASES` · `SHOW TABLES` |
| 表结构元数据 | `SHOW CREATE TABLE <db.table>` |
| 只读查询 | `SELECT ... LIMIT N` |
| 远程 | `mysql -h <host> -P <port> -u <user> -e "..."` |

用法与纪律见 [skills/mysql-query/SKILL.md](skills/mysql-query/SKILL.md)。

## 前置检查

```bash
command -v mysql || command -v mariadb || echo "缺少 MySQL client"
```

没装先装 MySQL 客户端（`brew install mysql-client` / `apt install default-mysql-client`），不静默跳过。

## 配置（`project.yaml` 共享 + `project.local.yaml` 私有）

连接键放 `nexusops.env`：`MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE`。团队共享值写 `project.yaml`，机器私有值与密码写 `project.local.yaml`（gitignore，同键覆盖）。

执行前用 CLI 展开，不手工解析 YAML：

```bash
set -a; eval "$(nexusops-plugins env)"; set +a
nexusops-plugins config env.MYSQL_HOST   # 单键读取
```

密码经 `MYSQL_PWD` 传给客户端，**不进命令行、不进项目文件、不进插件仓库**。不需要 `~/.my.cnf`；高级项（SSL/超时/字符集）也写成 `nexusops.env` 键或 mysql 命令参数。

## 安全建议

给 agent 用**只读账号**（仅 SELECT 权限）。写操作走受控流程，不要让 agent 裸写库。

## 官方信息

| 项 | 值 |
| --- | --- |
| 客户端 | MySQL client / MariaDB client（`mysql` 或 `mariadb`） |
| 生态参考 | <https://dev.mysql.com/doc/refman/8.0/en/mysql.html> |
| 配置 | `project.yaml`（共享）+ `project.local.yaml`（机器私有），经 `nexusops-plugins` CLI 读取 |
