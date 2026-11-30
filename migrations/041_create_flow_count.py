"""Peewee migrations -- 041_create_flow_count.py.

Creates the hourly aggregate table used by crossing-line flow counting.
"""

import peewee as pw

SQL = pw.SQL


def migrate(migrator, database, fake=False, **kwargs):
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "flowcount" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"camera" VARCHAR(20) NOT NULL, '
        '"line" VARCHAR(100) NOT NULL, '
        '"direction" VARCHAR(100) NOT NULL, '
        '"label" VARCHAR(20) NOT NULL, '
        '"bucket_start" DATETIME NOT NULL, '
        '"count" INTEGER NOT NULL DEFAULT 0)'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "flowcount_camera" ON "flowcount" ("camera")'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "flowcount_bucket_start" '
        'ON "flowcount" ("bucket_start")'
    )
    migrator.sql(
        "CREATE UNIQUE INDEX IF NOT EXISTS "
        '"flowcount_camera_line_direction_label_bucket_start" '
        'ON "flowcount" ("camera", "line", "direction", "label", "bucket_start")'
    )


def rollback(migrator, database, fake=False, **kwargs):
    migrator.sql('DROP TABLE IF EXISTS "flowcount"')
