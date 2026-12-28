-- AlterTable
ALTER TABLE "Affiliate" ADD COLUMN "totalConceptoGlobal" DECIMAL;

-- CreateTable
CREATE TABLE "ConceptDetail" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "affiliateId" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "grupoFamiliar" TEXT NOT NULL,
    "concepto" TEXT NOT NULL,
    "componente" TEXT NOT NULL,
    "fechaInicial" TEXT NOT NULL,
    "fechaFinal" TEXT NOT NULL,
    "porcentaje" DECIMAL NOT NULL,
    "dias" DECIMAL NOT NULL,
    "importe" DECIMAL NOT NULL,
    CONSTRAINT "ConceptDetail_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ConceptDetail_affiliateId_idx" ON "ConceptDetail"("affiliateId");
