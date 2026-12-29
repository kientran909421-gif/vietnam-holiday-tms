-- =============================================================================
-- VIETNAM HOLIDAY TMS — MIGRATION 007 (GROUP DOSSIER)
-- Additive only and safe to run twice. Run BEFORE deploying the code that uses it.
--   service_orders    : payer (company / guide), meal, nights, service name, menu
--   expenses, tour_advances : what the guide paid and collected for the company
--   departures        : partner share of the profit
--   booking_passengers, flight_details, guides : rooming, arrival time, contract data
--   group_incomes, supplier_invoices, company_profile : new tables
-- =============================================================================
BEGIN;

DO $$ BEGIN
  CREATE TYPE "ServicePayer" AS ENUM ('COMPANY', 'GUIDE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "GroupIncomeType" AS ENUM ('TIP', 'HEAD_FEE', 'VISA', 'OPTIONAL_TOUR', 'SHOPPING', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TYPE "PassengerType" ADD VALUE IF NOT EXISTS 'TOUR_LEADER';
ALTER TYPE "InboundMarket" ADD VALUE IF NOT EXISTS 'TAIWAN';

ALTER TABLE public.departures ADD COLUMN IF NOT EXISTS partner_share_percent DECIMAL(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.booking_passengers ADD COLUMN IF NOT EXISTS room_label TEXT;
ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS service_name TEXT,
  ADD COLUMN IF NOT EXISTS meal_type "MealType",
  ADD COLUMN IF NOT EXISTS payer "ServicePayer" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN IF NOT EXISTS nights INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS menu TEXT;
ALTER TABLE public.flight_details
  ADD COLUMN IF NOT EXISTS arrival_airport TEXT,
  ADD COLUMN IF NOT EXISTS arrival_time TEXT;
ALTER TABLE public.guides
  ADD COLUMN IF NOT EXISTS foreign_name TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS id_card_number TEXT;
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS paid_by_guide BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS planned_expense_id UUID;
DO $$ BEGIN
  ALTER TABLE public.expenses ADD CONSTRAINT expenses_planned_expense_id_fkey
    FOREIGN KEY (planned_expense_id) REFERENCES public.expenses(id) ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE public.tour_advances ADD COLUMN IF NOT EXISTS collected_amount_vnd DECIMAL(18, 2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.group_incomes (
  id UUID NOT NULL PRIMARY KEY,
  departure_id UUID NOT NULL,
  income_type "GroupIncomeType" NOT NULL,
  description TEXT,
  quantity DECIMAL(10, 2) NOT NULL DEFAULT 1,
  unit_amount DECIMAL(18, 2) NOT NULL,
  currency_code VARCHAR(3) NOT NULL DEFAULT 'VND',
  exchange_rate DECIMAL(18, 6) NOT NULL DEFAULT 1,
  vnd_amount DECIMAL(18, 2) NOT NULL,
  collected_by_guide BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT group_incomes_departure_id_fkey FOREIGN KEY (departure_id)
    REFERENCES public.departures(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS group_incomes_departure_id_idx ON public.group_incomes (departure_id);

CREATE TABLE IF NOT EXISTS public.supplier_invoices (
  id UUID NOT NULL PRIMARY KEY,
  departure_id UUID NOT NULL,
  category "ExpenseCategory" NOT NULL,
  description TEXT NOT NULL,
  seller_name TEXT NOT NULL,
  seller_tax_code TEXT,
  invoice_no TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  net_amount_vnd DECIMAL(18, 2) NOT NULL,
  vat_amount_vnd DECIMAL(18, 2) NOT NULL DEFAULT 0,
  total_vnd DECIMAL(18, 2) NOT NULL,
  service_order_id UUID,
  notes TEXT,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT supplier_invoices_departure_id_fkey FOREIGN KEY (departure_id)
    REFERENCES public.departures(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT supplier_invoices_service_order_id_fkey FOREIGN KEY (service_order_id)
    REFERENCES public.service_orders(id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS supplier_invoices_departure_id_idx ON public.supplier_invoices (departure_id);

CREATE TABLE IF NOT EXISTS public.company_profile (
  id INTEGER NOT NULL DEFAULT 1 PRIMARY KEY,
  legal_name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  license_no TEXT NOT NULL DEFAULT '',
  representative TEXT NOT NULL DEFAULT '',
  representative_title TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  agent_contact TEXT NOT NULL DEFAULT '',
  guide_notes TEXT NOT NULL DEFAULT '',
  agent_terms TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMP(3) NOT NULL
);

ALTER TABLE public.group_incomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_profile ENABLE ROW LEVEL SECURITY;

INSERT INTO public.currencies (code, name, symbol, decimal_places, is_active)
VALUES ('TWD', 'Đài tệ (Tân Đài tệ)', 'NT$', 0, TRUE)
ON CONFLICT (code) DO NOTHING;

-- Machine-made note, which would now be printed for the guide in place of the company's own text.
UPDATE public.operation_sheets SET general_notes = NULL
WHERE general_notes LIKE 'Khởi tạo tự động từ Báo giá %';

COMMIT;
