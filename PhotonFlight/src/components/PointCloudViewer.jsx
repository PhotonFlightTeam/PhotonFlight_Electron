import { load } from '@loaders.gl/core';
import { LASLoader } from '@loaders.gl/las';
import { calculateHeightMapColors } from '../color/heightMap';
import { calculateSlopeMapColors } from '../color/slopeMap';
import { calculateClassificationColors } from '../color/classificationMap';
import { Grid } from '@react-three/drei';
import { useState, useEffect, useReducer } from 'react';
import * as THREE from 'three';
import useStore from '../useStore';
import { usePointCloudTheme } from '../theme/pointCloudTheme';
import { isCoreSource, resetCoreDataset } from '../coreDataset';
import { cleanError } from '../ipcError';


// loaders.gl hands back RGBA (alpha always 255); the viewer works in RGB like Core does.
const rgbFromRgba = (rgba) => {
  if (!rgba) return null;
  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return rgb;
};

// The viewer's input, whichever source it came from. rgb is the dataset's own color (8-bit),
// or null when it has none. The views below only ever read these.
const fromCore = (points) => ({
  positions: points.positions,
  rgb: points.colors,
  classifications: points.classifications,
});
const fromLoadersGl = (data) => ({
  positions: data.attributes.POSITION.value,
  rgb: rgbFromRgba(data.attributes.COLOR_0?.value),
  classifications: data.attributes.classification?.value ?? null,
});

// geo.center() moves the positions in place, and again whenever the geometry is rebuilt from them
// (e.g., on a view change), so the total shift belongs to the array rather than to one geometry.
const centerings = new WeakMap();
const recordCentering = (positions, shift) => {
  const [x, y, z] = centerings.get(positions) ?? [0, 0, 0];
  const total = [x + shift.x, y + shift.y, z + shift.z];
  centerings.set(positions, total);
  return total;
};

// Color is the dataset's own RGB; the others are views derived from it and never written back.
const byteColors = (colors) => new THREE.BufferAttribute(colors, 3, true);


// Point Cloud Renderer Component
export default function PointCloudViewer({ fileUrl, active, pointsRef }) {
  const { mode } = usePointCloudTheme();
  const [pointData, setPointData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [geo, setGeo] = useState([]) 
  // Bumped when the slope worker adds colors to the current geometry after it was shown.
  const [, colorsArrived] = useReducer((n) => n + 1, 0);
	// min is the value at the minimum point, max is the val at maximum point
	// NOT to be confused with min and max of RGB Color Space
  const [rgbMinMax, setRgbMinMax] = useState({ min: useStore.getState().min, max: useStore.getState().max });
  const setPositions = useStore((state) => state.setPositions)
  const corePoints = useStore((state) => state.corePoints);
  const coreStream = useStore((state) => state.coreStream);
  // Only a Core source depends on Core being up. A new session starts without our dataset, so going
  // down clears the view and coming back loads the same file again (the camera stays, since fileUrl does).
  const waitingForCore = useStore((state) => isCoreSource(fileUrl) && state.coreState === null);
  // Parses the LiDAR data
  useEffect(() => {
    let cancelled = false;

    // Whatever is shown next, the previous Core dataset is no longer what this viewer displays.
    resetCoreDataset();

    if (!fileUrl) {
      setPointData(null);
      setError(null);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }

    if (isCoreSource(fileUrl)) {
      // coreDataset.js assembles the stream and publishes corePoints; the effect below shows it.
      setLoading(true);
      setPointData(null);
      setError(null);
      if (waitingForCore) return;
      let finished = false;
      const core = window.electronAPI.core;

      core.loadDatasetStream(fileUrl.filePath).then(() => {
        finished = true;
      }).catch((err) => {
        finished = true;
        if (cancelled) return;
        console.error('Failed to load dataset over gRPC:', err);
        setError(err?.message ? cleanError(err) : 'Error loading LiDAR file via PhotonCore.');
        setLoading(false);
      });

      return () => {
        cancelled = true;
        if (!finished) {
          core.cancelPointStream?.().catch(() => {});
        }
      };
    }

    async function parseLasFile() {
      try {
        setLoading(true);
	      setPointData(null);
	      //Load and Parse binary .las/.laz file (used for DatabaseBrowser ArrayBuffer / URL sources)
        const source = fileUrl instanceof ArrayBuffer ? fileUrl.slice(0) : fileUrl;
        const data = await load(source, LASLoader);
        if (cancelled) return;
        setPointData(fromLoadersGl(data));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error("Failed to parse LAS file:", err);
        setError("Error parsing LiDAR file format.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    parseLasFile();

    return () => {
      cancelled = true;
    };
  }, [fileUrl, waitingForCore]);

  useEffect(() => {
    useStore.setState({ pointCloudError: error });
  }, [error]);


  // Show each fully streamed Core revision: the first one after an import, then every restream
  // after a processor run. A failed restream keeps the last good revision visible.
  useEffect(() => {
    if (!isCoreSource(fileUrl)) return;
    // Read the store directly: on a file change the effect above has just reset it, and this
    // render's corePoints/coreStream still belong to the previous file.
    const { corePoints: points, coreStream: stream } = useStore.getState();
    if (points) {
      setPointData(fromCore(points));
      setError(null);
      setLoading(false);
    } else if (stream.state === 'error') {
      console.error('Failed to stream point cloud from PhotonCore:', stream.error);
      setError(stream.error || 'Error streaming point cloud from PhotonCore.');
      setLoading(false);
    }
  }, [fileUrl, corePoints, coreStream]);

  // Build Three.js Buffer Geometry
  useEffect(() => {
    let slopeWorker;
    let builtGeo;

    if (pointData) {
      const geo = new THREE.BufferGeometry();
      builtGeo = geo;
      const { positions, rgb, classifications } = pointData;
      setPositions(positions);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      // With no color attribute the material draws one flat theme color.
      if (active === 'color') {
        if (rgb) geo.setAttribute('color', byteColors(rgb));
      } else if (active === 'classification') {
        if (classifications) geo.setAttribute('color', byteColors(calculateClassificationColors(classifications)));
      } else if (active === 'height') {
        geo.setAttribute('color', new THREE.BufferAttribute(calculateHeightMapColors(positions, rgbMinMax), 3));
      } else if (active === 'slope') {
        if (typeof Worker === 'undefined') {
          geo.setAttribute('color', new THREE.BufferAttribute(calculateSlopeMapColors(positions, rgbMinMax), 3));
        } else {
          slopeWorker = new Worker(new URL('../workers/slopeWorker.ts', import.meta.url), {
            type: 'module',
          });
          slopeWorker.onmessage = (event) => {
            if (event.data.error) {
              console.error('Failed to calculate slope colors:', event.data.error);
              return;
            }
            geo.setAttribute('color', new THREE.BufferAttribute(event.data.colors, 3));
            colorsArrived();
          };
          slopeWorker.onerror = (event) => {
            console.error('Slope calculation worker failed:', event.message);
          };

          const workerPositions = positions.slice();
          slopeWorker.postMessage(
            { positions: workerPositions, rgbMinMax },
            [workerPositions.buffer],
          );
        }
      }

      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const viewCenter = recordCentering(positions, geo.boundingBox.getCenter(new THREE.Vector3()));
      geo.center();
      geo.computeBoundingBox();
      useStore.setState({ bounds: geo.boundingBox, viewCenter });
      
      setGeo(geo)
    } else {
      setGeo([])
    }

    return () => {
      if (slopeWorker) slopeWorker.terminate();
      // Frees the GPU buffers; the replaced geometry would otherwise leak on every rebuild.
      builtGeo?.dispose();
    };
  }, [pointData, active, rgbMinMax, mode]);

    if (!fileUrl || loading || error || !geo.isBufferGeometry) return null;

  const hasColors = Boolean(geo.attributes.color);
  const bounds = geo.boundingBox;
  const cloudHeight = bounds.max.z - bounds.min.z;
  const floorZ = bounds.min.z - Math.max(1, cloudHeight * 0.04);
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, 1);
  const cellSize = 10 ** Math.floor(Math.log10(span / 20));
  const fadeDistance = span * 5;
  const gridSize = (2 * fadeDistance) / (1 + fadeDistance);

  return (
    <>
      {/* drei's Grid lies flat for Y-up; this scene is Z-up, so stand it on Z */}
      <group position={[0, 0, floorZ]} rotation={[Math.PI / 2, 0, 0]}>
        <Grid
          args={[gridSize, gridSize]}
          cellSize={cellSize}
          cellThickness={0.6}
          cellColor={mode === 'light' ? '#a3a3a3' : '#4f4f4f'}
          sectionSize={cellSize * 10}
          sectionThickness={1}
          sectionColor={mode === 'light' ? '#7f7f7f' : '#6b6b6b'}
          fadeDistance={fadeDistance}
          fadeStrength={1}
          infiniteGrid
          renderOrder={-1}
        />
      </group>
      <points ref={pointsRef} geometry={geo} >
        <pointsMaterial
          // three.js compiles vertexColors into the shader, so toggling it needs a new material
          key={hasColors ? 'vertex' : 'flat'}
          color={hasColors ? '#ffffff' : mode === 'light' ? '#102a43' : '#eaf6ff'}
          size={0.05} // Adjust thickness based on data density
          vertexColors={hasColors}
          sizeAttenuation={true} // Near points appear larger than distant points
        />
      </points>
    </>
  );
}
