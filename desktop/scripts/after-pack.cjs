const fs = require('fs');
const path = require('path');

module.exports = async function afterPack(context) {
  const stageNodeModules = path.resolve(__dirname, '../stage/backend/node_modules');
  const resourcesBackendDir = path.join(context.appOutDir, 'resources', 'backend');
  const targetNodeModules = path.join(resourcesBackendDir, 'node_modules');

  if (!fs.existsSync(stageNodeModules)) {
    throw new Error(`No se encontró stage/backend/node_modules en: ${stageNodeModules}`);
  }

  console.log(`Copiando node_modules de producción a ${targetNodeModules}...`);
  fs.rmSync(targetNodeModules, { recursive: true, force: true });
  fs.mkdirSync(resourcesBackendDir, { recursive: true });
  fs.cpSync(stageNodeModules, targetNodeModules, {
    recursive: true,
    force: true,
    dereference: true,
  });

  const enginePath = path.join(
    targetNodeModules,
    '.prisma',
    'client',
    'query_engine-windows.dll.node'
  );
  if (!fs.existsSync(enginePath)) {
    throw new Error(
      `Verificación fallida: falta query_engine-windows.dll.node en ${enginePath}`
    );
  }

  console.log('afterPack completado: node_modules de producción y motor Prisma verificados.');
};
