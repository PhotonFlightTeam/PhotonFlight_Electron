import { useEffect } from 'react';
import useStore from './useStore';

/** Whether a viewer source is a file that PhotonCore loads, rather than one parsed in the renderer. */
export const isCoreSource = (source) => Boolean(source) && typeof source === 'object'
  && !(source instanceof ArrayBuffer) && source.type === 'grpc';

const bytesOf = (value) => (value instanceof Uint8Array ? value : new Uint8Array(value));

/** Collects one point stream into pre-allocated arrays. */
export class PointAssembler {
  constructor(dataset) {
    this.dataset = dataset;
    this.count = Number(dataset.point_count);
    this.positions = new Float32Array(this.count * 3);
    this.colors = null;
    this.intensities = null;
    this.classifications = null;
    this.received = 0;
  }

  add({ pointOffset, pointCount, positions, colors, intensities, classifications }) {
    if (pointOffset < 0 || pointOffset + pointCount > this.count) {
      throw new Error(`Point batch ${pointOffset}+${pointCount} is outside the dataset (${this.count} points)`);
    }
    new Uint8Array(this.positions.buffer).set(bytesOf(positions), pointOffset * 12);
    if (colors) {
      this.colors ??= new Uint8Array(this.count * 3);
      this.colors.set(bytesOf(colors), pointOffset * 3);
    }
    if (intensities) {
      this.intensities ??= new Uint16Array(this.count);
      new Uint8Array(this.intensities.buffer).set(bytesOf(intensities), pointOffset * 2);
    }
    if (classifications) {
      this.classifications ??= new Uint8Array(this.count);
      this.classifications.set(bytesOf(classifications), pointOffset);
    }
    this.received += pointCount;
  }

  /** Positions are offsets from dataset.origin; colors are 8-bit RGB; absent attributes are null. */
  result() {
    return {
      datasetId: this.dataset.id,
      revision: this.dataset.revision,
      positions: this.positions,
      colors: this.colors,
      intensities: this.intensities,
      classifications: this.classifications,
    };
  }
}

const newer = (revision, than) => BigInt(revision) > BigInt(than);

// The installed instance, so resetCoreDataset() can also drop a stream still in flight.
let installed = null;

/**
 * Wires the Core bridge (window.electronAPI.core) to the store, returns a disposer.
 */
export function installCoreDataset(core, store = useStore) {
  let activeStreamId = null;
  let assembler = null;
  // Set while a restream request is in flight so repeated DatasetChanged events don't pile up.
  let requestedRevision = null;

  const setStream = (state, error = null) => store.setState({ coreStream: { state, error } });

  const restream = (datasetId, revision) => {
    if (requestedRevision !== null && !newer(revision, requestedRevision)) return;
    requestedRevision = revision;
    core.streamDataset({ datasetId, revision }).catch((error) => {
      // A newer revision superseded this one; its DatasetChanged starts the next restream.
      console.warn('[PhotonCore] Restream skipped:', error?.message ?? error);
    }).finally(() => {
      if (requestedRevision === revision) requestedRevision = null;
    });
  };

  // Moves the shown dataset to the next revision without restreaming its points. Only valid when
  // what is shown is exactly the revision before, with no other revision on its way.
  const annotationEdit = (datasetId, revision) => {
    const shown = store.getState().coreDataset;
    if (!shown || shown.id !== datasetId || activeStreamId !== null || requestedRevision !== null
      || BigInt(revision) !== BigInt(shown.revision) + 1n) return false;
    store.setState({ coreDataset: { ...shown, revision } });
    return true;
  };

  const offStart = core.onPointStreamStart(({ streamId, dataset }) => {
    activeStreamId = streamId;
    assembler = new PointAssembler(dataset);
    setStream('streaming');
  });

  const offBatch = core.onPointBatch((batch) => {
    if (batch.streamId !== activeStreamId || !assembler) return;
    try {
      assembler.add(batch);
    } catch (error) {
      console.error('[PhotonCore] Dropping malformed point stream:', error);
      activeStreamId = null;
      assembler = null;
      setStream('error', error.message);
    }
  });

  const offEnd = core.onPointStreamEnd(({ streamId }) => {
    if (streamId !== activeStreamId || !assembler) return;
    const done = assembler;
    activeStreamId = null;
    assembler = null;
    if (done.received !== done.count) {
      setStream('error', `Point stream ended after ${done.received} of ${done.count} points`);
      return;
    }
    store.setState({ coreDataset: done.dataset, corePoints: done.result() });
    setStream('idle');
  });

  const offError = core.onPointStreamError(({ streamId, message }) => {
    if (streamId !== activeStreamId) return;
    activeStreamId = null;
    assembler = null;
    setStream('error', message || 'Point stream failed');
  });

  const offEvents = core.subscribeEvents((event) => {
    const shown = store.getState().coreDataset;
    switch (event.payload) {
      case 'dataset_changed':
        const {dataset_id: id, revision, operation_id: operationId} = event.dataset_changed;
        if (!shown || id !== shown.id || !newer(revision, shown.revision)) break;
        // Only processor runs carry an operation; annotation edits leave the points as they are.
        if (operationId || !annotationEdit(id, revision)) restream(id, revision);
        break;
      case 'dataset_unloaded':
        if (shown && event.dataset_unloaded.dataset_id === shown.id) store.setState({coreDataset: null});
        break;
      case 'core_snapshot': // Covers edits missed while the event stream was reconnecting, and Core restarts.
        const active = event.core_snapshot.active_dataset;
        if (!shown) return;
        if (!active || active.id !== shown.id) store.setState({coreDataset: null});
        else if (newer(active.revision, shown.revision)) restream(active.id, active.revision);
        break;
    }
  });

  const instance = {
    annotationEdit,
    reset() {
      activeStreamId = null;
      assembler = null;
      requestedRevision = null;
    },
  };
  installed = instance;

  return () => {
    if (installed === instance) installed = null;
    offStart();
    offBatch();
    offEnd();
    offError();
    offEvents();
  };
}

/** Applies the revision an annotation command produced, ahead of its DatasetChanged event. */
export function applyAnnotationEdit(datasetId, revision) {
  installed?.annotationEdit(datasetId, revision);
}

/** Forgets the shown Core dataset, e.g., before importing a different file. */
export function resetCoreDataset(store = useStore) {
  installed?.reset();
  store.setState({ coreDataset: null, corePoints: null, coreStream: { state: 'idle', error: null } });
}

/** Mount once near the app root. No-op outside Electron. */
export function useCoreDataset() {
  useEffect(() => {
    const core = window.electronAPI?.core;
    if (!core?.subscribeEvents) return undefined;
    return installCoreDataset(core);
  }, []);
}
