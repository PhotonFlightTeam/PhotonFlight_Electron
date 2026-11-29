import { BrowserWindow, dialog, ipcMain } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';

// Plugin JARs live under PHOTON_CORE_STATE_DIR, or ~/.photonflight/core by default —
// matching exactly where the JVM's PluginLoader looks.
function pluginsDir() {
    const directory = process.env.PHOTON_CORE_STATE_DIR;
    const stateDir = !directory || !directory.trim()
        ? path.join(os.homedir(), '.photonflight', 'core')
        : directory;
    return path.join(stateDir, 'plugins');
}

// Opens a file picker for .jar files and copies them into the plugins directory.
// Core scans that directory at startup, so new plugins load on its next restart.
// Returns the copied filename(s), or null if the user canceled.
export async function importPlugin(browserWindow) {
    const { canceled, filePaths } = await dialog.showOpenDialog(browserWindow, {
        title: 'Select one or more core plugin JARs',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Plugin JARs', extensions: ['jar'] }],
    });
    if (canceled || filePaths.length === 0) return null;

    const dest = pluginsDir();
    await fs.mkdir(dest, { recursive: true });
    const names = [];
    for (const src of filePaths) {
        const name = path.basename(src);
        const target = path.join(dest, name);
        if (path.resolve(src) !== target) {
            await fs.copyFile(src, target);
        }
        names.push(name);
    }
    return names;
}

export function registerPluginHandlers() {
    ipcMain.handle('plugins:import-core', (event) => importPlugin(BrowserWindow.fromWebContents(event.sender)));
}
