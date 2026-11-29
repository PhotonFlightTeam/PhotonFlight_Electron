import { useEffect } from 'react';
import useStore from './useStore';

const byId = (operations) => Object.fromEntries(operations.map((operation) => [operation.id, operation]));

/**
 * Keeps the store's plugins, processors, and operations equal to Core's, from the event stream
 * (window.electronAPI.core). Returns a disposer.
 */
export function installCorePlugins(core, store = useStore) {
  const offEvents = core.subscribeEvents((event) => {
    switch (event.payload) {
      case 'core_snapshot': {
        const { state, plugins, processors, operations } = event.core_snapshot;
        store.setState({
          coreState: state,
          plugins: plugins ?? [],
          processors: processors ?? [],
          operations: byId(operations ?? []),
        });
        break;
      }
      case 'core_state_changed':
        store.setState({ coreState: event.core_state_changed.state });
        break;
      case 'operation_progress': {
        const { operation } = event.operation_progress;
        store.setState(({ operations }) => ({ operations: { ...operations, [operation.id]: operation } }));
        break;
      }
      case 'plugin_state_changed': {
        const { plugin } = event.plugin_state_changed;
        store.setState(({ plugins }) => ({
          plugins: plugins.map((known) => (known.id === plugin.id ? plugin : known)),
        }));
        break;
      }
    }
  });

  const offStatus = core.onStatusChanged(({ state }) => {
    if (state === 'running') return;
    // Core is going down or starting over, so whatever it was running is gone. The plugin list
    // stays visible until the next session's snapshot replaces it.
    store.setState({ coreState: null, operations: {}, processorRuns: {}, processorParameters: {} });
    // Core scans the plugins folder at startup, so a new process picks up imported JARs.
    if (state === 'starting') store.setState({ pluginsImported: false });
  });

  return () => {
    offEvents();
    offStatus();
  };
}

/** Mount once near the app root. No-op outside Electron. */
export function useCorePlugins() {
  useEffect(() => {
    const core = window.electronAPI?.core;
    if (!core?.subscribeEvents) return undefined;
    return installCorePlugins(core);
  }, []);
}
