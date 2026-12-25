# 基础设施基线：仅建库/公共 schema，不建业务表。业务表由应用迁移（Flyway）演进。
-- 数据库由 POSTGRES_DB 创建；此文件仅放首启必需的基础对象。
SELECT 1;