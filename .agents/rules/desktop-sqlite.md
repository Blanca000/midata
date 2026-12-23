---
trigger: always_on
---

# Reglas de arquitectura local — midata (Electron + SQLite)

- Motor de BD: SQLite con Prisma 6 (`binaryTargets = ["native", "windows"]`). NO usar Docker ni PostgreSQL.
- No usar `enum` de Prisma (incompatible con SQLite en Prisma 6); guardar como `String` y validar estrictamente con Zod.
- No usar módulos nativos C++ adicionales (`bcrypt`, `better-sqlite3`). Usar `bcryptjs` (JS puro) y queries raw de Prisma para operaciones SQLite (`PRAGMA`, `VACUUM INTO`).
- Escritura de datos: nunca escribir BD, respaldos o configuración dentro de la carpeta de instalación; usar `DATA_DIR` (en producción `app.getPath('userData')`).
- Compatibilidad dual: el frontend debe funcionar tanto dentro de Electron (`window.midataDesktop`) como en navegador estándar (fallback vía descarga/subida HTTP) para permitir pruebas en navegador.
