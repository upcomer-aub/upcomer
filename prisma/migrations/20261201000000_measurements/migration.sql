-- CreateTable
CREATE TABLE "MetricMinute" (
    "minute" TIMESTAMP(3) NOT NULL,
    "route" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "errors" INTEGER NOT NULL,
    "p50" DOUBLE PRECISION NOT NULL,
    "p95" DOUBLE PRECISION NOT NULL,
    "p99" DOUBLE PRECISION NOT NULL,
    "max" DOUBLE PRECISION NOT NULL,
    "buckets" INTEGER[],

    CONSTRAINT "MetricMinute_pkey" PRIMARY KEY ("minute","route","instanceId")
);

-- CreateTable
CREATE TABLE "HealthCheck" (
    "minute" TIMESTAMP(3) NOT NULL,
    "instanceId" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "failed" TEXT,
    "databaseMs" INTEGER,

    CONSTRAINT "HealthCheck_pkey" PRIMARY KEY ("minute","instanceId")
);

-- CreateTable
CREATE TABLE "UserActivity" (
    "userId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserActivity_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "SlowQueryMinute" (
    "minute" TIMESTAMP(3) NOT NULL,
    "operation" TEXT NOT NULL,
    "table" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "totalMs" DOUBLE PRECISION NOT NULL,
    "maxMs" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "SlowQueryMinute_pkey" PRIMARY KEY ("minute","operation","table","instanceId")
);

-- CreateTable
CREATE TABLE "WebVital" (
    "id" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebVital_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserActivity_lastSeenAt_idx" ON "UserActivity"("lastSeenAt");

-- CreateIndex
CREATE INDEX "WebVital_createdAt_idx" ON "WebVital"("createdAt");
