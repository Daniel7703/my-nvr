"""Peewee migrations -- 043_create_chat_conversations.py.

Creates the server-side chat conversations, their messages, the collapsible
trace blocks attached to those messages, and the write tool calls that are
paused waiting for a user decision.
"""

import peewee as pw

SQL = pw.SQL


def migrate(migrator, database, fake=False, **kwargs):
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "chatconversation" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"user" VARCHAR(30) NOT NULL, '
        '"title" VARCHAR(200), '
        '"frozen_at" DATETIME NOT NULL, '
        '"created_at" DATETIME NOT NULL, '
        '"updated_at" DATETIME NOT NULL)'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chatconversation_user_updated" '
        'ON "chatconversation" ("user", "updated_at")'
    )
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "chatmessage" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"conversation_id" VARCHAR(32) NOT NULL, '
        '"seq" INTEGER NOT NULL, '
        '"role" VARCHAR(20) NOT NULL, '
        '"content" TEXT, '
        '"tool_calls" TEXT, '
        '"tool_call_id" VARCHAR(64), '
        '"name" VARCHAR(100), '
        '"created_at" DATETIME NOT NULL)'
    )
    migrator.sql(
        'CREATE UNIQUE INDEX IF NOT EXISTS "chatmessage_conversation_seq" '
        'ON "chatmessage" ("conversation_id", "seq")'
    )
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "chattraceblock" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"conversation_id" VARCHAR(32) NOT NULL, '
        '"message_id" VARCHAR(32), '
        '"seq" INTEGER NOT NULL, '
        '"kind" VARCHAR(20) NOT NULL, '
        '"parent_id" VARCHAR(32), '
        '"title" VARCHAR(200), '
        '"status" VARCHAR(20) NOT NULL, '
        '"started_at" DATETIME NOT NULL, '
        '"ended_at" DATETIME, '
        '"content" TEXT, '
        '"meta" TEXT)'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chattraceblock_conversation_seq" '
        'ON "chattraceblock" ("conversation_id", "seq")'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chattraceblock_message_seq" '
        'ON "chattraceblock" ("message_id", "seq")'
    )
    migrator.sql(
        'CREATE TABLE IF NOT EXISTS "chatpendingapproval" ('
        '"id" VARCHAR(32) NOT NULL PRIMARY KEY, '
        '"conversation_id" VARCHAR(32) NOT NULL, '
        '"run_id" VARCHAR(32) NOT NULL, '
        '"call_id" VARCHAR(64) NOT NULL, '
        '"tool_name" VARCHAR(100) NOT NULL, '
        '"arguments" TEXT NOT NULL, '
        "\"status\" VARCHAR(20) NOT NULL DEFAULT 'pending', "
        '"created_at" DATETIME NOT NULL, '
        '"decided_at" DATETIME)'
    )
    migrator.sql(
        'CREATE UNIQUE INDEX IF NOT EXISTS "chatpendingapproval_run_call" '
        'ON "chatpendingapproval" ("run_id", "call_id")'
    )
    migrator.sql(
        'CREATE INDEX IF NOT EXISTS "chatpendingapproval_conversation_status" '
        'ON "chatpendingapproval" ("conversation_id", "status")'
    )


def rollback(migrator, database, fake=False, **kwargs):
    migrator.sql('DROP TABLE IF EXISTS "chatpendingapproval"')
    migrator.sql('DROP TABLE IF EXISTS "chattraceblock"')
    migrator.sql('DROP TABLE IF EXISTS "chatmessage"')
    migrator.sql('DROP TABLE IF EXISTS "chatconversation"')
