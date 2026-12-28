-- RedefineTables
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Loan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "affiliateId" INTEGER NOT NULL,
    "financiera" TEXT NOT NULL,
    "contrato" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "fechaAlta" DATETIME NOT NULL,
    "importePrestamo" DECIMAL,
    "descuentoMensual" DECIMAL NOT NULL,
    "saldoPendiente" DECIMAL NOT NULL,
    CONSTRAINT "Loan_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Loan" ("id", "affiliateId", "financiera", "contrato", "estado", "fechaAlta", "importePrestamo", "descuentoMensual", "saldoPendiente") SELECT "id", "affiliateId", "financiera", "contrato", "estado", "fechaAlta", "importePrestamo", "descuentoMensual", "saldoPendiente" FROM "Loan";
DROP TABLE "Loan";
ALTER TABLE "new_Loan" RENAME TO "Loan";
CREATE INDEX "Loan_affiliateId_idx" ON "Loan"("affiliateId");
PRAGMA foreign_keys=ON;
