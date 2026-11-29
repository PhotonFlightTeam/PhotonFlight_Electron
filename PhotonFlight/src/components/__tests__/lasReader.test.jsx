import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LasViewer from '../lasReader';
import useStore from '../../useStore';
import { exportPointCloud } from '../lasExport';

vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="canvas">{children}</div>,
}));

vi.mock('@react-three/drei', () => ({
  Grid: () => <div data-testid="grid" />,
  GizmoHelper: ({ children }) => <div>{children}</div>,
  GizmoViewport: () => <div data-testid="gizmo" />,
}));

vi.mock('@clerk/electron/react', () => ({
  useAuth: () => ({ getToken: vi.fn() }),
}));

vi.mock('../PointCloudViewer', () => ({
  default: ({ active, fileUrl }) => (
    <div data-testid="point-cloud" data-active={active} data-file={fileUrl?.filePath ?? String(fileUrl)} />
  ),
}));

vi.mock('../MeasureTool', () => ({
  default: ({ activeTool }) => <div data-testid="measure-tool" data-tool={activeTool} />,
}));

vi.mock('../Pin', () => ({
  default: ({ activeTool }) => <div data-testid="pin-tool" data-tool={activeTool} />,
}));

vi.mock('../ViewControls', () => ({
  default: () => <div data-testid="view-controls" />,
}));

vi.mock('../PluginLibrary', () => ({
  usePlugins: () => ({
    plugins: [],
    error: null,
    importPlugin: vi.fn(),
    runProcessor: vi.fn(),
    cancelOperation: vi.fn(),
    restartCore: vi.fn(),
    restartRequired: false,
    setPluginEnabled: vi.fn(),
  }),
  PluginSidebar: () => null,
  PluginDetails: () => null,
}));

const browser = vi.hoisted(() => ({ props: null }));
vi.mock('../DatabaseBrowser', () => ({
  default: (props) => { browser.props = props; return null; },
}));

vi.mock('../lasExport', () => ({
  exportPointCloud: vi.fn(),
}));

describe('LasViewer', () => {
  let callbacks;
  let unsubscribeImport;
  let unsubscribeExport;
  let unsubscribePluginLibrary;

  beforeEach(() => {
    callbacks = {};
    exportPointCloud.mockReset();
    unsubscribeImport = vi.fn();
    unsubscribeExport = vi.fn();
    unsubscribePluginLibrary = vi.fn();
    window.electronAPI = {
      onFileImported: vi.fn((callback) => {
        callbacks.import = callback;
        return unsubscribeImport;
      }),
      onFileExported: vi.fn((callback) => {
        callbacks.export = callback;
        return unsubscribeExport;
      }),
      onOpenPluginLibrary: vi.fn(() => unsubscribePluginLibrary),
      readFile: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
      saveFile: vi.fn().mockResolvedValue(undefined),
      onPluginsChanged: vi.fn(() => vi.fn()),
    };
    useStore.setState({
      positions: new Float32Array([0, 0, 0]),
      activeNavItem: null,
    });
  });

  afterEach(() => {
    delete window.electronAPI;
  });

  it('renders the viewer, tool selection, and bounded zoom controls', () => {
    render(<LasViewer fileUrl="initial.laz" />);

    expect(screen.getByTestId('canvas')).toBeInTheDocument();
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-file', 'initial.laz');
    expect(screen.getByTestId('measure-tool')).toHaveAttribute('data-tool', 'Select');
    expect(screen.getByTestId('pin-tool')).toHaveAttribute('data-tool', 'Select');
    expect(screen.getByRole('slider', { name: 'Camera Zoom' })).toHaveAttribute('aria-valuenow', '180');
    expect(screen.getByRole('slider', { name: 'Camera Zoom' }).closest('.zoom-box').parentElement)
      .toHaveClass('las-viewer');
    expect(screen.getByRole('slider', { name: 'Camera Zoom' }).closest('.viewer-area'))
      .toBeNull();

    fireEvent.click(screen.getByText('+'));
    expect(screen.getByRole('slider', { name: 'Camera Zoom' })).toHaveAttribute('aria-valuenow', '190');
    fireEvent.click(screen.getByText('+'));
    fireEvent.click(screen.getByText('+'));
    expect(screen.getByRole('slider', { name: 'Camera Zoom' })).toHaveAttribute('aria-valuenow', '200');
  });

  it('switches active tools and view modes', () => {
    render(<LasViewer fileUrl="initial.laz" />);

    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(screen.getAllByTestId('measure-tool').some(
      (tool) => tool.getAttribute('data-tool') === 'Measure',
    )).toBe(true);

    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Height' }));
    expect(screen.getByRole('combobox').closest('.viewer-area')).toBeNull();
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-active', 'height');
  });

  it('says it is waiting while Core is down with a Core file open, and shows load errors', () => {
    useStore.setState({ coreState: 'CORE_STATE_READY', pointCloudError: null });
    render(<LasViewer fileUrl={{ type: 'grpc', filePath: 'C:/scans/cloud.laz' }} />);
    expect(screen.queryByRole('status')).toBeNull();

    act(() => useStore.setState({ coreState: null }));
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for PhotonCore...');

    act(() => useStore.setState({ coreState: 'CORE_STATE_READY', pointCloudError: 'File not found' }));
    expect(screen.getByRole('status')).toHaveTextContent('File not found');
    act(() => useStore.setState({ coreState: null, pointCloudError: null }));
  });

  it('opens database files through Core, like imported ones, but does not offer to upload them', () => {
    render(<LasViewer />);
    act(() => callbacks.import('C:\\scans\\local.las'));
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-file', 'C:\\scans\\local.las');
    expect(browser.props.currentFile).toEqual({ name: 'local.las', path: 'C:\\scans\\local.las' });

    useStore.setState({ measures: [1, 2, 3], coreState: null });
    act(() => browser.props.onLoadFile('C:\\temp\\site.laz'));
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-file', 'C:\\temp\\site.laz');
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for PhotonCore...'); // a Core source
    expect(browser.props.currentFile).toBeNull();
    expect(useStore.getState().measures).toBeNull();
  });

  it('falls back to its own viewer and exporter while Core has failed', async () => {
    const bytes = new Uint8Array([1]);
    exportPointCloud.mockResolvedValue(bytes);
    window.electronAPI.saveFile.mockResolvedValue(true);
    render(<LasViewer />);
    act(() => useStore.setState({ coreState: null, coreConnection: { state: 'failed', error: 'Exited' } }));
    expect(screen.getByRole('status')).toHaveTextContent('PhotonCore is not running.');

    await act(async () => callbacks.import('C:/scans/local.las'));
    expect(window.electronAPI.readFile).toHaveBeenCalledWith('C:/scans/local.las');
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-file', '[object ArrayBuffer]');
    expect(screen.queryByRole('status')).toBeNull();

    exportPointCloud.mockClear();
    await act(() => callbacks.export('C:/out/new.las'));
    expect([...new Uint8Array(exportPointCloud.mock.calls[0][0])]).toEqual([1, 2, 3]);
    expect(window.electronAPI.saveFile).toHaveBeenCalledWith('C:/out/new.las', bytes);

    act(() => useStore.setState({ coreConnection: { state: 'connecting', error: null } }));
    expect(screen.getByTestId('point-cloud')).toHaveAttribute('data-file', 'C:/scans/local.las');
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for PhotonCore...');
    act(() => useStore.setState({ coreConnection: { state: 'disconnected', error: null } }));
  });

  it('stores the active navigation item and opens the empty navigation sidebar', () => {
    render(<LasViewer fileUrl="initial.laz" />);

    fireEvent.click(screen.getByRole('button', { name: 'Navigation' }));
    expect(useStore.getState().activeNavItem).toBe('navigation');
    expect(screen.getByRole('complementary', { name: 'Navigation' })).toHaveTextContent('NAVIGATION');
    expect(screen.getByRole('slider', { name: 'Camera Zoom' }).closest('.las-viewer'))
      .toHaveAttribute('data-sidebar-open', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Close navigation panel' }));
    expect(useStore.getState().activeNavItem).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Navigation' })).not.toBeInTheDocument();
  });

  it('stores and toggles the Plugins navigation selection', () => {
    render(<LasViewer fileUrl="initial.laz" />);
    const pluginsButton = screen.getByRole('button', { name: 'Plugins' });

    fireEvent.click(pluginsButton);
    expect(useStore.getState().activeNavItem).toBe('plugins');
    expect(pluginsButton).toHaveClass('active');

    fireEvent.click(pluginsButton);
    expect(useStore.getState().activeNavItem).toBeNull();
  });

  it('subscribes to file events and unregisters listeners on unmount', () => {
    const { unmount } = render(<LasViewer fileUrl="initial.laz" />);

    expect(window.electronAPI.onFileImported).toHaveBeenCalledOnce();
    expect(window.electronAPI.onFileExported).toHaveBeenCalledOnce();
    unmount();

    expect(unsubscribeImport).toHaveBeenCalledOnce();
    expect(unsubscribeExport).toHaveBeenCalledOnce();
  });

  it('has Core export the files it holds, without rewriting them here', async () => {
    const exportDataset = vi.fn().mockResolvedValue({});
    window.electronAPI.core = { exportDataset };
    useStore.setState({ coreState: 'CORE_STATE_READY', coreDataset: { id: 'ds', revision: '4' }, coreStream: { state: 'idle', error: null } });
    render(<LasViewer fileUrl={{ type: 'grpc', filePath: 'C:/scans/cloud.laz' }} />);

    await act(() => callbacks.export('C:\\out\\new.las'));
    expect(exportDataset).toHaveBeenCalledWith({ datasetId: 'ds', expectedRevision: '4', filePath: 'C:\\out\\new.las' });
    expect(exportPointCloud).not.toHaveBeenCalled();
    expect(window.electronAPI.saveFile).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Exported new.las');
    useStore.setState({ coreState: null, coreDataset: null });
  });

  it('still converts files that Core does not hold', async () => {
    const bytes = new Uint8Array([1]);
    exportPointCloud.mockResolvedValue(bytes);
    window.electronAPI.saveFile.mockResolvedValue(true);
    render(<LasViewer fileUrl="initial.las" />);
    await act(() => callbacks.export('C:/out/new.las'));
    expect(exportPointCloud).toHaveBeenCalledWith('initial.las', 'C:/out/new.las');
    expect(window.electronAPI.saveFile).toHaveBeenCalledWith('C:/out/new.las', bytes);
  });

  it('shows why an export failed, and progress while one runs', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    window.electronAPI.core = { exportDataset: vi.fn().mockRejectedValue(
      new Error("Error invoking remote method 'core:export-dataset': Error: Disk full")) };
    useStore.setState({ coreState: 'CORE_STATE_READY', coreDataset: { id: 'ds', revision: '4' }, coreStream: { state: 'idle', error: null } });
    render(<LasViewer fileUrl={{ type: 'grpc', filePath: 'C:/scans/cloud.laz' }} />);
    await act(() => callbacks.export('C:/out/new.las'));
    expect(alert).toHaveBeenCalledWith('Export failed: Disk full');

    act(() => useStore.setState({ coreState: 'CORE_STATE_EXPORTING', operations: {
      op: { id: 'op', state: 'OPERATION_STATE_RUNNING', message: 'Exporting new.las', progress: 0.42 } } }));
    expect(screen.getByRole('status')).toHaveTextContent('Exporting new.las... 42%');
    act(() => useStore.setState({ coreState: null, coreDataset: null, operations: {} }));
    alert.mockRestore();
  });
});
