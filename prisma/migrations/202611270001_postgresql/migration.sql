-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "avatarUrl" TEXT NOT NULL DEFAULT '',
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'user',
    "facebookUserId" TEXT,
    "facebookName" TEXT NOT NULL DEFAULT '',
    "facebookUrl" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fanpages" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pageId" TEXT,
    "url" TEXT NOT NULL,
    "tokenEncrypted" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'mock',
    "lastSync" TEXT,
    "syncedDates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fullSync" BOOLEAN NOT NULL DEFAULT false,
    "managerFacebookName" TEXT NOT NULL DEFAULT '',
    "managerFacebookUrl" TEXT NOT NULL DEFAULT '',
    "trackingStatus" TEXT NOT NULL DEFAULT '',
    "topic" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "fanpages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_fanpages" (
    "userId" TEXT NOT NULL,
    "fanpageId" TEXT NOT NULL,

    CONSTRAINT "employee_fanpages_pkey" PRIMARY KEY ("userId","fanpageId")
);

-- CreateTable
CREATE TABLE "posts" (
    "id" TEXT NOT NULL,
    "fanpageId" TEXT NOT NULL,
    "employeeId" TEXT,
    "message" TEXT NOT NULL,
    "createdTime" TIMESTAMP(3) NOT NULL,
    "postDate" TEXT NOT NULL,
    "postHour" INTEGER NOT NULL,
    "permalinkUrl" TEXT NOT NULL,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "likesAvailable" BOOLEAN NOT NULL DEFAULT true,
    "commentsAvailable" BOOLEAN NOT NULL DEFAULT true,
    "comments" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "sharesAvailable" BOOLEAN NOT NULL DEFAULT true,
    "attribution" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT NOT NULL DEFAULT '',
    "lastCheckedAt" TEXT,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_runs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "workerPid" INTEGER,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "finishRequested" BOOLEAN NOT NULL DEFAULT false,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "post_metric_snapshots" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "capturedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "post_metric_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "companyWide" BOOLEAN NOT NULL DEFAULT false,
    "cronEnabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_checks" (
    "id" TEXT NOT NULL,
    "fanpageId" TEXT NOT NULL,
    "employeeId" TEXT,
    "date" TEXT NOT NULL,
    "postCount" INTEGER,
    "commentCount" INTEGER,
    "postCountRaw" TEXT NOT NULL DEFAULT '',
    "commentCountRaw" TEXT NOT NULL DEFAULT '',
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "sourceFile" TEXT NOT NULL,
    "sourceSheet" TEXT NOT NULL,
    "sourceRow" INTEGER NOT NULL,

    CONSTRAINT "manual_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_facebookUserId_key" ON "users"("facebookUserId");

-- CreateIndex
CREATE UNIQUE INDEX "fanpages_pageId_key" ON "fanpages"("pageId");

-- CreateIndex
CREATE INDEX "posts_fanpageId_postDate_idx" ON "posts"("fanpageId", "postDate");

-- CreateIndex
CREATE INDEX "posts_employeeId_postDate_idx" ON "posts"("employeeId", "postDate");

-- CreateIndex
CREATE INDEX "check_runs_actorId_createdAt_idx" ON "check_runs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "check_runs_date_status_idx" ON "check_runs"("date", "status");

-- CreateIndex
CREATE INDEX "post_metric_snapshots_postId_capturedAt_idx" ON "post_metric_snapshots"("postId", "capturedAt");

-- CreateIndex
CREATE UNIQUE INDEX "post_metric_snapshots_runId_postId_key" ON "post_metric_snapshots"("runId", "postId");

-- CreateIndex
CREATE INDEX "manual_checks_fanpageId_date_idx" ON "manual_checks"("fanpageId", "date");

-- CreateIndex
CREATE INDEX "manual_checks_employeeId_date_idx" ON "manual_checks"("employeeId", "date");

-- AddForeignKey
ALTER TABLE "employee_fanpages" ADD CONSTRAINT "employee_fanpages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_fanpages" ADD CONSTRAINT "employee_fanpages_fanpageId_fkey" FOREIGN KEY ("fanpageId") REFERENCES "fanpages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_fanpageId_fkey" FOREIGN KEY ("fanpageId") REFERENCES "fanpages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_runs" ADD CONSTRAINT "check_runs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "post_metric_snapshots" ADD CONSTRAINT "post_metric_snapshots_postId_fkey" FOREIGN KEY ("postId") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_checks" ADD CONSTRAINT "manual_checks_fanpageId_fkey" FOREIGN KEY ("fanpageId") REFERENCES "fanpages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_checks" ADD CONSTRAINT "manual_checks_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
