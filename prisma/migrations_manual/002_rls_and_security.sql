-- =============================================================================
-- VIETNAM HOLIDAY TMS — DATABASE-LEVEL SECURITY & IMMUTABILITY CONSTRAINTS
-- Enforces tamper-proof Audit Logs, Status History, and Paid Booking Protection
-- =============================================================================

-- 1. Make audit_logs strictly append-only (block UPDATE and DELETE at DB level)
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Security Violation: Table % is immutable and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

-- 2. Make booking_status_history strictly append-only
DROP TRIGGER IF EXISTS trg_booking_status_history_immutable ON booking_status_history;
CREATE TRIGGER trg_booking_status_history_immutable
  BEFORE UPDATE OR DELETE ON booking_status_history
  FOR EACH ROW
  EXECUTE FUNCTION prevent_immutable_mutation();

-- 3. Prevent hard DELETE of paid bookings even via direct SQL (Rule #12)
CREATE OR REPLACE FUNCTION prevent_paid_booking_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.paid_amount_original > 0 THEN
    RAISE EXCEPTION 'Business Rule #12 Violation: Cannot delete paid booking % (paid: %).', OLD.code, OLD.paid_amount_original;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_paid_booking_delete ON bookings;
CREATE TRIGGER trg_prevent_paid_booking_delete
  BEFORE DELETE ON bookings
  FOR EACH ROW
  EXECUTE FUNCTION prevent_paid_booking_delete();

-- 4. Prevent modifying/inserting expenses on a locked/settled departure at DB level
CREATE OR REPLACE FUNCTION prevent_locked_departure_expense()
RETURNS TRIGGER AS $$
DECLARE
  v_locked BOOLEAN;
BEGIN
  SELECT is_locked INTO v_locked FROM departures WHERE id = NEW.departure_id;
  IF v_locked = TRUE THEN
    RAISE EXCEPTION 'Financial Lock Violation: Departure % is settled and locked.', NEW.departure_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_locked_departure_expense ON expenses;
CREATE TRIGGER trg_prevent_locked_departure_expense
  BEFORE INSERT OR UPDATE ON expenses
  FOR EACH ROW
  EXECUTE FUNCTION prevent_locked_departure_expense();
