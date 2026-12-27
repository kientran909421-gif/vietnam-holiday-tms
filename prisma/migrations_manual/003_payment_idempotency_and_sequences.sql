-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 003 (FINAL HARDENED PRODUCTION IMPLEMENTATION)
-- Target: Supabase Production dedsraildjllurgrayns (PostgreSQL 16)
-- Execute manually in Supabase SQL Editor AFTER completing backup.
-- Entire migration executes atomically inside a single transaction.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. PRE-FLIGHT GUARD: Verify target tables exist
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.payments') IS NULL THEN
    RAISE EXCEPTION 'Migration 003 aborted: Table public.payments does not exist.';
  END IF;
  IF to_regclass('public.bookings') IS NULL THEN
    RAISE EXCEPTION 'Migration 003 aborted: Table public.bookings does not exist.';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. PAYMENTS COLUMNS & BACKFILL INTEGRITY
-- Distinguishes newly added bank_fee_vnd vs pre-existing bank_fee_vnd:
--   Case 1 (column absent): add column with DEFAULT 0, then backfill rows with bank_fee_original > 0.
--   Case 2 (column present & values valid): verify all rows match expected formula, skip UPDATE.
--   Case 3 (column present & values invalid): RAISE EXCEPTION (never silently overwrite).
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_col RECORD;
  v_bank_fee_vnd_created BOOLEAN := FALSE;
  v_invalid_source_rows INT;
  v_mismatch_rows INT;
BEGIN
  -- 2a. bank_fee_vnd
  SELECT data_type, numeric_precision, numeric_scale, is_nullable, column_default
  INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'payments'
    AND column_name = 'bank_fee_vnd';

  IF FOUND THEN
    IF v_col.data_type <> 'numeric'
       OR v_col.numeric_precision <> 18
       OR v_col.numeric_scale <> 2
       OR v_col.is_nullable <> 'NO'
       OR v_col.column_default IS NULL
       OR NOT (
         btrim(
           regexp_replace(
             regexp_replace(v_col.column_default, '::[a-zA-Z0-9_ (),]+$', ''),
             '^\(+|\)+$', '', 'g'
           )
         ) ~ '^0(\.0+)?$'
       ) THEN
      RAISE EXCEPTION 'Migration 003 aborted: payments.bank_fee_vnd exists with unexpected definition (type=%, prec=%, scale=%, nullable=%, default=%).',
        v_col.data_type, v_col.numeric_precision, v_col.numeric_scale, v_col.is_nullable, v_col.column_default;
    END IF;
  ELSE
    ALTER TABLE public.payments
      ADD COLUMN bank_fee_vnd DECIMAL(18, 2) NOT NULL DEFAULT 0;
    v_bank_fee_vnd_created := TRUE;
  END IF;

  -- 2b. idempotency_key
  SELECT data_type, character_maximum_length, is_nullable
  INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'payments'
    AND column_name = 'idempotency_key';

  IF FOUND THEN
    IF v_col.data_type <> 'character varying'
       OR v_col.character_maximum_length <> 128
       OR v_col.is_nullable <> 'YES' THEN
      RAISE EXCEPTION 'Migration 003 aborted: payments.idempotency_key exists with unexpected definition (type=%, max_len=%, nullable=%).',
        v_col.data_type, v_col.character_maximum_length, v_col.is_nullable;
    END IF;
  ELSE
    ALTER TABLE public.payments
      ADD COLUMN idempotency_key VARCHAR(128);
  END IF;

  -- 2c. payload_hash
  SELECT data_type, character_maximum_length, is_nullable
  INTO v_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'payments'
    AND column_name = 'payload_hash';

  IF FOUND THEN
    IF v_col.data_type <> 'character varying'
       OR v_col.character_maximum_length <> 64
       OR v_col.is_nullable <> 'YES' THEN
      RAISE EXCEPTION 'Migration 003 aborted: payments.payload_hash exists with unexpected definition (type=%, max_len=%, nullable=%).',
        v_col.data_type, v_col.character_maximum_length, v_col.is_nullable;
    END IF;
  ELSE
    ALTER TABLE public.payments
      ADD COLUMN payload_hash VARCHAR(64);
  END IF;

  -- 3. Validate source columns before backfill or verification
  SELECT COUNT(*) INTO v_invalid_source_rows
  FROM public.payments
  WHERE (bank_fee_original IS NOT NULL AND bank_fee_original < 0)
     OR (exchange_rate IS NOT NULL AND exchange_rate <= 0)
     OR (bank_fee_original IS NOT NULL AND bank_fee_original > 0 AND exchange_rate IS NULL);

  IF v_invalid_source_rows > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: % payment row(s) have negative bank_fee_original, non-positive exchange_rate, or NULL exchange_rate with positive bank_fee_original.',
      v_invalid_source_rows;
  END IF;

  IF v_bank_fee_vnd_created THEN
    -- Case 1: Column was just added with DEFAULT 0 -> safe deterministic backfill
    UPDATE public.payments
    SET bank_fee_vnd = ROUND(bank_fee_original * exchange_rate, 2)
    WHERE bank_fee_original IS NOT NULL
      AND exchange_rate IS NOT NULL
      AND bank_fee_original > 0
      AND exchange_rate > 0
      AND bank_fee_vnd = 0;
  END IF;

  -- Verify integrity for ALL cases (Case 1 post-backfill, Case 2 valid pre-existing, Case 3 invalid pre-existing -> ABORT)
  SELECT COUNT(*) INTO v_mismatch_rows
  FROM public.payments
  WHERE (
          (bank_fee_original IS NULL OR bank_fee_original = 0)
          AND bank_fee_vnd IS DISTINCT FROM 0::numeric(18, 2)
        )
     OR (
          bank_fee_original IS NOT NULL
          AND bank_fee_original > 0
          AND bank_fee_vnd IS DISTINCT FROM ROUND(bank_fee_original * exchange_rate, 2)
        );

  IF v_mismatch_rows > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: % existing payment row(s) have bank_fee_vnd inconsistent with ROUND(bank_fee_original * exchange_rate, 2). Refusing to overwrite without manual audit.',
      v_mismatch_rows;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4. FULL UNIQUE INDEX ON payments(idempotency_key)
-- Verifies pg_index catalog attributes (indisunique, indisvalid, indisready,
-- indrelid, indnkeyatts=1, indnatts=1, indpred IS NULL, indexprs IS NULL,
-- key column = idempotency_key) AND pg_indexes.indexdef.
-- Never drops or recreates an existing mismatched index.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_dup_keys INT;
  v_idx RECORD;
  v_expected_def CONSTANT TEXT := 'CREATE UNIQUE INDEX payments_idempotency_key_key ON public.payments USING btree (idempotency_key)';
BEGIN
  SELECT COUNT(*) INTO v_dup_keys
  FROM (
    SELECT idempotency_key
    FROM public.payments
    WHERE idempotency_key IS NOT NULL
    GROUP BY idempotency_key
    HAVING COUNT(*) > 1
  ) d;

  IF v_dup_keys > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: Found % duplicate non-null idempotency_key value(s) in public.payments.', v_dup_keys;
  END IF;

  SELECT
    c.relname AS indexname,
    i.indrelid,
    i.indisunique,
    i.indisvalid,
    i.indisready,
    i.indnkeyatts,
    i.indnatts,
    (i.indpred IS NOT NULL) AS has_predicate,
    (i.indexprs IS NOT NULL) AS has_expressions,
    a.attname AS key_column,
    pgi.indexdef
  INTO v_idx
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_index i ON i.indexrelid = c.oid
  LEFT JOIN pg_attribute a
    ON a.attrelid = i.indrelid
   AND a.attnum = i.indkey[0]
   AND i.indnkeyatts = 1
  LEFT JOIN pg_indexes pgi
    ON pgi.schemaname = n.nspname
   AND pgi.indexname = c.relname
  WHERE n.nspname = 'public'
    AND c.relname = 'payments_idempotency_key_key'
    AND c.relkind = 'i';

  IF FOUND THEN
    IF v_idx.indrelid <> 'public.payments'::regclass
       OR v_idx.indisunique IS DISTINCT FROM TRUE
       OR v_idx.indisvalid IS DISTINCT FROM TRUE
       OR v_idx.indisready IS DISTINCT FROM TRUE
       OR v_idx.indnkeyatts <> 1
       OR v_idx.indnatts <> 1
       OR v_idx.has_predicate IS DISTINCT FROM FALSE
       OR v_idx.has_expressions IS DISTINCT FROM FALSE
       OR v_idx.key_column IS DISTINCT FROM 'idempotency_key'
       OR v_idx.indexdef IS DISTINCT FROM v_expected_def THEN
      RAISE EXCEPTION 'Migration 003 aborted: Existing index payments_idempotency_key_key failed catalog validation (table=%, unique=%, valid=%, ready=%, key_cols=%, natts=%, pred=%, expr=%, col=%, def=%).',
        v_idx.indrelid::regclass, v_idx.indisunique, v_idx.indisvalid, v_idx.indisready,
        v_idx.indnkeyatts, v_idx.indnatts, v_idx.has_predicate, v_idx.has_expressions,
        v_idx.key_column, v_idx.indexdef;
    END IF;
  ELSE
    CREATE UNIQUE INDEX payments_idempotency_key_key
      ON public.payments (idempotency_key);

    SELECT
      c.relname AS indexname,
      i.indrelid,
      i.indisunique,
      i.indisvalid,
      i.indisready,
      i.indnkeyatts,
      i.indnatts,
      (i.indpred IS NOT NULL) AS has_predicate,
      (i.indexprs IS NOT NULL) AS has_expressions,
      a.attname AS key_column,
      pgi.indexdef
    INTO v_idx
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_index i ON i.indexrelid = c.oid
    LEFT JOIN pg_attribute a
      ON a.attrelid = i.indrelid
     AND a.attnum = i.indkey[0]
     AND i.indnkeyatts = 1
    LEFT JOIN pg_indexes pgi
      ON pgi.schemaname = n.nspname
     AND pgi.indexname = c.relname
    WHERE n.nspname = 'public'
      AND c.relname = 'payments_idempotency_key_key'
      AND c.relkind = 'i';

    IF NOT FOUND
       OR v_idx.indrelid <> 'public.payments'::regclass
       OR v_idx.indisunique IS DISTINCT FROM TRUE
       OR v_idx.indisvalid IS DISTINCT FROM TRUE
       OR v_idx.indisready IS DISTINCT FROM TRUE
       OR v_idx.indnkeyatts <> 1
       OR v_idx.indnatts <> 1
       OR v_idx.has_predicate IS DISTINCT FROM FALSE
       OR v_idx.has_expressions IS DISTINCT FROM FALSE
       OR v_idx.key_column IS DISTINCT FROM 'idempotency_key'
       OR v_idx.indexdef IS DISTINCT FROM v_expected_def THEN
      RAISE EXCEPTION 'Migration 003 aborted: Post-create validation failed for payments_idempotency_key_key (def=%).',
        v_idx.indexdef;
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. BOOKING NON-NEGATIVE CHECK CONSTRAINT (Exact canonical verification, no DROP)
-- Requires exact contype = 'c', convalidated = TRUE, and full AND expression.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_bad_bookings INT;
  v_con RECORD;
  v_expected_condef CONSTANT TEXT := 'CHECK (((total_amount_original >= (0)::numeric) AND (paid_amount_original >= (0)::numeric) AND (balance_due_original >= (0)::numeric)))';
BEGIN
  SELECT COUNT(*) INTO v_bad_bookings
  FROM public.bookings
  WHERE total_amount_original IS NULL
     OR paid_amount_original IS NULL
     OR balance_due_original IS NULL
     OR total_amount_original < 0
     OR paid_amount_original < 0
     OR balance_due_original < 0;

  IF v_bad_bookings > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: % booking row(s) have NULL or negative amount values.', v_bad_bookings;
  END IF;

  SELECT
    contype,
    convalidated,
    pg_get_constraintdef(oid) AS condef
  INTO v_con
  FROM pg_constraint
  WHERE conrelid = 'public.bookings'::regclass
    AND conname = 'chk_booking_non_negative_amounts';

  IF FOUND THEN
    IF v_con.contype <> 'c'
       OR v_con.convalidated IS DISTINCT FROM TRUE
       OR regexp_replace(btrim(v_con.condef), '\s+', ' ', 'g') <> v_expected_condef THEN
      RAISE EXCEPTION 'Migration 003 aborted: Existing constraint chk_booking_non_negative_amounts mismatch (contype=%, validated=%, def=%).',
        v_con.contype, v_con.convalidated, v_con.condef;
    END IF;
  ELSE
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_booking_non_negative_amounts
      CHECK (
        total_amount_original >= 0
        AND paid_amount_original >= 0
        AND balance_due_original >= 0
      );

    SELECT
      contype,
      convalidated,
      pg_get_constraintdef(oid) AS condef
    INTO v_con
    FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass
      AND conname = 'chk_booking_non_negative_amounts';

    IF NOT FOUND
       OR v_con.contype <> 'c'
       OR v_con.convalidated IS DISTINCT FROM TRUE
       OR regexp_replace(btrim(v_con.condef), '\s+', ' ', 'g') <> v_expected_condef THEN
      RAISE EXCEPTION 'Migration 003 aborted: Post-create constraint verification failed (contype=%, validated=%, def=%).',
        v_con.contype, v_con.convalidated, v_con.condef;
    END IF;
  END IF;
END $$;

COMMIT;
