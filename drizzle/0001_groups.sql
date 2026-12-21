ALTER TABLE users ADD COLUMN group_hash TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX groups_by_hash ON users(group_hash);
