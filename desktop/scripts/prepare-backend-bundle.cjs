const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const monorepoRoot = path.resolve(__dirname, '../..');
const backendDir = path.join(monorepoRoot, 'backend');
const frontendBrowserDir = path.join(monorepoRoot, 'frontend', 'dist', 'frontend', 'browser');
const stageBackendDir = path.resolve(__dirname, '../stage/backend');

function ensureExists(targetPath, description) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Falta ${description}: ${targetPath}`);
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

ensureExists(path.join(backendDir, 'dist', 'server.js'), 'backend compilado (dist/server.js)');
ensureExists(path.join(backendDir, 'prisma', 'migrations'), 'migraciones de Prisma');
ensureExists(path.join(backendDir, 'package.json'), 'backend/package.json');
ensureExists(path.join(backendDir, 'package-lock.json'), 'backend/package-lock.json');
ensureExists(path.join(frontendBrowserDir, 'index.html'), 'build de Angular (index.html)');

const sourcePrismaClient = path.join(backendDir, 'node_modules', '.prisma', 'client');
ensureExists(
  path.join(sourcePrismaClient, 'query_engine-windows.dll.node'),
  'query_engine-windows.dll.node de Prisma'
);

console.log('Limpiando stage de backend...');
fs.rmSync(stageBackendDir, { recursive: true, force: true });
fs.mkdirSync(stageBackendDir, { recursive: true });

console.log('Copiando backend/dist, prisma/migrations, package.json y package-lock.json...');
copyDir(path.join(backendDir, 'dist'), path.join(stageBackendDir, 'dist'));
copyDir(path.join(backendDir, 'prisma', 'migrations'), path.join(stageBackendDir, 'prisma', 'migrations'));
fs.copyFileSync(path.join(backendDir, 'package.json'), path.join(stageBackendDir, 'package.json'));
fs.copyFileSync(path.join(backendDir, 'package-lock.json'), path.join(stageBackendDir, 'package-lock.json'));

console.log('Instalando dependencias de producción (--omit=dev --ignore-scripts)...');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(npmCmd, ['ci', '--omit=dev', '--ignore-scripts'], {
  cwd: stageBackendDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

console.log('Copiando .prisma/client generado (incluye query_engine-windows.dll.node)...');
const targetPrismaClient = path.join(stageBackendDir, 'node_modules', '.prisma', 'client');
copyDir(sourcePrismaClient, targetPrismaClient);

const stagedEngine = path.join(targetPrismaClient, 'query_engine-windows.dll.node');
ensureExists(stagedEngine, 'query_engine-windows.dll.node en stage');

// Eliminar package-lock.json del stage para no empaquetar ruido innecesario
fs.rmSync(path.join(stageBackendDir, 'package-lock.json'), { force: true });

console.log('Bundle de backend listo en:', stageBackendDir);
