-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 006
-- Additive only. Run BEFORE deploying the code that uses these columns.
--   users.session_version        : revoke sessions on logout / password change
--   expenses.assignment_id       : link planned cost to its guide/vehicle assignment
--   expenses.budget_replaced_vnd : quotation budget to give back on cancellation
--   supplier_payments            : payment history for supplier payables
--   customer_receivables         : backfill for active bookings that have none
-- =============================================================================
BEGIN;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS assignment_id UUID;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS budget_replaced_vnd DECIMAL(18, 2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.supplier_payments (
  id UUID NOT NULL PRIMARY KEY,
  voucher_no TEXT NOT NULL,
  payable_id UUID NOT NULL,
  currency_code VARCHAR(3) NOT NULL DEFAULT 'VND',
  original_amount DECIMAL(18, 2) NOT NULL,
  exchange_rate DECIMAL(18, 6) NOT NULL DEFAULT 1,
  vnd_amount DECIMAL(18, 2) NOT NULL,
  payment_method "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  payment_date DATE NOT NULL,
  reference_no TEXT,
  idempotency_key VARCHAR(128),
  created_by_id UUID,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT supplier_payments_payable_id_fkey FOREIGN KEY (payable_id)
    REFERENCES public.supplier_payables(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_payments_voucher_no_key ON public.supplier_payments (voucher_no);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_payments_idempotency_key_key ON public.supplier_payments (idempotency_key);
CREATE INDEX IF NOT EXISTS supplier_payments_payable_id_payment_date_idx ON public.supplier_payments (payable_id, payment_date);
ALTER TABLE public.supplier_payments ENABLE ROW LEVEL SECURITY;

INSERT INTO public.customer_receivables
  (id, booking_id, customer_id, travel_agent_id, currency_code, total_due_original,
   paid_original, outstanding_original, outstanding_vnd, due_date, status, updated_at)
SELECT gen_random_uuid(), b.id, b.customer_id, b.travel_agent_id, b.currency_code,
       b.total_amount_original, b.paid_amount_original, b.balance_due_original,
       ROUND(b.balance_due_original * b.exchange_rate, 2), b.departure_date,
       (CASE WHEN b.balance_due_original <= 0.01 THEN 'PAID'
             WHEN b.paid_amount_original > 0 THEN 'PARTIAL' ELSE 'OPEN' END)::"ReceivableStatus",
       NOW()
FROM public.bookings b
WHERE b.deleted_at IS NULL
  AND b.status NOT IN ('CANCELLED', 'REFUNDED')
  AND NOT EXISTS (SELECT 1 FROM public.customer_receivables r WHERE r.booking_id = b.id);

COMMIT;
