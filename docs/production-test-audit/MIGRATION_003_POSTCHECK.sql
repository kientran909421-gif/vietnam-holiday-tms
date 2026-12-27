-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 003 POST-EXECUTION VERIFICATION QUERIES
-- Strictly READ-ONLY SELECT queries to run in Supabase SQL Editor after COMMIT.
-- =============================================================================

-- 0. EXECUTIVE PASS/FAIL SUMMARY (PASS only when ALL 5 checks pass)
WITH
  payment_cols AS (
    SELECT
      COUNT(*) FILTER (
        WHERE column_name = 'bank_fee_vnd'
          AND data_type = 'numeric'
          AND numeric_precision = 18
          AND numeric_scale = 2
          AND is_nullable = 'NO'
          AND column_default IS NOT NULL
          AND btrim(
                regexp_replace(
                  regexp_replace(column_default, '::[a-zA-Z0-9_ (),]+$', ''),
                  '^\(+|\)+$', '', 'g'
                )
              ) ~ '^0(\.0+)?$'
      ) AS ok_bank_fee_vnd,
      COUNT(*) FILTER (
        WHERE column_name = 'idempotency_key'
          AND data_type = 'character varying'
          AND character_maximum_length = 128
          AND is_nullable = 'YES'
      ) AS ok_idempotency_key,
      COUNT(*) FILTER (
        WHERE column_name = 'payload_hash'
          AND data_type = 'character varying'
          AND character_maximum_length = 64
          AND is_nullable = 'YES'
      ) AS ok_payload_hash
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'payments'
      AND column_name IN ('bank_fee_vnd', 'idempotency_key', 'payload_hash')
  ),
  unique_idx AS (
    SELECT COUNT(*) AS ok_idx
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_index i ON i.indexrelid = c.oid
    JOIN pg_attribute a
      ON a.attrelid = i.indrelid
     AND a.attnum = i.indkey[0]
    JOIN pg_indexes pgi
      ON pgi.schemaname = n.nspname
     AND pgi.indexname = c.relname
    WHERE n.nspname = 'public'
      AND c.relname = 'payments_idempotency_key_key'
      AND c.relkind = 'i'
      AND i.indrelid = 'public.payments'::regclass
      AND i.indisunique = TRUE
      AND i.indisvalid = TRUE
      AND i.indisready = TRUE
      AND i.indnkeyatts = 1
      AND i.indnatts = 1
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
      AND a.attname = 'idempotency_key'
      AND pgi.indexdef = 'CREATE UNIQUE INDEX payments_idempotency_key_key ON public.payments USING btree (idempotency_key)'
  ),
  booking_chk AS (
    SELECT COUNT(*) AS ok_chk
    FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass
      AND conname = 'chk_booking_non_negative_amounts'
      AND contype = 'c'
      AND convalidated = TRUE
      AND regexp_replace(btrim(pg_get_constraintdef(oid)), '\s+', ' ', 'g') =
          'CHECK (((total_amount_original >= (0)::numeric) AND (paid_amount_original >= (0)::numeric) AND (balance_due_original >= (0)::numeric)))'
  ),
  backfill_chk AS (
    SELECT COUNT(*) AS bad_rows
    FROM public.payments
    WHERE
         (bank_fee_original IS NOT NULL AND bank_fee_original < 0)
      OR (exchange_rate IS NOT NULL AND exchange_rate <= 0)
      OR (bank_fee_original > 0 AND exchange_rate IS NULL)
      OR (
           (bank_fee_original IS NULL OR bank_fee_original = 0)
           AND bank_fee_vnd IS DISTINCT FROM 0::numeric(18, 2)
         )
      OR (
           bank_fee_original IS NOT NULL
           AND bank_fee_original > 0
           AND exchange_rate IS NOT NULL
           AND bank_fee_vnd IS DISTINCT FROM ROUND(bank_fee_original * exchange_rate, 2)
         )
  ),
  seq_chk AS (
    SELECT COUNT(*) AS orphan_seq_cnt
    FROM pg_sequences
    WHERE schemaname = 'public'
      AND sequencename = 'vh_doc_code_seq'
  ),
  statuses AS (
    SELECT
      CASE WHEN pc.ok_bank_fee_vnd = 1 AND pc.ok_idempotency_key = 1 AND pc.ok_payload_hash = 1 THEN 'PASS' ELSE 'FAIL' END AS payment_columns_status,
      CASE WHEN ui.ok_idx = 1 THEN 'PASS' ELSE 'FAIL' END AS unique_index_status,
      CASE WHEN bc.ok_chk = 1 THEN 'PASS' ELSE 'FAIL' END AS booking_constraint_status,
      CASE WHEN bf.bad_rows = 0 THEN 'PASS' ELSE 'FAIL' END AS backfill_status,
      CASE WHEN sc.orphan_seq_cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS sequence_status
    FROM payment_cols pc, unique_idx ui, booking_chk bc, backfill_chk bf, seq_chk sc
  )
SELECT
  CASE
    WHEN payment_columns_status = 'PASS'
     AND unique_index_status = 'PASS'
     AND booking_constraint_status = 'PASS'
     AND backfill_status = 'PASS'
     AND sequence_status = 'PASS'
    THEN 'PASS'
    ELSE 'FAIL'
  END AS overall_status,
  payment_columns_status,
  unique_index_status,
  booking_constraint_status,
  backfill_status,
  sequence_status
FROM statuses;

-- 1. Detailed: Verify all 3 Payment columns
SELECT
  column_name,
  data_type,
  numeric_precision,
  numeric_scale,
  character_maximum_length,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'payments'
  AND column_name IN ('bank_fee_vnd', 'idempotency_key', 'payload_hash')
ORDER BY column_name;

-- 2. Detailed: Verify pg_index catalog & indexdef for payments_idempotency_key_key
SELECT
  c.relname AS indexname,
  i.indrelid::regclass AS table_name,
  i.indisunique,
  i.indisvalid,
  i.indisready,
  i.indnkeyatts,
  i.indnatts,
  (i.indpred IS NOT NULL) AS has_predicate,
  (i.indexprs IS NOT NULL) AS has_expressions,
  a.attname AS key_column,
  pgi.indexdef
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

-- 3. Detailed: Verify CHECK constraint on bookings
SELECT
  conname,
  contype,
  convalidated,
  pg_get_constraintdef(oid) AS constraint_definition
FROM pg_constraint
WHERE conrelid = 'public.bookings'::regclass
  AND conname = 'chk_booking_non_negative_amounts';

-- 4. Detailed: Verify row counts of payments and bookings
SELECT
  (SELECT COUNT(*) FROM public.payments) AS payments_count,
  (SELECT COUNT(*) FROM public.bookings) AS bookings_count;

-- 5. Detailed: Verify bank_fee_vnd values per row
SELECT
  id,
  receipt_no,
  currency_code,
  original_amount,
  exchange_rate,
  bank_fee_original,
  bank_fee_vnd,
  CASE
    WHEN bank_fee_original IS NULL OR exchange_rate IS NULL THEN 0::numeric(18, 2)
    ELSE ROUND(bank_fee_original * exchange_rate, 2)
  END AS expected_bank_fee_vnd
FROM public.payments
ORDER BY created_at DESC;

-- 6. Detailed: Verify vh_doc_code_seq does NOT exist (expected: 0 rows)
SELECT
  sequencename,
  start_value,
  last_value
FROM pg_sequences
WHERE schemaname = 'public'
  AND sequencename = 'vh_doc_code_seq';
