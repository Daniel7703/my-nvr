"""Peewee migrations -- 044_create_chat_artifacts.py.

Creates the registry of downloadable files produced during chat conversations,
including generated reports, exported videos, and image references.
"""

import peewee as pw

SQL = pw.SQL


def migrate(migrator, database, fake=False, **kwargs):
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "chatartifact" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"conversation_id" VARCHAR(32) NOT NULL, '
        '"message_id" VARCHAR(32), '
        '"kind" VARCHAR(20) NOT NULL, '
        '"name" VARCHAR(200) NOT NULL, '
        '"media_type" VARCHAR(100) NOT NULL, '
        '"storage_path" VARCHAR(500) NOT NULL, '
        '"size_bytes" INTEGER NOT NULL DEFAULT 0, '
        "\"status\" VARCHAR(20) NOT NULL DEFAULT 'ready', "
        '"cameras" TEXT, '
        '"preview" TEXT, '
        '"created_at" DATETIME NOT NULL, '
        '"expires_at" DATETIME)'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chatartifact_conversation_created" '
        'ON "chatartifact" ("conversation_id", "created_at")'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chatartifact_expires_at" '
        'ON "chatartifact" ("expires_at")'
    )


def rollback(migrator, database, fake=False, **kwargs):
    migrator.sql('DROP TABLE IF EXISTS "chatartifact"')
