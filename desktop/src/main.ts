import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';

interface StartedServer {
  port: number;
  shutdown: () => Promise<void>;
}

interface BackendServerModule {
  startServer: (options: {
    port?: number;
    dataDir?: string;
    staticDir?: string;
    migrationsDir?: string;
    autoBackup?: boolean;
  }) => Promise<StartedServer>;
}

interface BackendBackupsServiceModule {
  createBackup: (targetPath: string) => Promise<{
    filePath: string;
    fileName: string;
    sizeBytes: number;
    createdAt: string;
  }>;
  validateSqliteBackup: (filePath: string) => Promise<{
    valid: boolean;
    fileName?: string;
    sizeBytes?: number;
    integrityCheck?: 'ok';
    batchesCount?: number;
    affiliatesCount?: number;
    loansCount?: number;
    usersCount?: number;
    reason?: string;
    missingTables?: string[];
  }>;
}

interface BackendConfigStoreModule {
  resolveBackupSettings: (dataDirOverride?: string) => {
    backupDir: string;
    retentionDays: number;
    isDefaultDir: boolean;
  };
}

let mainWindow: BrowserWindow | null = null;
let serverShutdown: (() => Promise<void>) | null = null;
let appOrigin: string | null = null;
let isShuttingDown = false;
let isRelaunching = false;

let backupsService: BackendBackupsServiceModule | null = null;
let configStore: BackendConfigStoreModule | null = null;

function normalizePathForCompare(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function formatLocalDate(date: Date = new Date()): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatLocalDateTimeCompact(date: Date = new Date()): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}-${hh}${mm}${ss}`;
}

function resolveRuntimePaths(): {
  dataDir: string;
  dbPath: string;
  backendDistDir: string;
  staticDir: string;
  migrationsDir: string;
  iconPath: string;
} {
  const dataDir = app.getPath('userData');
  const dbPath = path.join(dataDir, 'midata.db');
  const iconPath = path.resolve(__dirname, '../assets/icon.ico');

  if (app.isPackaged) {
    const resourcesDir = process.resourcesPath;
    return {
      dataDir,
      dbPath,
      backendDistDir: path.join(resourcesDir, 'backend', 'dist'),
      staticDir: path.join(resourcesDir, 'frontend'),
      migrationsDir: path.join(resourcesDir, 'backend', 'prisma', 'migrations'),
      iconPath,
    };
  }

  const monorepoRoot = path.resolve(__dirname, '../..');
  return {
    dataDir,
    dbPath,
    backendDistDir: path.join(monorepoRoot, 'backend', 'dist'),
    staticDir: path.join(monorepoRoot, 'frontend', 'dist', 'frontend', 'browser'),
    migrationsDir: path.join(monorepoRoot, 'backend', 'prisma', 'migrations'),
    iconPath,
  };
}

function unlinkIfExists(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignorar si ya fue eliminado o no existe
  }
}

async function runShutdownOnce(): Promise<void> {
  if (!serverShutdown) {
    return;
  }
  const fn = serverShutdown;
  serverShutdown = null;
  await fn();
}

function registerIpcHandlers(dataDir: string, dbPath: string): void {
  ipcMain.handle('backups:export', async () => {
    try {
      if (!backupsService) {
        return { canceled: false, error: 'Servicio de respaldos no disponible.' };
      }

      const defaultFileName = `midata-backup-${formatLocalDate()}.db`;
      const result = await dialog.showSaveDialog(mainWindow ?? undefined!, {
        title: 'Exportar respaldo de MiData',
        defaultPath: defaultFileName,
        filters: [
          { name: 'Base de datos SQLite (*.db)', extensions: ['db'] },
          { name: 'Respaldo MiData (*.midata)', extensions: ['midata'] },
        ],
      });

      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }

      const created = await backupsService.createBackup(result.filePath);
      return {
        canceled: false,
        filePath: created.filePath,
        fileName: created.fileName,
        sizeBytes: created.sizeBytes,
      };
    } catch (error) {
      return {
        canceled: false,
        error:
          error instanceof Error
            ? error.message
            : 'No se pudo exportar el respaldo.',
      };
    }
  });

  ipcMain.handle('backups:selectFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Seleccionar carpeta de respaldos',
      properties: ['openDirectory', 'createDirectory'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  });

  ipcMain.handle('backups:openFolder', async (_event, folderPath: unknown) => {
    if (typeof folderPath !== 'string' || !folderPath.trim()) {
      return { ok: false, error: 'Ruta de carpeta inválida.' };
    }

    const resolved = path.resolve(folderPath.trim());
    if (!fs.existsSync(resolved)) {
      return { ok: false, error: 'La carpeta no existe o no está accesible.' };
    }

    const errorMessage = await shell.openPath(resolved);
    if (errorMessage) {
      return { ok: false, error: errorMessage };
    }
    return { ok: true };
  });

  ipcMain.handle('backups:pickAndValidate', async () => {
    if (!backupsService) {
      return {
        canceled: false,
        filePath: null,
        validation: {
          valid: false,
          reason: 'Servicio de respaldos no disponible.',
        },
      };
    }

    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Seleccionar respaldo para restaurar',
      properties: ['openFile'],
      filters: [
        { name: 'Respaldos MiData (*.db, *.midata)', extensions: ['db', 'midata'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return {
        canceled: true,
        filePath: null,
        validation: null,
      };
    }

    const selectedPath = result.filePaths[0];
    const validation = await backupsService.validateSqliteBackup(selectedPath);
    return {
      canceled: false,
      filePath: selectedPath,
      validation,
    };
  });

  ipcMain.handle('backups:confirmRestore', async (_event, rawFilePath: unknown) => {
    if (!backupsService || !configStore) {
      return { ok: false, error: 'Servicio de respaldos no disponible.' };
    }

    if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) {
      return { ok: false, error: 'Ruta de respaldo inválida.' };
    }

    const sourcePath = path.resolve(rawFilePath.trim());

    // Protección preventiva: rechazar restauración si coincide con el midata.db activo
    if (normalizePathForCompare(sourcePath) === normalizePathForCompare(dbPath)) {
      return {
        ok: false,
        error:
          'No puedes restaurar el mismo archivo midata.db que está activo actualmente.',
      };
    }

    // Re-validar integridad y esquema antes de tocar la base de datos activa
    const validation = await backupsService.validateSqliteBackup(sourcePath);
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.reason || 'El archivo de respaldo no es válido.',
      };
    }

    // Crear respaldo preventivo antes de restaurar (fallback a dataDir/backups si la carpeta personalizada falla)
    const preRestoreName = `pre-restore-${formatLocalDateTimeCompact()}.db`;
    const { backupDir } = configStore.resolveBackupSettings(dataDir);
    const defaultBackupDir = path.join(dataDir, 'backups');
    let preRestorePath = path.join(backupDir, preRestoreName);

    try {
      await backupsService.createBackup(preRestorePath);
    } catch {
      preRestorePath = path.join(defaultBackupDir, preRestoreName);
      try {
        await backupsService.createBackup(preRestorePath);
      } catch (fallbackErr) {
        return {
          ok: false,
          error:
            fallbackErr instanceof Error
              ? `No se pudo crear el respaldo preventivo antes de restaurar: ${fallbackErr.message}`
              : 'No se pudo crear el respaldo preventivo antes de restaurar.',
        };
      }
    }

    // Cerrar servidor Express y desconectar Prisma antes de reemplazar el archivo
    try {
      isRelaunching = true;
      await runShutdownOnce();

      unlinkIfExists(`${dbPath}-wal`);
      unlinkIfExists(`${dbPath}-shm`);
      fs.copyFileSync(sourcePath, dbPath);

      app.releaseSingleInstanceLock();
      app.relaunch();
      app.exit(0);
      return { ok: true, preRestorePath };
    } catch (error) {
      isRelaunching = false;
      return {
        ok: false,
        error:
          error instanceof Error
            ? `Error al restaurar la base de datos: ${error.message}`
            : 'Error al restaurar la base de datos.',
      };
    }
  });
}

function createMainWindow(url: string, iconPath: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'MiData',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: app.isPackaged,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
  }

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    const isSameOrigin = appOrigin ? targetUrl.startsWith(appOrigin) : false;
    if (!isSameOrigin && /^https?:\/\//i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  void win.loadURL(url);
  return win;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.on('before-quit', (event) => {
    if (isRelaunching || !serverShutdown || isShuttingDown) {
      return;
    }

    event.preventDefault();
    isShuttingDown = true;

    void runShutdownOnce()
      .catch((error) => {
        console.error('Error al cerrar el backend embebido:', error);
      })
      .finally(() => {
        app.quit();
      });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app
    .whenReady()
    .then(async () => {
      const paths = resolveRuntimePaths();
      fs.mkdirSync(paths.dataDir, { recursive: true });

      // Definir DATA_DIR y DATABASE_URL antes de cargar dinámicamente el backend
      process.env.DATA_DIR = paths.dataDir;
      process.env.DATABASE_URL = `file:${paths.dbPath.replace(/\\/g, '/')}`;

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const serverModule = require(
        path.join(paths.backendDistDir, 'server.js')
      ) as BackendServerModule;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      backupsService = require(
        path.join(paths.backendDistDir, 'modules', 'backups', 'backups.service.js')
      ) as BackendBackupsServiceModule;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      configStore = require(
        path.join(paths.backendDistDir, 'config', 'config-store.js')
      ) as BackendConfigStoreModule;

      const started = await serverModule.startServer({
        port: 0,
        dataDir: paths.dataDir,
        staticDir: paths.staticDir,
        migrationsDir: paths.migrationsDir,
        autoBackup: true,
      });

      serverShutdown = started.shutdown;
      appOrigin = `http://127.0.0.1:${started.port}`;

      registerIpcHandlers(paths.dataDir, paths.dbPath);
      mainWindow = createMainWindow(appOrigin, paths.iconPath);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0 && appOrigin) {
          mainWindow = createMainWindow(appOrigin, paths.iconPath);
        }
      });
    })
    .catch((error) => {
      console.error('Error fatal al iniciar MiData Desktop:', error);
      dialog.showErrorBox(
        'Error al iniciar MiData',
        error instanceof Error
          ? error.message
          : 'No se pudo iniciar el servidor local de la aplicación.'
      );
      app.quit();
    });
}
