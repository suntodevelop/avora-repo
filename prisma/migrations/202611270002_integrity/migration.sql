ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("role" IN ('admin', 'user'));
ALTER TABLE "posts" ADD CONSTRAINT "posts_nonnegative_metrics" CHECK ("likes" >= 0 AND "comments" >= 0 AND "shares" >= 0);
ALTER TABLE "post_metric_snapshots" ADD CONSTRAINT "snapshots_nonnegative_metrics" CHECK (("likes" IS NULL OR "likes" >= 0) AND ("comments" IS NULL OR "comments" >= 0) AND ("shares" IS NULL OR "shares" >= 0));
CREATE UNIQUE INDEX "one_active_check_run" ON "check_runs" ((1)) WHERE "status" IN ('queued', 'running', 'waiting_login');
