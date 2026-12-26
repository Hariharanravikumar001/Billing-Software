import type { ParsedBarcode, ReceiptPayload } from './posHardware';

interface ElectronPreloadRuntime {
  contextBridge: {
    exposeInMainWorld: (apiKey: string, api: unknown) => void;
  };
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  };
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { contextBridge, ipcRenderer } = require('electron') as ElectronPreloadRuntime;

export interface RetailDesktopBridge {
  getAppInfo: () => Promise<{ name: string; version: string; platform: string; arch: string; cloudUrl: string }>;
  parseBarcode: (raw: string) => Promise<ParsedBarcode>;
  formatReceipt: (payload: ReceiptPayload) => Promise<string>;
  printReceipt: (options?: { silent?: boolean }) => Promise<{ success: boolean; reason: string | null }>;
  openExternal: (url: string) => Promise<{ opened: boolean }>;
}

const bridge: RetailDesktopBridge = {
  getAppInfo: () => ipcRenderer.invoke('pos:get-app-info') as ReturnType<RetailDesktopBridge['getAppInfo']>,
  parseBarcode: (raw) => ipcRenderer.invoke('pos:parse-barcode', raw) as ReturnType<RetailDesktopBridge['parseBarcode']>,
  formatReceipt: (payload) => ipcRenderer.invoke('pos:format-receipt', payload) as ReturnType<RetailDesktopBridge['formatReceipt']>,
  printReceipt: (options) => ipcRenderer.invoke('pos:print-receipt', options) as ReturnType<RetailDesktopBridge['printReceipt']>,
  openExternal: (url) => ipcRenderer.invoke('pos:open-external', url) as ReturnType<RetailDesktopBridge['openExternal']>,
};

contextBridge.exposeInMainWorld('retailDesktop', bridge);
