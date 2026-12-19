-- CreateEnum
CREATE TYPE "PhoneStatus" AS ENUM ('CON_TELEFONO', 'PENDIENTE_CON_URL', 'SIN_TELEFONO_NI_URL');

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('PENDIENTE', 'PROCESADO', 'SIN_DATOS');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatabaseBatch" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "totalRecords" INTEGER NOT NULL DEFAULT 0,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatabaseBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Affiliate" (
    "id" SERIAL NOT NULL,
    "batchId" INTEGER NOT NULL,
    "nss" CHAR(11) NOT NULL,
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
    "phoneStatus" "PhoneStatus" NOT NULL DEFAULT 'SIN_TELEFONO_NI_URL',
    "tipoPension" TEXT,
    "solicitudCount" INTEGER NOT NULL DEFAULT 0,
    "firstIdSolicitud" TEXT,
    "latestIdPago" TEXT,
    "latestIdPeriodo" TEXT,
    "latestIdGrupoFamiliar" TEXT,
    "liquidezEfectiva" DECIMAL(14,2),
    "percepcionesActuales" DECIMAL(14,2),
    "capacidadActualPct" DECIMAL(6,2),
    "rawDatosAfiliado" TEXT,
    "rawDatosAfiliadoHash" TEXT,
    "rawDatosSolicitante" TEXT,
    "rawDatosSolicitanteHash" TEXT,
    "rawDetalleConcepto" TEXT,
    "rawDetalleConceptoHash" TEXT,
    "afiliadoStatus" "RecordStatus" NOT NULL DEFAULT 'PENDIENTE',
    "solicitanteStatus" "RecordStatus" NOT NULL DEFAULT 'PENDIENTE',
    "conceptoStatus" "RecordStatus" NOT NULL DEFAULT 'PENDIENTE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Affiliate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Loan" (
    "id" SERIAL NOT NULL,
    "affiliateId" INTEGER NOT NULL,
    "financiera" TEXT NOT NULL,
    "contrato" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "fechaAlta" TIMESTAMP(3) NOT NULL,
    "importePrestamo" DECIMAL(14,2) NOT NULL,
    "descuentoMensual" DECIMAL(14,2) NOT NULL,
    "saldoPendiente" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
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
CREATE INDEX "Loan_affiliateId_idx" ON "Loan"("affiliateId");

-- AddForeignKey
ALTER TABLE "DatabaseBatch" ADD CONSTRAINT "DatabaseBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affiliate" ADD CONSTRAINT "Affiliate_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DatabaseBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "Affiliate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
