# mysql

MySQL 查询通道（CLI skill）：查表结构、元数据与只读 SQL，不注册 MCP server。

## 安装

```bash
claude plugin install mysql@superone-plugins --scope project
```

## 使用

agent 直接使用本机 `mysql` / `mariadb` 客户端（`SHOW DATABASES` / `SHOW CREATE TABLE` / `SELECT` 等），用法与纪律见 `skills/mysql-query/SKILL.md`。建议配置只读账号。

## 配置

连接键放 `nexusops.env`：`MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE`。共享值写 `project.yaml`，机器私有值与密码写 `project.local.yaml`（gitignore）。密码经 `MYSQL_PWD` 传递。

```bash
set -a; eval "$(nexusops-plugins env)"; set +a
```
