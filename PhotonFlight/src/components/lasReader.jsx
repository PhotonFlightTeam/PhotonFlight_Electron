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
import { useCorePlugins } from '../corePlugins';

// Parent Wrapper providing the WebGL Viewport Context
export default function LasViewer({ fileUrl: initialFileUrl }) {
  const { mode } = usePointCloudTheme();
  useCoreDataset(); // keeps the shown Core dataset current (restreams after edits)
  useCoreAnnotations(); // mirrors Core's annotations of the shown dataset
  useCorePlugins(); // mirrors Core's plugins, processors and operations
  const [active, setActive] = useState('color');
  const [fileSource, setFileSource] = useState(initialFileUrl);
  const [currentFile, setCurrentFile] = useState(null);
  const [zoom, setZoom] = useState(180);
  const [zoomRequest, setZoomRequest] = useState({ value: 180 });
  const [activeTool, setActiveTool] = useState('Select');
  const activeNavItem = useStore((state) => state.activeNavItem);
  const pointCloudError = useStore((state) => state.pointCloudError);
  const waitingForCore = useStore((state) => isCoreSource(fileSource) && state.coreState === null);
  const pinError = useStore((state) => state.pinError);

  const viewerMessage = waitingForCore ? 'Waiting for PhotonCore...' : pointCloudError ?? pinError;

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

  useEffect(() => {
    if (!window.electronAPI) return;

    const offImport = window.electronAPI.onFileImported((filePath) => {
      setFileSource({ type: 'grpc', filePath });
      setCurrentFile({
        name: filePath.split(/[\\/]/).pop(),
        path: filePath,
      });
      useStore.setState({ positions: null, measures: null, pinpoints: null });
    });
    // Export a .las file from the viewer. Writes it to disk. TODO: Need to support .laz export, but the LASzip encoder is a pain to compile for Node. Maybe later. 
    // For now, just export as .las. The viewer will convert the point cloud to 32-bit coords and write it as uncompressed LAS.
    const offExport = window.electronAPI.onFileExported(async (filePath) => {
      try {
        const current = fileSourceRef.current;
        if (!current) throw new Error('Load a point cloud before exporting.');
        let exportSource = current;
        if (typeof current === 'object' && !(current instanceof ArrayBuffer) && current.type === 'grpc') {
          const buffer = await window.electronAPI.readFile(current.filePath);
          if (!buffer) throw new Error('Could not read source file for export.');
          const received = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
          exportSource = received.byteOffset === 0 && received.byteLength === received.buffer.byteLength
            ? received.buffer
            : received.buffer.slice(received.byteOffset, received.byteOffset + received.byteLength);
        }
        const bytes = await exportPointCloud(exportSource, filePath);
        const saved = await window.electronAPI.saveFile(filePath, bytes);
        if (!saved) throw new Error('The file could not be written. Check the terminal for details.');
      } catch (error) {
        window.alert(`Export failed: ${error.message}`);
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

  const loadDatabaseFile = (arrayBuffer) => {
    setFileSource(arrayBuffer);
    setCurrentFile(null);
    useStore.setState({ positions: null, measures: null, pinpoints: null });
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
        camera={{ position: [0, 10, 50], fov: 60 }}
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