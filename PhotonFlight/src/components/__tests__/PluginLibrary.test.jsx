import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginIcon, PluginDetails, PluginSidebar, usePlugins } from '../PluginLibrary';
import useStore from '../../useStore';

describe('PluginIcon', () => {
  it('shows the plugin image and accessible name when an icon is provided', () => {
    render(<PluginIcon plugin={{ name: 'Terrain Map', icon: '/terrain.png' }} />);

    expect(screen.getByRole('img', { name: 'Terrain Map' })).toHaveAttribute(
      'src',
      '/terrain.png',
    );
  });

  it('falls back to the uppercase initial when no icon is provided', () => {
    render(<PluginIcon plugin={{ name: 'terrain map' }} className="plugin-avatar" />);

    expect(screen.getByText('T')).toHaveClass('plugin-avatar');
  });
});

describe('plugins panel', () => {
  const initial = useStore.getState();
  const example = { id: 'example', name: 'Example Plugin', version: '1.0.0', enabled: true, active: true };
  const stats = { id: 'dataset-stats', name: 'Dataset Stats', version: '2.0.0', enabled: true, active: true };
  const highlight = { id: 'example.highlight', name: 'Height highlight', description: 'Paints low points red', plugin_id: 'example' };
  const running = { id: 'op-1', state: 'OPERATION_STATE_RUNNING', progress: 0.4, message: 'Running Height highlight', error: null };
  let core;
  let importPlugin;
  let pluginsChanged;

  function Panel({ selected }) {
    const manager = usePlugins();
    const plugin = manager.plugins.find((p) => p.id === selected);
    return (
      <>
        <PluginSidebar plugins={manager.plugins} onSelect={() => {}} onClose={() => {}} onImport={manager.importPlugin}
          restartRequired={manager.restartRequired} onRestart={manager.restartCore} error={manager.error} />
        {plugin && <PluginDetails plugin={plugin} onClose={() => {}} onToggle={manager.setPluginEnabled}
          onRun={manager.runProcessor} onCancel={manager.cancelOperation} />}
      </>
    );
  }

  beforeEach(() => {
    core = {
      setPluginEnabled: vi.fn().mockResolvedValue({}),
      runProcessor: vi.fn().mockResolvedValue({
        run_processor: { operation: { ...running, state: 'OPERATION_STATE_QUEUED', progress: 0, message: 'Height highlight queued' } },
      }),
      cancelOperation: vi.fn().mockResolvedValue({}),
      restart: vi.fn().mockResolvedValue({}),
    };
    importPlugin = vi.fn().mockResolvedValue(['new.jar']);
    window.electronAPI = {
      core,
      importPlugin,
      onPluginsChanged: (callback) => { pluginsChanged = callback; return () => {}; },
    };
    useStore.setState({
      ...initial,
      coreState: 'CORE_STATE_READY',
      plugins: [example, stats],
      processors: [highlight],
      coreDataset: { id: 'ds', revision: '3' },
    }, true);
  });

  afterEach(() => {
    delete window.electronAPI;
    act(() => useStore.setState(initial, true));
  });

  const runButton = () => screen.getByRole('button', { name: 'Run Height highlight' });

  it('searches plugins by name and by their processors', () => {
    render(<Panel />);
    const search = screen.getByPlaceholderText('Search plugins...');
    fireEvent.change(search, { target: { value: 'stats' } });
    expect(screen.getByText('Dataset Stats')).toBeInTheDocument();
    expect(screen.queryByText('Example Plugin')).toBeNull();
    fireEvent.change(search, { target: { value: 'low points' } });
    expect(screen.getByText('Example Plugin')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No matches.')).toBeInTheDocument();
  });

  it('says when Core is not running and there is nothing to list', () => {
    useStore.setState({ coreState: null, plugins: [], processors: [] });
    render(<Panel />);
    expect(screen.getByText('PhotonCore is not running.')).toBeInTheDocument();
  });

  it('lists the processors built into Core under a card that cannot be disabled', () => {
    useStore.setState({ processors: [{ ...highlight, plugin_id: 'core' }] });
    render(<Panel selected="core" />);
    expect(screen.getAllByText('PhotonCore')).toHaveLength(2);
    expect(runButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
  });

  it('disables a plugin through Core', async () => {
    render(<Panel selected="example" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Disable' })); });
    expect(core.setPluginEnabled).toHaveBeenCalledWith({ pluginId: 'example', enabled: false });
  });

  it('runs a processor on the shown revision, shows progress, and cancels', async () => {
    render(<Panel selected="example" />);
    await act(async () => { fireEvent.click(runButton()); });
    expect(core.runProcessor).toHaveBeenCalledWith({
      processorId: 'example.highlight', datasetId: 'ds', expectedRevision: '3', parameters: {},
    });

    act(() => useStore.setState({ coreState: 'CORE_STATE_PROCESSING', operations: { 'op-1': running } }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(runButton()).toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(core.cancelOperation).toHaveBeenCalledWith('op-1');

    act(() => useStore.setState({
      coreState: 'CORE_STATE_READY',
      operations: { 'op-1': { ...running, state: 'OPERATION_STATE_SUCCEEDED', message: 'Height highlight finished' } },
    }));
    expect(screen.getByText('Height highlight finished')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(runButton()).toBeEnabled();
  });

  it('keeps progress that arrived before the run result', async () => {
    const finished = { ...running, state: 'OPERATION_STATE_SUCCEEDED', message: 'Height highlight finished' };
    core.runProcessor.mockImplementation(async () => {
      useStore.setState({ operations: { 'op-1': finished } });
      return { run_processor: { operation: { ...running, state: 'OPERATION_STATE_QUEUED', message: 'queued' } } };
    });
    render(<Panel selected="example" />);
    await act(async () => { fireEvent.click(runButton()); });
    expect(screen.getByText('Height highlight finished')).toBeInTheDocument();
  });

  it('shows why a run failed', () => {
    useStore.setState({
      processorRuns: { 'example.highlight': 'op-1' },
      operations: {
        'op-1': {
          ...running, state: 'OPERATION_STATE_FAILED', message: 'Height highlight failed',
          error: { code: 'INVALID_ARGUMENT', message: 'bad fraction' },
        },
      },
    });
    render(<Panel selected="example" />);
    expect(screen.getByText('Height highlight failed: bad fraction')).toBeInTheDocument();
  });

  it('shows a rejected command without the IPC and gRPC prefixes', async () => {
    core.runProcessor.mockRejectedValue(new Error(
      "Error invoking remote method 'core:run-processor': Error: 10 ABORTED: Dataset revision changed; refresh and retry",
    ));
    render(<Panel selected="example" />);
    await act(async () => { fireEvent.click(runButton()); });
    expect(screen.getByText('Dataset revision changed; refresh and retry')).toBeInTheDocument();
    expect(runButton()).toBeEnabled();
  });

  it('offers to cancel a run this window did not start', async () => {
    useStore.setState({ coreState: 'CORE_STATE_PROCESSING', operations: { 'op-1': running } });
    render(<Panel selected="example" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(core.cancelOperation).toHaveBeenCalledWith('op-1');
  });

  it.each([
    ['no dataset is loaded', { coreDataset: null }],
    ['Core is down', { coreState: null }],
    ['Core is busy', { coreState: 'CORE_STATE_LOADING_DATASET' }],
    ['points are still streaming', { coreStream: { state: 'streaming', error: null } }],
  ])('does not run while %s', (_case, state) => {
    useStore.setState(state);
    render(<Panel selected="example" />);
    expect(runButton()).toBeDisabled();
  });

  describe('with parameters', () => {
    const parameter = (key, label, type, default_value, rest) =>
      ({ key, label, description: '', type: `PARAMETER_TYPE_${type}`, default_value, choices: [], ...rest });
    const inputs = [
      parameter('confidence', 'Confidence', 'DOUBLE', '0.5', { min: 0.01, max: 1, description: 'How sure' }),
      parameter('count', 'Count', 'INTEGER', '3', { min: 0 }),
      parameter('views', 'Views', 'CHOICE', 'All', { choices: ['All', 'Top'] }),
      parameter('fast', 'Fast', 'BOOLEAN', 'true'),
      parameter('color', 'Color', 'COLOR', '#ff3b30'),
      parameter('note', 'Note', 'STRING', ''),
    ];
    const defaults = { confidence: '0.5', count: '3', views: 'All', fast: 'true', color: '#ff3b30', note: '' };
    const run = async () => { await act(async () => { fireEvent.click(runButton()); }); };
    const sent = () => core.runProcessor.mock.lastCall[0].parameters;

    beforeEach(() => useStore.setState({ processors: [{ ...highlight, parameters: inputs }] }));

    it('sends the defaults that are shown', async () => {
      render(<Panel selected="example" />);
      expect(screen.getByText('How sure')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
      await run();
      expect(sent()).toEqual(defaults);
    });

    it('sends what the user entered, and can go back to the defaults', async () => {
      render(<Panel selected="example" />);
      fireEvent.change(screen.getByRole('slider', { name: 'Confidence' }), { target: { value: 0.6 } });
      expect(screen.getByLabelText('Confidence value')).toHaveValue('0.6');
      fireEvent.change(screen.getByLabelText('Count'), { target: { value: '7' } });
      fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Views' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Top' }));
      fireEvent.click(screen.getByLabelText('Fast'));
      fireEvent.change(screen.getByLabelText('Color'), { target: { value: '#00ff00' } });
      fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'hi' } });
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      await run();
      expect(sent()).toEqual({ confidence: '0.6', count: '7', views: 'Top', fast: 'false', color: '#00ff00', note: 'hi' });

      fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
      await run();
      expect(sent()).toEqual(defaults);
    });

    it('does not run with invalid values', () => {
      render(<Panel selected="example" />);
      const type = (value) => fireEvent.change(screen.getByLabelText('Confidence value'), { target: { value } });
      type('2');
      expect(screen.getByText('Must be between 0.01 and 1')).toBeInTheDocument();
      expect(runButton()).toBeDisabled();
      type('0,5');
      expect(screen.getByText('Enter a number')).toBeInTheDocument();
      expect(runButton()).toBeDisabled();
      type('');
      expect(runButton()).toBeEnabled();
    });

    it('folds the inputs when a plugin has several processors', () => {
      const other = { ...highlight, id: 'example.other', name: 'Other' };
      useStore.setState({ processors: [{ ...highlight, parameters: inputs }, other] });
      const { unmount } = render(<Panel selected="example" />);
      expect(screen.queryByLabelText('Count')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Settings of Other' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Settings of Height highlight' }));
      fireEvent.change(screen.getByLabelText('Count'), { target: { value: '-1' } });
      expect(screen.getByRole('button', { name: 'Settings of Height highlight' })).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Count'), { target: { value: '1' } });

      unmount();
      render(<Panel selected="example" />);
      expect(screen.getByLabelText('Count')).toHaveValue('1');
      fireEvent.click(screen.getByRole('button', { name: 'Settings of Height highlight' }));
      expect(screen.queryByLabelText('Count')).toBeNull();
    });

    it('keeps the values while the panel is closed', () => {
      const { unmount } = render(<Panel selected="example" />);
      fireEvent.change(screen.getByLabelText('Count'), { target: { value: '9' } });
      unmount();
      render(<Panel selected="example" />);
      expect(screen.getByLabelText('Count')).toHaveValue('9');
    });
  });

  it('asks before restarting Core when a dataset is open', async () => {
    useStore.setState({ plugins: [{ ...example, enabled: false }, stats] });
    render(<Panel />);
    expect(screen.getByText('Disabled after restart')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    expect(core.restart).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(core.restart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    const dialog = await screen.findByRole('dialog');
    await act(async () => { fireEvent.click([...dialog.querySelectorAll('button')].at(-1)); });
    expect(core.restart).toHaveBeenCalledTimes(1);
  });

  it('prompts for a restart after a plugin is imported, from the menu or the panel', async () => {
    render(<Panel />);
    expect(screen.queryByRole('status')).toBeNull();

    act(() => pluginsChanged());
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => useStore.setState({ pluginsImported: false }));
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '+ Add Plugin...' }));
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'From Device' })); });
    expect(importPlugin).toHaveBeenCalled();
    expect(screen.getByRole('status', { hidden: true })).toBeInTheDocument();
  });
});
