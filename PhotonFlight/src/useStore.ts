import { create } from 'zustand';
import * as THREE from 'three';
import type  { Plugin } from "./grpc/generated/photonflight/application/v1/Plugin"
import type { Dataset__Output as Dataset } from './grpc/generated/photonflight/application/v1/Dataset';

// The last fully streamed revision of the Core dataset (see coreDataset.js).
export interface CorePoints {
  datasetId: string;
  revision: string;
  positions: Float32Array; // xyz offsets from Dataset.origin; the viewer then centers them in place
  colors: Uint8Array | null; // 8-bit RGB per point
  intensities: Uint16Array | null;
  classifications: Uint8Array | null; // LAS classification codes
}


type ActiveNavItem = 'plugins' | 'navigation' | null;
type ControlMode = 'flight' | 'position';

interface State {
  positions: Float32Array | null;
  measures: Array<number> | null;
  pinpoints: Array<number> | null;
  user: string | null;
  username: string | null;
  id: string | null;
  min: [number, number, number] | null;
  max: [number, number, number] | null;
  bounds: THREE.Box3 | null;
  activeNavItem: ActiveNavItem;
  controlMode: ControlMode;
  pluginList: Plugin[] | []
  coreDataset: Dataset | null;
  corePoints: CorePoints | null;
  coreStream: { state: 'idle' | 'streaming' | 'error'; error: string | null };


  setPositions: (postions: Float32Array) => void
  setActiveNavItem: (item: ActiveNavItem) => void;
  setControlMode: (mode: ControlMode) => void;
  getPluginList: () => Promise<void>;
  togglePlugin: (enabledPlugin: Plugin) => void 
  refreshPlugins: () => void;
}

// Point colors are not kept here: the dataset's RGB lives in PhotonCore (corePoints.colors is
// the last streamed copy), and the viewer derives its display colors from that.
const useStore = create<State>()((set, get) => ({
  username: null,
  id: null,
  positions: null,
  measures: null,
  pinpoints: null,
  user: null,
  min: [0, 1, 0],
  max: [1, 0, 0],
  bounds: null,
  activeNavItem: null,
  controlMode: 'position',
  pluginList: [],
  coreDataset: null,
  corePoints: null,
  coreStream: { state: 'idle', error: null },

  

  setActiveNavItem: (activeNavItem) => set({ activeNavItem }),
  setControlMode: (controlMode) => set({ controlMode }),

  // Scans the core's plugins dir (via main process) and appends plugins not already in the list
  // restart jvm? (prototype)
  // call shutdown -> 
  getPluginList: async () => {
    const found: Plugin[] = await (window as unknown as {
      electronAPI: { listCorePlugins: () => Promise<Plugin[]> };
    }).electronAPI.listCorePlugins();
    const known = new Set(get().pluginList.map((plugin) => plugin.id));
    const added = found.filter((plugin) => !known.has(plugin.id));
    if (added.length === 0) return;
    set((state) => ({ pluginList: [...state.pluginList, ...added] }));
  },

  // iterate and flip the plugins state in the list of plugins
  // finish this execute command!
togglePlugin: async (target: Plugin) => {
  await (window as unknown as {
    electronAPI: { core: { executeCommand: () => Promise<unknown> } };
  })//.electronAPI.core.executeCommand({} : PluginState)
  set((state) => ({
    pluginList: state.pluginList.map((plugin) =>
      plugin.id === target.id ? { ...plugin, enabled: !plugin.enabled } : plugin
    ),
  }));
},

refreshPlugins: () => {
  get().getPluginList()
},

  setPositions: (positions) => {
    let newPositions = get().positions;
    newPositions = positions;
    set((state) => ({ positions: newPositions }))
  }
}))

export default useStore;
