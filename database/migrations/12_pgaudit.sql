-- ============================================================================
-- Kairos Church Administration System - Native Statement Logging
-- File: 12_pgaudit.sql
-- Purpose: Configure native PostgreSQL statement logging for audit visibility
--          using log_statement='mod' at database scope
-- ============================================================================
-- Execution Order: After 11_audit_trail.sql
-- Dependencies: Drizzle migrations 0000-0037, 09, 11
-- Note: This script is IDEMPOTENT - safe to run multiple times
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Prerequisites
-- ---------------------------------------------------------------------------
-- Native PostgreSQL logging requires:
-- 1) Superuser or database owner privileges to ALTER DATABASE
-- 2) PostgreSQL logging collector and log destination configured at server level
-- 3) New sessions for ALTER DATABASE settings to take effect

DO $$
DECLARE
    v_db TEXT;
BEGIN
    v_db := current_database();

    -- Log all data-changing and DDL statements for this database.
    EXECUTE format('ALTER DATABASE %I SET log_statement = %L', v_db, 'mod');

    -- Include elapsed time for each completed statement in server logs.
    EXECUTE format('ALTER DATABASE %I SET log_duration = %L', v_db, 'on');

    -- The API uses bound parameters, and members carries password_hash and
    -- password_reset_token. Without this, `log_statement` writes parameter
    -- values (including those credentials) to the server log. PostgreSQL 13+.
    IF current_setting('server_version_num')::INT >= 130000 THEN
        EXECUTE format('ALTER DATABASE %I SET log_parameter_max_length = %L', v_db, '0');
    END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Verification helpers (run manually)
-- ---------------------------------------------------------------------------
-- SHOW log_statement;
-- SHOW log_duration;
-- SHOW log_parameter_max_length;  -- expect 0 (PostgreSQL 13+)
-- SELECT datname, datconfig FROM pg_database WHERE datname = current_database();

-- ==========================================================================
-- END OF NATIVE STATEMENT LOGGING CONFIGURATION
-- ==========================================================================
