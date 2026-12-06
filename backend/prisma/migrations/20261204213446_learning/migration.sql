-- CreateTable
CREATE TABLE "content_progress" (
    "id" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "completionPercent" INTEGER NOT NULL,
    "spentMinutes" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastAccessedAt" TIMESTAMP(3),
    "scorePercent" INTEGER,

    CONSTRAINT "content_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mastery_scores" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "outcomeCode" TEXT NOT NULL,
    "outcomeTitle" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "band" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "inputs" JSONB NOT NULL,
    "trend" DOUBLE PRECISION NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mastery_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "content_progress_studentId_idx" ON "content_progress"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "content_progress_contentId_studentId_key" ON "content_progress"("contentId", "studentId");

-- CreateIndex
CREATE INDEX "mastery_scores_studentId_idx" ON "mastery_scores"("studentId");

-- CreateIndex
CREATE INDEX "mastery_scores_outcomeId_idx" ON "mastery_scores"("outcomeId");
