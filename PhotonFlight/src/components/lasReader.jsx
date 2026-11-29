import { useState, useEffect, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import PointCloudViewer from './PointCloudViewer';
import MeasureTool from './MeasureTool';
import '../css/lasReader.css';
import useStore from '../useStore';
import Slider from '@mui/material/Slider';
import Box from '@mui/material/Box';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import FormControl from '@mui/material/FormControl';
import Select from '@mui/material/Select';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import ExtensionIcon from '@mui/icons-material/Extension';
import NearMeIcon from '@mui/icons-material/NearMe';
import ViewControls from './ViewControls';
import { usePlugins, PluginSidebar, PluginDetails } from './PluginLibrary';
import Navigation from './Navigation';
import ToolBar from './ToolBar';
import PinTool from './Pin';
import { usePointCloudTheme } from '../theme/pointCloudTheme';
import DatabaseBrowser from './DatabaseBrowser';
import { exportPointCloud } from './lasExport';
import { isCoreSource, useCoreDataset } from '../coreDataset';
import { useCoreAnnotations } from '../coreAnnotations';
import { exportCoreDataset } from '../coreExport';
import { cleanError } from '../ipcError';
import { useCorePlugins } from '../corePlugins';
import { useCoreConnection, useViewerSource } from '../coreConnection';
import CoreStatus from './CoreStatus';

// What to show while Core is writing an export, or null
const exportProgress = ({ coreState, operations }) => {
  if (coreState !== 'CORE_STATE_EXPORTING') return null;
  const operation = Object.values(operations).find(({ state }) => state === 'OPERATION_STATE_RUNNING');
  return operation ? `${operation.message}... ${Math.round(operation.progress * 100)}%` : 'Exporting...';
};

// Parent Wrapper providing the WebGL Viewport Context
export default function LasViewer({ fileUrl: initialFileUrl }) {
  const { mode } = usePointCloudTheme();
  useCoreDataset(); // keeps the shown Core dataset current (restreams after edits)
  useCoreAnnotations(); // mirrors Core's annotations of the shown dataset
  useCorePlugins(); // mirrors Core's plugins, processors and operations
  useCoreConnection(); // mirrors whether Core can be reached
  const [active, setActive] = useState('color');
  const [openedFile, setOpenedFile] = useState(initialFileUrl);
  // What the tools below work on: the opened file in Core, or its bytes while Core has failed
  const { source: fileSource, error: readError } = useViewerSource(openedFile);
  const [currentFile, setCurrentFile] = useState(null);
  const [zoom, setZoom] = useState(180);
  const [zoomRequest, setZoomRequest] = useState({ value: 180 });
  const [activeTool, setActiveTool] = useState('Select');
  const activeNavItem = useStore((state) => state.activeNavItem);
  const pointCloudError = useStore((state) => state.pointCloudError);
  const waitingForCore = useStore((state) => isCoreSource(fileSource) && state.coreState === null);
  const coreFailed = useStore((state) => state.coreConnection.state === 'failed');
  const pinError = useStore((state) => state.pinError);

  const exporting = useStore(exportProgress);
  const [exported, setExported] = useState(null);

  const viewerMessage = waitingForCore ? 'Waiting for PhotonCore...'
    : coreFailed && !openedFile ? 'PhotonCore is not running. Restart it with the icon in the bottom left corner.'
    : readError ?? pointCloudError ?? exporting ?? pinError ?? exported;

  useEffect(() => {
    if (!exported) return undefined;
    const timer = setTimeout(() => setExported(null), 5000);
    return () => clearTimeout(timer);
  }, [exported]);

  useEffect(() => {
    if (!pinError) return undefined;
    const timer = setTimeout(() => useStore.setState({ pinError: null }), 5000);
    return () => clearTimeout(timer);
  }, [pinError]);
  const setActiveNavItem = useStore((state) => state.setActiveNavItem);
  const pointsRef = useRef(); // The <points> object. MeasureTool and PinTool raycast against it. Empty until mount, like my will to debug this 
  const fileSourceRef = useRef(initialFileUrl); // The export listener was born on the first render and never left. Reminds me of how she was "reborn" and then left me immediately.
  fileSourceRef.current = fileSource;

  // Plugin library 
  const [selectedPluginId, setSelectedPluginId] = useState(null);
  const pluginManager = usePlugins();
  
  // Becomes undefined after uninstall, should close the details panel automatically
  // TODO: This should be handled in the PluginSidebar, not here, but we can keep it here for now
  const selectedPlugin = pluginManager.plugins.find(p => p.id === selectedPluginId);

  const handleZoomRequest = (value) => {
    setZoom(value);
    setZoomRequest({ value });
  };

  const handleImportPlugin = async () => {
    await pluginManager.importPlugin();
  };

  const openFile = (filePath) => {
    setOpenedFile({ type: 'grpc', filePath });
    useStore.setState({ positions: null, measures: null, pinpoints: null });
  };

  useEffect(() => {
    if (!window.electronAPI) return;

    const offImport = window.electronAPI.onFileImported((filePath) => {
      openFile(filePath);
      setCurrentFile({
        name: filePath.split(/[\\/]/).pop(),
        path: filePath,
      });
    });
    // Core writes the datasets it holds, edits and annotations included. While Core has failed, the file
    // is converted here. TODO: .laz export. Neither laszip4j nor laz-perf can compress.
    const offExport = window.electronAPI.onFileExported(async (filePath) => {
      try {
        const current = fileSourceRef.current;
        if (!current) throw new Error('Load a point cloud before exporting.');
        setExported(null);
        if (isCoreSource(current)) {
          await exportCoreDataset(filePath);
        } else {
          const bytes = await exportPointCloud(current, filePath);
          const saved = await window.electronAPI.saveFile(filePath, bytes);
          if (!saved) throw new Error('The file could not be written. Check the terminal for details.');
        }
        setExported(`Exported ${filePath.split(/[\\/]/).pop()}`);
      } catch (error) {
        window.alert(`Export failed: ${cleanError(error)}`);
      }
    });
    
    // Plugins > Library menu opens side panel
    const offPluginLibrary = window.electronAPI.onOpenPluginLibrary(() => {
      useStore.getState().setActiveNavItem('plugins');
    });

    return () => {
      offImport();
      offExport();
      offPluginLibrary();
    };
  }, []);

  const loadDatabaseFile = (filePath) => {
    openFile(filePath);
    setCurrentFile(null); // it's already in the database
  };

  const handleChange = (event) => {
    setActive(event.target.value);
  };

    return (
    <div
      className="las-viewer"
      data-theme={mode}
      data-sidebar-open={activeNavItem === 'navigation' || activeNavItem === 'plugins'}>
      <DatabaseBrowser
        currentFile={currentFile}
        onLoadFile={loadDatabaseFile}
      />

      <nav className="activity-bar">
        <Tooltip title="Navigation" placement="right">
          <IconButton
            className={activeNavItem === 'navigation' ? 'active' : ''}
            onClick={() => setActiveNavItem(activeNavItem === 'navigation' ? null : 'navigation')}
            aria-label="Navigation">
            <NearMeIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title="Plugins" placement="right">
          <IconButton
            className={activeNavItem === 'plugins' ? 'active' : ''}
            onClick={() => setActiveNavItem(activeNavItem === 'plugins' ? null : 'plugins')}
            aria-label="Plugins">
            <ExtensionIcon />
          </IconButton>
        </Tooltip>
        <CoreStatus />
      </nav>

      {activeNavItem === 'plugins' && (
        <PluginSidebar
          plugins={pluginManager.plugins}
          selectedId={selectedPluginId}
          onSelect={setSelectedPluginId}
          onClose={() => setActiveNavItem(null)}
          onImport={handleImportPlugin}
          restartRequired={pluginManager.restartRequired}
          onRestart={pluginManager.restartCore}
          error={pluginManager.error} />
      )}
      {activeNavItem === 'navigation' && <Navigation />}

      <div className="viewer-area">
        <Canvas
        className="viewer-canvas"
        camera={{ position: [0, -10, 50], fov: 60 }}
        gl={{ alpha: true, antialias: true }}>
          <ambientLight intensity={1.5} />
          <pointLight position={[10, 10, 10]} />
          
          <PointCloudViewer pointsRef={pointsRef} fileUrl={fileSource} active={active} />
          <MeasureTool pointsRef={pointsRef} activeTool={activeTool} fileUrl={fileSource} />
          <PinTool pointsRef={pointsRef} activeTool={activeTool} fileUrl={fileSource} />
          <ViewControls zoomRequest={zoomRequest} setZoom={setZoom} fileUrl={fileSource} />
        </Canvas>

        {viewerMessage && <div className="viewer-message" role="status">{viewerMessage}</div>}

        <div className="tool-bar">
          <ToolBar activeTool={activeTool} setActiveTool={setActiveTool} />
        </div>

        {selectedPlugin && (
          <PluginDetails
            plugin={selectedPlugin}
            onClose={() => setSelectedPluginId(null)}
            onToggle={pluginManager.setPluginEnabled}
            onRun={pluginManager.runProcessor}
            onCancel={pluginManager.cancelOperation}
            error={pluginManager.error} />
        )}
      </div>

      <Box className="view-color-box">
        <FormControl fullWidth>
          <InputLabel id="View Color Selection">View Color</InputLabel>

          <Select
            labelId="View Label"
            id="View Selection"
            value={active}
            label="View Color"
            onChange={handleChange}>

            <MenuItem value={'color'}>Color</MenuItem>
            <MenuItem value={'classification'}>Classification</MenuItem>
            <MenuItem value={'height'}>Height</MenuItem>
            <MenuItem value={'slope'}>Slope</MenuItem>
          </Select>
        </FormControl>
      </Box>

      <Box className="zoom-box">
        <div
          onClick={() => handleZoomRequest(Math.min(zoom + 10, 200))}
          className="zoom-in">
          +
        </div>
        <Slider
          orientation="vertical"
          value={zoom}
          min={10}
          max={200}
          onChange={(event, newValue) => handleZoomRequest(newValue)}
          aria-label="Camera Zoom" />
        <div
          onClick={() => handleZoomRequest(Math.max(zoom - 10, 10))}
          className="zoom-out">
          -
        </div>
      </Box>
    </div>
  );
}
