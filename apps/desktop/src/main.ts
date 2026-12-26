import * as path from 'path';
import * as fs from 'fs';
import { buildThermalReceiptText, parseRetailBarcode, type ReceiptPayload } from './posHardware';

const DEFAULT_APP_URL =
  process.env.RETAIL_APP_URL ||
  'https://billingsoftware-60091650180.development.catalystserverless.in/app/index.html';

interface ElectronApp {
  requestSingleInstanceLock: () => boolean;
  quit: () => void;
  whenReady: () => Promise<void>;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  getVersion: () => string;
  getName: () => string;
}

interface ElectronBrowserWindow {
  loadURL: (url: string) => Promise<void>;
  loadFile: (filePath: string) => Promise<void>;
  show: () => void;
  focus: () => void;
  isMinimized: () => boolean;
  restore: () => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  webContents: {
    print: (options?: Record<string, unknown>, callback?: (success: boolean, failureReason: string) => void) => void;
    reload: () => void;
    setWindowOpenHandler: (handler: (details: { url: string }) => { action: 'deny' | 'allow' }) => void;
  };
}

interface ElectronRuntime {
  app: ElectronApp;
  BrowserWindow: new (options: Record<string, unknown>) => ElectronBrowserWindow;
  ipcMain: {
    handle: (channel: string, listener: (_event: unknown, ...args: unknown[]) => unknown) => void;
  };
  Menu: {
    buildFromTemplate: (template: unknown[]) => unknown;
    setApplicationMenu: (menu: unknown) => void;
  };
  shell: {
    openExternal: (url: string) => Promise<void>;
  };
}

// Runtime require keeps TypeScript clean both with and without electron installed locally.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron') as ElectronRuntime;

let mainWindow: ElectronBrowserWindow | null = null;

function isAllowedExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getBundledRendererPath(): string | null {
  const candidate = path.join(__dirname, '..', 'renderer', 'index.html');
  return fs.existsSync(candidate) ? candidate : null;
}

function buildOfflineHtml(targetUrl: string): string {
  const safeUrl = targetUrl.replace(/[<>"']/g, '');
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Smart Retail OS — Offline</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a}
.card{max-width:440px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;text-align:center;box-shadow:0 4px 12px rgba(15,23,42,.06)}
button{background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:10px 20px;font-weight:600;cursor:pointer;margin-top:16px}</style></head>
<body><div class="card"><h2>Smart Retail OS</h2>
<p>Unable to reach cloud server right now. Check internet connectivity or retry.</p>
<p style="font-size:12px;color:#64748b;word-break:break-all">${safeUrl}</p>
<button onclick="location.href='${safeUrl}'">Retry Connection</button></div></body></html>`)}`;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Smart Retail OS — Desktop POS',
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const bundled = getBundledRendererPath();
  if (process.env.RETAIL_USE_BUNDLED === '1' && bundled) {
    void mainWindow.loadFile(bundled);
  } else {
    mainWindow.loadURL(DEFAULT_APP_URL).catch(() => {
      if (!mainWindow) return;
      if (bundled) {
        void mainWindow.loadFile(bundled);
      } else {
        void mainWindow.loadURL(buildOfflineHtml(DEFAULT_APP_URL));
      }
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const menu = Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        {
          label: 'Print Receipt / Page',
          accelerator: 'CmdOrCtrl+P',
          click: () => mainWindow?.webContents.print({ silent: false, printBackground: true }),
        },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        {
          label: 'Open Cloud Admin in Browser',
          click: () => {
            if (isAllowedExternalUrl(DEFAULT_APP_URL)) void shell.openExternal(DEFAULT_APP_URL);
          },
        },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

function registerIpc(): void {
  ipcMain.handle('pos:get-app-info', () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    cloudUrl: DEFAULT_APP_URL,
  }));

  ipcMain.handle('pos:parse-barcode', (_event, raw) => {
    return parseRetailBarcode(String(raw ?? ''));
  });

  ipcMain.handle('pos:format-receipt', (_event, payload) => {
    return buildThermalReceiptText(payload as ReceiptPayload);
  });

  ipcMain.handle('pos:print-receipt', (_event, options) => {
    return new Promise((resolve) => {
      if (!mainWindow) {
        resolve({ success: false, reason: 'no_window' });
        return;
      }
      const silent = Boolean((options as { silent?: boolean } | undefined)?.silent);
      mainWindow.webContents.print({ silent, printBackground: true }, (success, failureReason) => {
        resolve({ success, reason: failureReason || null });
      });
    });
  });

  ipcMain.handle('pos:open-external', async (_event, url) => {
    const raw = String(url ?? '');
    if (!isAllowedExternalUrl(raw)) return { opened: false };
    await shell.openExternal(raw);
    return { opened: true };
  });
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  void app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (!mainWindow) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
