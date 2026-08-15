CREATE TYPE "audit_event_type" AS ENUM('CITIZEN_REGISTERED', 'CITIZEN_IGN_UPDATED', 'CITIZEN_UNLINKED', 'BANK_REGISTRATION_SUBMITTED', 'BANK_APPROVED', 'BANK_REJECTED', 'TRADELINE_OPENED', 'TRADELINE_CLOSED', 'TRADELINE_UPDATE_SUBMITTED', 'SCORE_ADJUSTED', 'HARD_INQUIRY_APPLIED', 'WORKER_RUN_SUCCEEDED', 'WORKER_RUN_FAILED');--> statement-breakpoint
CREATE TYPE "audit_severity" AS ENUM('INFO', 'NOTICE', 'ALERT');--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" serial PRIMARY KEY,
	"event_type" "audit_event_type" NOT NULL,
	"severity" "audit_severity" NOT NULL,
	"actor_id" text,
	"guild_id" text,
	"subject_id" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_audit_events_undelivered" ON "audit_events" ("id") WHERE (delivered_at IS NULL);--> statement-breakpoint
CREATE INDEX "idx_audit_events_subject" ON "audit_events" ("subject_id");
--> statement-breakpoint
-- Notify the bot on new audit_events rows (LISTEN/NOTIFY)
CREATE OR REPLACE FUNCTION notify_audit_event() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('audit_events', NEW.id::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_event ON audit_events;
--> statement-breakpoint
CREATE TRIGGER trg_audit_event
AFTER INSERT ON audit_events
FOR EACH ROW EXECUTE FUNCTION notify_audit_event();
--> statement-breakpoint
-- audit_events is append-only: no deletes, and only delivery bookkeeping may be updated
CREATE OR REPLACE FUNCTION audit_events_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_events_no_delete ON audit_events;
--> statement-breakpoint
CREATE TRIGGER trg_audit_events_no_delete
BEFORE DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION audit_events_no_delete();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_events_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.severity IS DISTINCT FROM OLD.severity
     OR NEW.actor_id IS DISTINCT FROM OLD.actor_id
     OR NEW.guild_id IS DISTINCT FROM OLD.guild_id
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'audit_events rows are immutable except delivered_at and attempts';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
--> statement-breakpoint
CREATE TRIGGER trg_audit_events_immutable
BEFORE UPDATE ON audit_events
FOR EACH ROW EXECUTE FUNCTION audit_events_immutable();