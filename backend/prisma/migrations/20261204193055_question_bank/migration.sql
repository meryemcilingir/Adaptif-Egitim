-- CreateTable
CREATE TABLE "questions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "stem" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "outcomeIds" TEXT[],
    "difficulty" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "estimatedSolveTimeSeconds" INTEGER NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "matchPairs" JSONB NOT NULL DEFAULT '[]',
    "sequenceItems" JSONB NOT NULL DEFAULT '[]',
    "expectedAnswer" TEXT,
    "numericTolerance" DOUBLE PRECISION,
    "explanation" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "tags" TEXT[],
    "state" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL DEFAULT 'NONE',
    "rubricId" TEXT,
    "versionNumber" INTEGER NOT NULL DEFAULT 1,
    "pendingChangeNote" TEXT,
    "publishedVersion" INTEGER,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "allowPartialCredit" BOOLEAN NOT NULL DEFAULT false,
    "favoritedBy" TEXT[],
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_versions" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changeNote" TEXT NOT NULL,
    "publishedBy" TEXT NOT NULL,
    "publishedByName" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "question_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_comments" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exams" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "blueprintId" TEXT,
    "cohortIds" TEXT[],
    "durationMinutes" INTEGER NOT NULL,
    "opensAt" TIMESTAMP(3) NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "rules" JSONB NOT NULL,
    "totalPoints" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,

    CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_analyses" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "questionCode" TEXT NOT NULL,
    "questionStem" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "outcomeCode" TEXT NOT NULL,
    "declaredDifficulty" TEXT NOT NULL,
    "sampleSize" INTEGER NOT NULL,
    "difficultyIndex" DOUBLE PRECISION NOT NULL,
    "discrimination" DOUBLE PRECISION NOT NULL,
    "averageTimeSeconds" DOUBLE PRECISION NOT NULL,
    "distractors" JSONB NOT NULL DEFAULT '[]',
    "flags" TEXT[],
    "calculatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "questions_code_idx" ON "questions"("code");

-- CreateIndex
CREATE INDEX "questions_courseId_idx" ON "questions"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "question_versions_questionId_versionNumber_key" ON "question_versions"("questionId", "versionNumber");

-- CreateIndex
CREATE INDEX "question_comments_questionId_createdAt_idx" ON "question_comments"("questionId", "createdAt");

-- CreateIndex
CREATE INDEX "exams_courseId_idx" ON "exams"("courseId");

-- CreateIndex
CREATE INDEX "item_analyses_questionId_idx" ON "item_analyses"("questionId");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_comments" ADD CONSTRAINT "question_comments_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
