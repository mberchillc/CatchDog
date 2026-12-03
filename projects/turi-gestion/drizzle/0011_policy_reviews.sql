CREATE TABLE IF NOT EXISTS work_policy_reviews (
 id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL,
 owner_id TEXT NOT NULL REFERENCES pilot_users(id),
 source_id TEXT NOT NULL,
 source_hash TEXT NOT NULL,
 object_key TEXT NOT NULL,
 payload TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(tenant_id,owner_id,source_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS work_policy_review_history (
 batch_id TEXT NOT NULL REFERENCES work_policy_reviews(id),
 version INTEGER NOT NULL,
 payload TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES pilot_users(id),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(batch_id,version)
);
