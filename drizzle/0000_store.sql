CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password TEXT,
  profile TEXT NOT NULL,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  last_write TEXT,
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_by_user ON sessions(user_id);
--> statement-breakpoint
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receipt TEXT NOT NULL,
  placed INTEGER NOT NULL,
  cancelled INTEGER
);
--> statement-breakpoint
CREATE INDEX user_orders ON orders(user_id, placed DESC);
--> statement-breakpoint
CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
