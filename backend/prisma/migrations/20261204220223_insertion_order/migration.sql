-- AlterTable
ALTER TABLE "audit_events" ADD COLUMN     "seq" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "content_progress" ADD COLUMN     "seq" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "login_events" ADD COLUMN     "seq" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "mastery_scores" ADD COLUMN     "seq" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "seq" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "recommendations" ADD COLUMN     "seq" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_seq_key" ON "audit_events"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "content_progress_seq_key" ON "content_progress"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "login_events_seq_key" ON "login_events"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "mastery_scores_seq_key" ON "mastery_scores"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_seq_key" ON "notifications"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "recommendations_seq_key" ON "recommendations"("seq");

