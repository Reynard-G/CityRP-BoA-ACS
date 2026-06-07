ALTER TABLE "score_events" RENAME COLUMN "report_id" TO "batch_id";--> statement-breakpoint
ALTER TABLE "tradeline_updates" RENAME COLUMN "report_id" TO "batch_id";--> statement-breakpoint
ALTER TABLE "report_batches" DROP CONSTRAINT "monthly_reports_guild_id_month_key";--> statement-breakpoint
DROP INDEX "idx_score_events_report";--> statement-breakpoint
DROP INDEX "idx_line_items_report";--> statement-breakpoint
DROP INDEX "idx_line_items_unprocessed";--> statement-breakpoint
ALTER TABLE "report_batches" ADD CONSTRAINT "report_batches_guild_id_month_key" UNIQUE("guild_id","month");--> statement-breakpoint
CREATE INDEX "idx_score_events_batch" ON "score_events" ("batch_id");--> statement-breakpoint
CREATE INDEX "idx_tradeline_updates_batch" ON "tradeline_updates" ("batch_id");--> statement-breakpoint
CREATE INDEX "idx_tradeline_updates_unprocessed" ON "tradeline_updates" ("id") WHERE (processed_at IS NULL);