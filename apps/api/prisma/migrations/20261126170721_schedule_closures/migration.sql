-- CreateEnum
CREATE TYPE "ScheduleExceptionType" AS ENUM ('WORKING_HOURS', 'CLOSED');

-- AlterTable
ALTER TABLE "schedule_exceptions" ADD COLUMN     "type" "ScheduleExceptionType" NOT NULL DEFAULT 'WORKING_HOURS';

-- Рядок без часу завжди означав вихідний: тепер це закриття всього дня.
UPDATE "schedule_exceptions" SET "type" = 'CLOSED' WHERE "start_minute" IS NULL;

-- Інші робочі години без часу не мають сенсу. Prisma schema цього обмеження не бачить.
ALTER TABLE "schedule_exceptions"
  ADD CONSTRAINT "schedule_exceptions_working_hours_have_time"
  CHECK ("type" = 'CLOSED' OR ("start_minute" IS NOT NULL AND "end_minute" IS NOT NULL));
