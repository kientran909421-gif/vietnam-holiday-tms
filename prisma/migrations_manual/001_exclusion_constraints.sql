-- =============================================================================
-- VIETNAM HOLIDAY TMS — POSTGRESQL HARD BUSINESS CONSTRAINTS
-- Run after initial Prisma migration to enforce zero double-booking at DB level
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Prevent overlapping Guide assignments (Rule #7)
ALTER TABLE guide_assignments
  DROP CONSTRAINT IF EXISTS no_overlapping_guide_assignments;

ALTER TABLE guide_assignments
  ADD CONSTRAINT no_overlapping_guide_assignments
  EXCLUDE USING gist (
    guide_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  )
  WHERE (status NOT IN ('CANCELLED', 'REPLACED'));

-- 2. Prevent overlapping Vehicle assignments (Rule #8)
ALTER TABLE vehicle_assignments
  DROP CONSTRAINT IF EXISTS no_overlapping_vehicle_assignments;

ALTER TABLE vehicle_assignments
  ADD CONSTRAINT no_overlapping_vehicle_assignments
  EXCLUDE USING gist (
    vehicle_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  )
  WHERE (status NOT IN ('CANCELLED', 'REPLACED'));

-- 3. Enforce Departure capacity and valid date ranges
ALTER TABLE departures
  DROP CONSTRAINT IF EXISTS chk_departure_dates;

ALTER TABLE departures
  ADD CONSTRAINT chk_departure_dates
  CHECK (return_date >= departure_date);

ALTER TABLE departures
  DROP CONSTRAINT IF EXISTS chk_departure_capacity;

ALTER TABLE departures
  ADD CONSTRAINT chk_departure_capacity
  CHECK (booked_pax >= 0 AND held_pax >= 0 AND (booked_pax + held_pax) <= max_capacity);
