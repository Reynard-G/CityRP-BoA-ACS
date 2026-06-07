CREATE TYPE "debt_tier" AS ENUM('MICRO', 'STANDARD', 'MAJOR');--> statement-breakpoint
CREATE TYPE "guild_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "payment_status" AS ENUM('ON_TIME', 'LATE', 'DEFAULT');--> statement-breakpoint
CREATE TYPE "score_event_type" AS ENUM('LOAN', 'ACTIVE_PARTICIPANT', 'MANUAL_ADJUST', 'INQUIRY', 'INQUIRY_RESTORE');--> statement-breakpoint
CREATE TABLE "citizens" (
	"id" text PRIMARY KEY,
	"username" text NOT NULL,
	"current_score" integer DEFAULT 600 NOT NULL,
	"notify_on_score_change" boolean DEFAULT false NOT NULL,
	"minecraft_uuid" text CONSTRAINT "citizens_minecraft_uuid_key" UNIQUE,
	"minecraft_ign" text,
	"ign_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "debt_tier_thresholds" (
	"id" serial PRIMARY KEY,
	"tier_name" "debt_tier" NOT NULL CONSTRAINT "debt_tier_thresholds_tier_name_key" UNIQUE,
	"min_bal" numeric(14,2) NOT NULL,
	"max_bal" numeric(14,2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guilds" (
	"id" text PRIMARY KEY,
	"bank_name" text NOT NULL,
	"staff_role_id" text NOT NULL,
	"status" "guild_status" DEFAULT 'PENDING'::"guild_status" NOT NULL,
	"actioned_by" text,
	"actioned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hard_inquiries" (
	"id" serial PRIMARY KEY,
	"citizen_id" text NOT NULL,
	"guild_id" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone DEFAULT (now() + '90 days'::interval) NOT NULL,
	"restored" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monthly_reports" (
	"id" serial PRIMARY KEY,
	"guild_id" text NOT NULL,
	"month" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monthly_reports_guild_id_month_key" UNIQUE("guild_id","month")
);
--> statement-breakpoint
CREATE TABLE "pending_notifications" (
	"id" serial PRIMARY KEY,
	"citizen_id" text NOT NULL,
	"delta" integer NOT NULL,
	"new_score" integer NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_line_items" (
	"id" serial PRIMARY KEY,
	"report_id" integer NOT NULL,
	"payment_status" "payment_status" NOT NULL,
	"outstanding_bal" numeric(14,2) NOT NULL,
	"qualifies_for_sbb" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tradeline_id" integer NOT NULL,
	"submitted_by" text NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "score_events" (
	"id" serial PRIMARY KEY,
	"citizen_id" text NOT NULL,
	"effective_delta" integer NOT NULL,
	"reason" text NOT NULL,
	"report_id" integer,
	"adjusted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nominal_delta" integer NOT NULL,
	"event_type" "score_event_type" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tradelines" (
	"id" serial PRIMARY KEY,
	"guild_id" text NOT NULL,
	"citizen_id" text NOT NULL,
	"original_bal" numeric(14,2) NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_by" text NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text
);
--> statement-breakpoint
CREATE INDEX "idx_hard_inquiries_expiry" ON "hard_inquiries" ("expires_at") WHERE (restored = false);--> statement-breakpoint
CREATE INDEX "idx_pending_notifications" ON "pending_notifications" ("citizen_id");--> statement-breakpoint
CREATE INDEX "idx_line_items_report" ON "report_line_items" ("report_id");--> statement-breakpoint
CREATE INDEX "idx_line_items_unprocessed" ON "report_line_items" ("id") WHERE (processed_at IS NULL);--> statement-breakpoint
CREATE INDEX "idx_score_events_citizen" ON "score_events" ("citizen_id");--> statement-breakpoint
CREATE INDEX "idx_score_events_report" ON "score_events" ("report_id");--> statement-breakpoint
CREATE INDEX "idx_tradelines_citizen" ON "tradelines" ("citizen_id");--> statement-breakpoint
CREATE INDEX "idx_tradelines_guild" ON "tradelines" ("guild_id") WHERE (closed_at IS NULL);--> statement-breakpoint
ALTER TABLE "hard_inquiries" ADD CONSTRAINT "hard_inquiries_citizen_id_citizens_id_fkey" FOREIGN KEY ("citizen_id") REFERENCES "citizens"("id");--> statement-breakpoint
ALTER TABLE "hard_inquiries" ADD CONSTRAINT "hard_inquiries_guild_id_guilds_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id");--> statement-breakpoint
ALTER TABLE "monthly_reports" ADD CONSTRAINT "monthly_reports_guild_id_guilds_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id");--> statement-breakpoint
ALTER TABLE "pending_notifications" ADD CONSTRAINT "pending_notifications_citizen_id_citizens_id_fkey" FOREIGN KEY ("citizen_id") REFERENCES "citizens"("id");--> statement-breakpoint
ALTER TABLE "report_line_items" ADD CONSTRAINT "report_line_items_report_id_monthly_reports_id_fkey" FOREIGN KEY ("report_id") REFERENCES "monthly_reports"("id");--> statement-breakpoint
ALTER TABLE "report_line_items" ADD CONSTRAINT "report_line_items_tradeline_id_tradelines_id_fkey" FOREIGN KEY ("tradeline_id") REFERENCES "tradelines"("id");--> statement-breakpoint
ALTER TABLE "score_events" ADD CONSTRAINT "score_events_citizen_id_citizens_id_fkey" FOREIGN KEY ("citizen_id") REFERENCES "citizens"("id");--> statement-breakpoint
ALTER TABLE "tradelines" ADD CONSTRAINT "tradelines_guild_id_guilds_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id");--> statement-breakpoint
ALTER TABLE "tradelines" ADD CONSTRAINT "tradelines_citizen_id_citizens_id_fkey" FOREIGN KEY ("citizen_id") REFERENCES "citizens"("id");