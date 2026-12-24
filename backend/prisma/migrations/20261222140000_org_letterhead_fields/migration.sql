-- Letterhead details printed on certificates (CoA). Additive, nullable.
ALTER TABLE "Organization" ADD COLUMN     "email" TEXT,
ADD COLUMN     "licenceNo" TEXT,
ADD COLUMN     "phone" TEXT;
