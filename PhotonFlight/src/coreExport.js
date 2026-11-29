import useStore from './useStore';
import { pendingEdits } from './coreAnnotations';

/** Has Core write the shown dataset, with its edits and annotations, to a LAS file. */
export async function exportCoreDataset(filePath) {
  await pendingEdits(); // a pin that was just placed belongs in the file
  const { coreDataset, coreStream } = useStore.getState();
  if (coreStream.state === 'streaming') throw new Error('Wait for the point cloud to finish updating.');
  if (!coreDataset) throw new Error('Load a point cloud before exporting.');
  await window.electronAPI.core.exportDataset({
    datasetId: coreDataset.id,
    expectedRevision: coreDataset.revision,
    filePath,
  });
}
