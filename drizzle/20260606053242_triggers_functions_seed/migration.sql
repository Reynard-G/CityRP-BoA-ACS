-- Triggers, functions, and seed data that Drizzle's table schema cannot model.
-- Written idempotently (CREATE OR REPLACE / DROP IF EXISTS / ON CONFLICT DO NOTHING) so it
-- is safe whether run against a fresh database or the existing prod DB that already has them.

-- Seed default debt tier thresholds
INSERT INTO debt_tier_thresholds (tier_name, min_bal, max_bal) VALUES
  ('MICRO',    1,     5000),
  ('STANDARD', 5001,  24999),
  ('MAJOR',    25000, NULL)
ON CONFLICT (tier_name) DO NOTHING;
--> statement-breakpoint
-- Notify bot on new pending_notifications rows (LISTEN/NOTIFY)
CREATE OR REPLACE FUNCTION notify_pending_notification() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('pending_notifications', NEW.id::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_pending_notification ON pending_notifications;
--> statement-breakpoint
CREATE TRIGGER trg_pending_notification
AFTER INSERT ON pending_notifications
FOR EACH ROW EXECUTE FUNCTION notify_pending_notification();
--> statement-breakpoint
-- Enforce append-only on score_events
CREATE OR REPLACE FUNCTION score_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'score_events is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_score_events_no_delete ON score_events;
--> statement-breakpoint
CREATE TRIGGER trg_score_events_no_delete
BEFORE DELETE ON score_events
FOR EACH ROW EXECUTE FUNCTION score_events_immutable();
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_score_events_no_update ON score_events;
--> statement-breakpoint
CREATE TRIGGER trg_score_events_no_update
BEFORE UPDATE ON score_events
FOR EACH ROW EXECUTE FUNCTION score_events_immutable();
--> statement-breakpoint
-- Maintain citizens.current_score as a projection of the score_events ledger
CREATE OR REPLACE FUNCTION apply_score_event() RETURNS trigger AS $$
BEGIN
  UPDATE citizens SET current_score = current_score + NEW.effective_delta WHERE id = NEW.citizen_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_score_events_apply ON score_events;
--> statement-breakpoint
CREATE TRIGGER trg_score_events_apply
AFTER INSERT ON score_events
FOR EACH ROW EXECUTE FUNCTION apply_score_event();
