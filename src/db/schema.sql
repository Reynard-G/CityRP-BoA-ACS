-- Enums
CREATE TYPE debt_tier AS ENUM ('MICRO', 'STANDARD', 'MAJOR');
CREATE TYPE payment_status AS ENUM ('ON_TIME', 'LATE', 'DEFAULT');
CREATE TYPE guild_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE score_event_type AS ENUM ('LOAN', 'ACTIVE_PARTICIPANT', 'MANUAL_ADJUST', 'INQUIRY', 'INQUIRY_RESTORE');

-- Registered bank guilds
CREATE TABLE guilds (
  id             TEXT PRIMARY KEY,        -- Discord guild snowflake
  bank_name      TEXT NOT NULL,
  staff_role_id  TEXT NOT NULL,           -- Role ID granting Bank Staff perms in this guild
  status         guild_status NOT NULL DEFAULT 'PENDING',
  actioned_by    TEXT,                    -- Governor Discord user ID (last approve/reject)
  actioned_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Citizens (borrowers)
CREATE TABLE citizens (
  id                      TEXT PRIMARY KEY,   -- Discord user snowflake
  username                TEXT NOT NULL,      -- cached Discord display name; treat as stale
  current_score           INT NOT NULL DEFAULT 600,
  notify_on_score_change  BOOLEAN NOT NULL DEFAULT FALSE,
  minecraft_uuid          TEXT UNIQUE,        -- Mojang UUID; permanent; never changes on rename
  minecraft_ign           TEXT,               -- cached IGN; goes stale on Minecraft rename
  ign_updated_at          TIMESTAMPTZ,        -- when minecraft_ign was last refreshed
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Persistent loan relationships between a bank and a citizen
CREATE TABLE tradelines (
  id           SERIAL PRIMARY KEY,
  guild_id     TEXT NOT NULL REFERENCES guilds(id),
  citizen_id   TEXT NOT NULL REFERENCES citizens(id),
  original_bal NUMERIC(14,2) NOT NULL,
  opened_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_by    TEXT NOT NULL,           -- bank staff Discord ID
  closed_at    TIMESTAMPTZ,             -- NULL = still open
  closed_by    TEXT                     -- bank staff Discord ID
);

-- Immutable log of every point change
CREATE TABLE score_events (
  id           SERIAL PRIMARY KEY,
  citizen_id   TEXT NOT NULL REFERENCES citizens(id),
  nominal_delta    INT NOT NULL,  -- requested change before clamp to [SCORE_MIN, SCORE_MAX]
  effective_delta  INT NOT NULL,  -- actually applied; projection == STARTING_SCORE + SUM(effective_delta)
  event_type   score_event_type NOT NULL, -- machine discriminator; query ON THIS, not reason
  reason       TEXT NOT NULL,            -- free-text display copy (shown in score-history card)
  report_id    INT,                      -- FK to monthly_reports; NULL for manual adjustments
  adjusted_by  TEXT,                     -- Governor Discord ID; only set for manual adjustments
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Monthly reports submitted by bank staff
CREATE TABLE monthly_reports (
  id            SERIAL PRIMARY KEY,
  guild_id      TEXT NOT NULL REFERENCES guilds(id),
  month         TEXT NOT NULL,           -- 'YYYY-MM' format
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(guild_id, month)
);

-- Individual borrower line items within a report
CREATE TABLE report_line_items (
  id                SERIAL PRIMARY KEY,
  report_id         INT NOT NULL REFERENCES monthly_reports(id),
  tradeline_id      INT NOT NULL REFERENCES tradelines(id),
  submitted_by      TEXT NOT NULL,       -- bank staff Discord ID
  payment_status    payment_status NOT NULL,
  outstanding_bal   NUMERIC(14,2) NOT NULL,
  qualifies_for_sbb BOOLEAN NOT NULL,
  -- debt_tier is DERIVED at process time from outstanding_bal + thresholds table
  -- do NOT store it here -- avoids stale data if thresholds change before processing
  processed_at      TIMESTAMPTZ,         -- NULL until the nightly worker scores this item
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
  -- No UNIQUE(report_id, tradeline_id): a tradeline may be reported multiple times per
  -- month (e.g. weekly payments), each line item scored independently.
);

-- Hard credit inquiries
CREATE TABLE hard_inquiries (
  id           SERIAL PRIMARY KEY,
  citizen_id   TEXT NOT NULL REFERENCES citizens(id),
  guild_id     TEXT NOT NULL REFERENCES guilds(id),
  applied_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '90 days',
  restored     BOOLEAN NOT NULL DEFAULT FALSE
);

-- Configurable debt tier boundaries
CREATE TABLE debt_tier_thresholds (
  id         SERIAL PRIMARY KEY,
  tier_name  debt_tier NOT NULL UNIQUE,
  min_bal    NUMERIC(14,2) NOT NULL,
  max_bal    NUMERIC(14,2),              -- NULL = no upper bound (MAJOR tier)
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default thresholds
INSERT INTO debt_tier_thresholds (tier_name, min_bal, max_bal) VALUES
  ('MICRO',    1,     5000),
  ('STANDARD', 5001,  24999),
  ('MAJOR',    25000, NULL);

-- Pending DM notifications (written by Cloudflare Worker; polled + cleared by bot)
CREATE TABLE pending_notifications (
  id           SERIAL PRIMARY KEY,
  citizen_id   TEXT NOT NULL REFERENCES citizens(id),
  delta        INT NOT NULL,
  new_score    INT NOT NULL,
  reason       TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Notify bot on new pending_notifications rows
CREATE FUNCTION notify_pending_notification() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('pending_notifications', NEW.id::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pending_notification
AFTER INSERT ON pending_notifications
FOR EACH ROW EXECUTE FUNCTION notify_pending_notification();

-- Enforce append-only on score_events
CREATE FUNCTION score_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'score_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_score_events_no_delete
BEFORE DELETE ON score_events
FOR EACH ROW EXECUTE FUNCTION score_events_immutable();

CREATE TRIGGER trg_score_events_no_update
BEFORE UPDATE ON score_events
FOR EACH ROW EXECUTE FUNCTION score_events_immutable();

-- Maintain citizens.current_score as a projection of the score_events ledger.
-- effective_delta is the post-clamp applied change, so this keeps the invariant
-- current_score == 600 (default seed) + SUM(effective_delta) true by construction.
-- nominal_delta is recorded for audit only and never touches current_score.
-- No application code may write current_score directly; all changes flow through here.
-- To rebuild the projection from the ledger (recovery / drift check):
--   UPDATE citizens c SET current_score = 600 + COALESCE(
--     (SELECT SUM(effective_delta) FROM score_events WHERE citizen_id = c.id), 0);
CREATE FUNCTION apply_score_event() RETURNS trigger AS $$
BEGIN
  UPDATE citizens SET current_score = current_score + NEW.effective_delta WHERE id = NEW.citizen_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_score_events_apply
AFTER INSERT ON score_events
FOR EACH ROW EXECUTE FUNCTION apply_score_event();

-- Indexes
CREATE INDEX idx_score_events_citizen    ON score_events(citizen_id);
CREATE INDEX idx_score_events_report     ON score_events(report_id);
CREATE INDEX idx_line_items_report       ON report_line_items(report_id);
CREATE INDEX idx_line_items_unprocessed  ON report_line_items(id) WHERE processed_at IS NULL;
CREATE INDEX idx_tradelines_guild        ON tradelines(guild_id) WHERE closed_at IS NULL;
CREATE INDEX idx_tradelines_citizen      ON tradelines(citizen_id);
CREATE INDEX idx_hard_inquiries_expiry   ON hard_inquiries(expires_at) WHERE restored = FALSE;
CREATE INDEX idx_pending_notifications   ON pending_notifications(citizen_id);
