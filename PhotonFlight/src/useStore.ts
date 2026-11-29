import { create } from 'zustand';
import * as THREE from 'three';
import type { Annotation__Output as Annotation } from './grpc/generated/photonflight/application/v1/Annotation';
import type { CoreState } from './grpc/generated/photonflight/application/v1/CoreState';
import type { Dataset__Output as Dataset } from './grpc/generated/photonflight/application/v1/Dataset';
import type { Operation__Output as Operation } from './grpc/generated/photonflight/application/v1/Operation';
import type { Plugin__Output as Plugin } from './grpc/generated/photonflight/application/v1/Plugin';
import type { Processor__Output as Processor } from './grpc/generated/photonflight/application/v1/Processor';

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
  pinpoints: Array<number> | null; // pins of a file Core doesn't hold, in viewer coordinates
  user: string | null;
  username: string | null;
  id: string | null;
  min: [number, number, number] | null;
  max: [number, number, number] | null;
  bounds: THREE.Box3 | null;
  // What the viewer subtracted to center the cloud: streamed position = viewer position + viewCenter
  viewCenter: [number, number, number] | null;
  activeNavItem: ActiveNavItem;
  controlMode: ControlMode;
  // Mirrors of Core's state, kept current by corePlugins.js
  coreState: CoreState | null; // null while Core is not connected
  coreConnection: { state: 'disconnected' | 'connecting' | 'ready' | 'failed'; error: string | null }; // see coreConnection.js
  plugins: Plugin[];
  processors: Processor[];
  operations: Record<string, Operation>;
  // The last run started from this window: processor ID -> operation ID
  processorRuns: Record<string, string>;
  // Inputs the user changed from their defaults: processor ID -> parameter key -> value
  processorParameters: Record<string, Record<string, string>>;
  processorsUnfolded: Record<string, boolean>; // whose inputs are shown, among several processors of a plugin
  // A plugin JAR was added since Core started, so it isn't loaded yet
  pluginsImported: boolean;
  coreDataset: Dataset | null;
  corePoints: CorePoints | null;
  annotations: Annotation[]; // Core's annotations of coreDataset, kept current by coreAnnotations.js
  pinError: string | null; // why the last pin edit was rejected
  coreStream: { state: 'idle' | 'streaming' | 'error'; error: string | null };
  pointCloudError: string | null; // why the viewer has nothing to show


  setPositions: (positions: Float32Array) => void
  setActiveNavItem: (item: ActiveNavItem) => void;
  setControlMode: (mode: ControlMode) => void;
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
  viewCenter: null,
  activeNavItem: null,
  controlMode: 'position',
  coreState: null,
  coreConnection: { state: 'disconnected', error: null },
  plugins: [],
  processors: [],
  operations: {},
  processorRuns: {},
  processorParameters: {},
  processorsUnfolded: {},
  pluginsImported: false,
  coreDataset: null,
  corePoints: null,
  annotations: [],
  pinError: null,
  coreStream: { state: 'idle', error: null },
  pointCloudError: null,

  

  setActiveNavItem: (activeNavItem) => set({ activeNavItem }),
  setControlMode: (controlMode) => set({ controlMode }),

  setPositions: (positions) => {
    let newPositions = get().positions;
    newPositions = positions;
    set((state) => ({ positions: newPositions }))
  }
}))

export default useStore;
