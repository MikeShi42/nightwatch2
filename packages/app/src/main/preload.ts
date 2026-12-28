import type { ApiMethod, DaemonEvent } from '@nightwatch/shared';
import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  call: (method: ApiMethod, input?: unknown) =>
    ipcRenderer.invoke('call', method, input) as Promise<{
      result?: unknown;
      error?: string;
    }>,
  onEvent(listener: (event: DaemonEvent) => void) {
    ipcRenderer.on('event', (_event, event: DaemonEvent) => {
      listener(event);
    });
  },
  onLost(listener: () => void) {
    ipcRenderer.on('lost', listener);
  },
};
export type Bridge = typeof bridge;

contextBridge.exposeInMainWorld('nightwatch', bridge);
