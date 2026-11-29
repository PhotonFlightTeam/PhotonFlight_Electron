import { useEffect, useState } from 'react';
import useStore from './useStore';
import { isCoreSource } from './coreDataset';

/** Keeps the store's coreConnection equal to the main process's connection to Core. Returns a disposer. */
export function installCoreConnection(core, store = useStore) {
  let live = true;
  let changed = false;
  const show = ({ state, error }) => store.setState({ coreConnection: { state, error } });

  const off = core.onConnectionChanged((status) => {
    changed = true;
    show(status);
  });
  core.getConnection().then((status) => {
    if (live && !changed) show(status); // a change that arrived meanwhile is newer
  }).catch(() => {});

  return () => {
    live = false;
    off();
  };
}

/** Mount once near the app root. No-op outside Electron. */
export function useCoreConnection() {
  useEffect(() => {
    const core = window.electronAPI?.core;
    if (!core?.onConnectionChanged) return undefined;
    return installCoreConnection(core);
  }, []);
}

const exactBuffer = ({ buffer, byteOffset, byteLength }) => buffer.slice(byteOffset, byteOffset + byteLength);

/**
 * What the viewer should show for a file. Normally that's the file itself, loaded by Core. While Core
 * has failed, it's the file's bytes, which the viewer, pins, and export handle without Core. Once
 * Core is being started again, the file goes back to Core.
 */
export function useViewerSource(fileSource) {
  const failed = useStore((state) => state.coreConnection.state === 'failed');
  const withoutCore = failed && isCoreSource(fileSource);
  const [local, setLocal] = useState(null);

  useEffect(() => {
    if (!withoutCore) return undefined;
    let cancelled = false;
    window.electronAPI.readFile(fileSource.filePath).then((bytes) => {
      if (cancelled) return;
      setLocal({ fileSource, ...(bytes ? { bytes: exactBuffer(bytes) } : { error: 'The file could not be read.' }) });
    }).catch((error) => {
      if (!cancelled) setLocal({ fileSource, error: error.message });
    });
    return () => {
      cancelled = true;
      setLocal(null);
    };
  }, [withoutCore, fileSource]);

  if (!withoutCore) return { source: fileSource, error: null };
  const current = local?.fileSource === fileSource ? local : null;
  return { source: current?.bytes ?? null, error: current?.error ?? null };
}
