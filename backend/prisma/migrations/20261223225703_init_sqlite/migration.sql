-- CreateTable
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DatabaseBatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "totalRecords" INTEGER NOT NULL DEFAULT 0,
    "createdById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DatabaseBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Affiliate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "batchId" INTEGER NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "nss" TEXT NOT NULL,
    "curp" TEXT,
    "apellidoPaterno" TEXT,
    "apellidoMaterno" TEXT,
    "nombre" TEXT,
    "sexo" TEXT,
    "delegacion" TEXT,
    "subdelegacion" TEXT,
    "umfControl" TEXT,
    "direccion" TEXT,
    "colonia" TEXT,
    "cp" TEXT,
    "municipio" TEXT,
    "entidad" TEXT,
    "correo" TEXT,
    "telefono" TEXT,
    "phoneStatus" TEXT NOT NULL DEFAULT 'SIN_TELEFONO_NI_URL',
    "tipoPension" TEXT,
    "solicitudCount" INTEGER NOT NULL DEFAULT 0,
    "firstIdSolicitud" TEXT,
    "latestIdPago" TEXT,
    "latestIdPeriodo" TEXT,
    "latestIdGrupoFamiliar" TEXT,
    "liquidezEfectiva" DECIMAL,
    "percepcionesActuales" DECIMAL,
    "capacidadActualPct" DECIMAL,
    "rawDatosAfiliado" TEXT,
    "rawDatosAfiliadoHash" TEXT,
    "rawDatosSolicitante" TEXT,
    "rawDatosSolicitanteHash" TEXT,
    "rawDetalleConcepto" TEXT,
    "rawDetalleConceptoHash" TEXT,
    "afiliadoStatus" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "solicitanteStatus" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "conceptoStatus" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Affiliate_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DatabaseBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Loan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "affiliateId" INTEGER NOT NULL,
    "financiera" TEXT NOT NULL,
    "contrato" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "fechaAlta" DATETIME NOT NULL,
    "importePrestamo" DECIMAL NOT NULL,
    "descuentoMensual" DECIMAL NOT NULL,
    "saldoPendiente" DECIMAL NOT NULL,
    CONSTRAINT "Loan_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "DatabaseBatch_createdById_idx" ON "DatabaseBatch"("createdById");

-- CreateIndex
CREATE INDEX "DatabaseBatch_createdAt_idx" ON "DatabaseBatch"("createdAt");

-- CreateIndex
CREATE INDEX "Affiliate_batchId_idx" ON "Affiliate"("batchId");

-- CreateIndex
CREATE INDEX "Affiliate_nss_idx" ON "Affiliate"("nss");

-- CreateIndex
CREATE INDEX "Affiliate_phoneStatus_idx" ON "Affiliate"("phoneStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliate_batchId_nss_key" ON "Affiliate"("batchId", "nss");

-- CreateIndex
CREATE UNIQUE INDEX "Affiliate_batchId_rowNumber_key" ON "Affiliate"("batchId", "rowNumber");

-- CreateIndex
CREATE INDEX "Loan_affiliateId_idx" ON "Loan"("affiliateId");
