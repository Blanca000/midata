-- 1. Add column as nullable first so existing rows can be backfilled
ALTER TABLE "Affiliate" ADD COLUMN "rowNumber" INTEGER;

-- 2. Backfill progressive 1..N numbering per batch ordered by id ASC
WITH numbered AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "batchId" ORDER BY id ASC) AS rn
  FROM "Affiliate"
)
UPDATE "Affiliate" AS a
SET "rowNumber" = numbered.rn
FROM numbered
WHERE a.id = numbered.id;

-- 3. Enforce NOT NULL constraint
ALTER TABLE "Affiliate" ALTER COLUMN "rowNumber" SET NOT NULL;

-- 4. Create unique composite index on (batchId, rowNumber)
CREATE UNIQUE INDEX "Affiliate_batchId_rowNumber_key" ON "Affiliate"("batchId", "rowNumber");
