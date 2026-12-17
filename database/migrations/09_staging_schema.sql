-- ============================================================================
-- Kairos Church Administration System - STAGING Schema Mirror
-- File: 09_staging_schema.sql
-- Purpose: Create a staging schema mirroring the Drizzle public schema for ETL
--          preparation and legacy-data loading
-- ============================================================================
-- Execution Order: After the Drizzle migrations (and independent of 09/11/12)
-- Dependencies: Drizzle migrations 0000-0037
-- Note: This script is IDEMPOTENT - it drops and recreates the staging schema
-- Note: Every base table in public is mirrored automatically, so new Drizzle
--       tables appear in staging on the next run. Re-run after schema changes.
-- ============================================================================
-- What the mirror contains (CREATE TABLE ... LIKE public.x INCLUDING ALL):
--   columns, UUID defaults, NOT NULL, CHECK constraints and indexes (including
--   the unique indexes ON CONFLICT upserts rely on).
-- What it does NOT contain:
--   foreign keys, triggers, row-level security policies and audit triggers.
--   Staging is not RLS-protected; limit access with ordinary GRANTs.
-- public.row_audit_log is not mirrored (nothing in staging writes to it).
-- ============================================================================

DROP SCHEMA IF EXISTS staging CASCADE;
CREATE SCHEMA staging;
COMMENT ON SCHEMA staging IS 'Mirror of the public (Drizzle) schema for staging, validation and ETL ingestion of legacy group data';

DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename <> 'row_audit_log'
        ORDER BY tablename
    LOOP
        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS staging.%I (LIKE public.%I INCLUDING ALL)',
            t.tablename, t.tablename
        );
    END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- SAME updated_at BEHAVIOUR AS public
-- -----------------------------------------------------------------------------
-- Reuses public.update_updated_at_column() on every staging table that has an
-- updated_at column, so updates behave the same way as in the app schema.

DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN
        SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables tb
          ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
        WHERE c.table_schema = 'staging'
          AND c.column_name = 'updated_at'
          AND tb.table_type = 'BASE TABLE'
        ORDER BY c.table_name
    LOOP
        EXECUTE format(
            'DROP TRIGGER IF EXISTS %I ON staging.%I;',
            'set_' || t.table_name || '_updated_at', t.table_name
        );
        EXECUTE format(
            'CREATE TRIGGER %I BEFORE UPDATE ON staging.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();',
            'set_' || t.table_name || '_updated_at', t.table_name
        );
    END LOOP;
END;
$$;

-- ============================================================================
-- END OF STAGING SCHEMA
-- ============================================================================
