import { useEffect } from 'react';
import useStore from './useStore';
import { applyAnnotationEdit } from './coreDataset';

const PAGE_SIZE = 256; // Core's maximum

async function fetchAnnotations(core, { id, revision }) {
  const annotations = [];
  let offset = 0;
  for (;;) {
    const page = await core.getAnnotations({ dataset_id: id, revision, offset, page_size: PAGE_SIZE });
    annotations.push(...(page.annotations ?? []));
    if (!page.has_more) return annotations;
    offset = page.next_offset;
  }
}

/**
 * Keeps the store's annotations equal to Core's for the shown dataset, refetching whenever its
 * revision changes. Returns a disposer.
 */
export function installCoreAnnotations(core, store = useStore) {
  let disposed = false;
  let fetching = false;

  // One fetch at a time. Meanwhile, changes that arrive are covered by the next pass of the loop.
  const sync = async () => {
    if (fetching) return;
    fetching = true;
    try {
      for (;;) {
        const dataset = store.getState().coreDataset;
        if (!dataset || disposed) return;
        let annotations = null;
        try {
          annotations = await fetchAnnotations(core, dataset);
        } catch (error) {
          // probably a stale revision; the newer one starts another pass when it is announced.
          console.warn('[PhotonCore] Could not read annotations:', error?.message ?? error);
        }
        if (disposed) return;
        const current = store.getState().coreDataset;
        if (current?.id === dataset.id && current.revision === dataset.revision) {
          if (annotations) store.setState({ annotations });
          return;
        }
      }
    } finally {
      fetching = false;
    }
  };

  const unsubscribe = store.subscribe(({ coreDataset }, { coreDataset: previous }) => {
    if (coreDataset === previous) return;
    if (coreDataset?.id !== previous?.id) store.setState({ annotations: [], pinError: null });
    if (coreDataset) void sync();
  });
  if (store.getState().coreDataset) void sync();

  return () => {
    disposed = true;
    unsubscribe();
  };
}

/** Mount once near the app root. No-op outside Electron. */
export function useCoreAnnotations() {
  useEffect(() => {
    const core = window.electronAPI?.core;
    if (!core?.getAnnotations) return undefined;
    return installCoreAnnotations(core);
  }, []);
}

// Every edit must name the current revision, so edits run one after another: each starts from the
// revision the previous one produced.
let queue = Promise.resolve();
const enqueue = (edit) => {
  const result = queue.then(edit);
  queue = result.catch(() => {});
  return result;
};

/** Resolves once every annotation edit requested so far has been applied or rejected. */
export const pendingEdits = () => queue;

// Runs one annotation command on the dataset the edit was meant for.
async function command(datasetId, send) {
  const { coreDataset, coreStream } = useStore.getState();
  if (coreDataset?.id !== datasetId) throw new Error('The point cloud is no longer open in PhotonCore.');
  if (coreStream.state === 'streaming') throw new Error('Wait for the point cloud to finish updating.');
  const result = await send({ datasetId, expectedRevision: coreDataset.revision });
  // Don't wait for the DatasetChanged event: the next queued edit needs this revision.
  applyAnnotationEdit(datasetId, result.resulting_revision);
}

/** Adds an annotation at a world position ({x, y, z}) to the shown Core dataset. */
export function addAnnotation(position, text = '') {
  const { core } = window.electronAPI;
  const datasetId = useStore.getState().coreDataset?.id;
  return enqueue(() => command(datasetId, (target) => core.addAnnotation({ ...target, position, text })));
}

/** Removes the given annotations from the shown Core dataset. */
export function removeAnnotations(ids) {
  const { core } = window.electronAPI;
  const datasetId = useStore.getState().coreDataset?.id;
  return enqueue(async () => {
    for (const annotationId of ids) {
      await command(datasetId, (target) => core.removeAnnotation({ ...target, annotationId }));
    }
  });
}
