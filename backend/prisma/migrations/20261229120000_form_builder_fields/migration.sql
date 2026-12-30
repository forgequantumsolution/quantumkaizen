-- Form builder redesign, phase 0. Additive only: seven nullable columns.

-- AlterTable
ALTER TABLE "Form" ADD COLUMN     "changeReason" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "publishedById" TEXT;

-- AlterTable
ALTER TABLE "FormSection" ADD COLUMN     "description" TEXT;

-- AlterTable
ALTER TABLE "FormField" ADD COLUMN     "helpText" TEXT,
ADD COLUMN     "placeholder" TEXT,
ADD COLUMN     "settings" JSONB;
