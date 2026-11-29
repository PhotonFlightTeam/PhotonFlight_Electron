import { useState, useEffect, useMemo } from 'react';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Avatar from '@mui/material/Avatar';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import CloseIcon from '@mui/icons-material/Close';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import useStore from '../useStore';
import { cleanError } from '../ipcError';
import { parameterError, parameterValues } from '../processorParameters';
import ProcessorParameters from './ProcessorParameters';
import '../css/pluginLibrary.css';

// Plugin icon: falls back to the first letter of the name when there's no image
export const PluginIcon = ({ plugin, className }) => (
    <Avatar className={className} src={plugin.icon ?? undefined} alt={plugin.name}>
        {plugin.name.charAt(0).toUpperCase()}
    </Avatar>
);

const isRunning = (operation) =>
    operation?.state === 'OPERATION_STATE_QUEUED' || operation?.state === 'OPERATION_STATE_RUNNING';

// Core's own processors ("core" is the plugin ID Core gives them) get a card too, without a toggle.
const CORE_PLUGIN = { id: 'core', name: 'PhotonCore', version: '', enabled: true, active: true, builtIn: true };

// Core's plugins + actions. Shared by the side panel and the details panel. The list itself lives
// in the store, where corePlugins.js keeps it equal to Core's.
export function usePlugins() {
    const corePlugins = useStore((state) => state.plugins);
    const hasBuiltIns = useStore((state) => state.processors.some(p => p.plugin_id === CORE_PLUGIN.id));
    const pluginsImported = useStore((state) => state.pluginsImported);
    const [error, setError] = useState(null);

    const plugins = useMemo(
        () => (hasBuiltIns ? [CORE_PLUGIN, ...corePlugins] : corePlugins), [hasBuiltIns, corePlugins]);

    // Plugins > Add Plugin... imports from the native menu
    useEffect(() => {
        if (!window.electronAPI) return;
        return window.electronAPI.onPluginsChanged(() => useStore.setState({ pluginsImported: true }));
    }, []);

    // Runs a plugin action and shows any error
    const run = async (action) => {
        try {
            setError(null);
            return await action();
        } catch (err) {
            setError(cleanError(err));
        }
    };

    return {
        plugins,
        error,
        // Core fixes its loaded plugins at startup: "active" is what's loaded now, "enabled" is next time
        restartRequired: pluginsImported || corePlugins.some(p => p.enabled !== p.active),
        importPlugin: () => run(async () => {
            if (await window.electronAPI.importPlugin()) useStore.setState({ pluginsImported: true });
        }),
        setPluginEnabled: (pluginId, enabled) =>
            run(() => window.electronAPI.core.setPluginEnabled({ pluginId, enabled })),
        runProcessor: (processorId, parameters) => run(async () => {
            const { coreDataset } = useStore.getState();
            if (!coreDataset) throw new Error('Import a point cloud first.');
            const result = await window.electronAPI.core.runProcessor({
                processorId, datasetId: coreDataset.id, expectedRevision: coreDataset.revision, parameters,
            });
            const { operation } = result.run_processor;
            useStore.setState(({ processorRuns, operations }) => ({
                processorRuns: { ...processorRuns, [processorId]: operation.id },
                // Progress events can arrive before this result, and they are newer.
                operations: { [operation.id]: operation, ...operations },
            }));
        }),
        cancelOperation: (operationId) => run(() => window.electronAPI.core.cancelOperation(operationId)),
        restartCore: () => run(() => window.electronAPI.core.restart()),
    };
}

const pluginStatus = (plugin) => {
    if (plugin.enabled !== plugin.active) return plugin.enabled ? 'Enabled after restart' : 'Disabled after restart';
    return plugin.enabled ? '' : 'Disabled';
};

// Shown while Core's loaded plugins differ from what is installed or enabled
function RestartPrompt({ onRestart }) {
    const [confirming, setConfirming] = useState(false);
    const [restarting, setRestarting] = useState(false);
    const hasDataset = useStore((state) => state.coreDataset !== null);

    const restart = async () => {
        setConfirming(false);
        setRestarting(true);
        await onRestart();
        setRestarting(false);
    };

    return (
        <div className="plugin-restart" role="status">
            <span>Restart PhotonCore to apply plugin changes.</span>
            <Button
                size="small"
                variant="contained"
                disabled={restarting}
                onClick={() => (hasDataset ? setConfirming(true) : restart())}>
                {restarting ? 'Restarting...' : 'Restart'}
            </Button>
            <Dialog open={confirming} onClose={() => setConfirming(false)}>
                <DialogTitle>Restart PhotonCore?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        The open point cloud will be reloaded from its file, so any processor edits
                        and annotations will be lost.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirming(false)}>Not now</Button>
                    <Button onClick={restart} color="warning">Restart</Button>
                </DialogActions>
            </Dialog>
        </div>
    );
}

function OperationStatus({ operation, onCancel }) {
    const running = isRunning(operation);
    const failed = operation.state === 'OPERATION_STATE_FAILED';
    return (
        <div className="plugin-operation">
            {running && (
                <LinearProgress
                    aria-label={operation.message || 'Processor progress'}
                    variant={operation.progress > 0 ? 'determinate' : 'indeterminate'}
                    value={Math.round(operation.progress * 100)} />
            )}
            <div className="plugin-operation-row">
                <span className={failed ? 'plugin-operation-failed' : undefined}>
                    {operation.message}
                    {failed && operation.error?.message && `: ${operation.error.message}`}
                </span>
                {running && <Button size="small" onClick={() => onCancel(operation.id)}>Cancel</Button>}
            </div>
        </div>
    );
}

function ProcessorList({ pluginId, onRun, onCancel }) {
    const allProcessors = useStore((state) => state.processors);
    const operations = useStore((state) => state.operations);
    const processorRuns = useStore((state) => state.processorRuns);
    const processorParameters = useStore((state) => state.processorParameters);
    const unfolded = useStore((state) => state.processorsUnfolded);
    const coreState = useStore((state) => state.coreState);
    const coreDataset = useStore((state) => state.coreDataset);
    const streaming = useStore((state) => state.coreStream.state === 'streaming');
    const [starting, setStarting] = useState(false);

    const processors = allProcessors.filter(p => p.plugin_id === pluginId);
    if (processors.length === 0) return null;

    // After a window reload, Core can still be busy with a run this window has no record of
    const ownIds = new Set(Object.values(processorRuns));
    const otherRun = !starting && coreState === 'CORE_STATE_PROCESSING'
        && Object.values(operations).find(op => isRunning(op) && !ownIds.has(op.id));
    const ready = coreState === 'CORE_STATE_READY' && coreDataset !== null && !streaming && !starting;

    const start = async (processorId, parameters) => {
        setStarting(true);
        await onRun(processorId, parameters);
        setStarting(false);
    };

    const setParameter = (processorId, key, value) => useStore.setState(({ processorParameters: all }) => ({
        processorParameters: { ...all, [processorId]: { ...all[processorId], [key]: value } },
    }));

    const resetParameters = (processorId) => useStore.setState(({ processorParameters: { [processorId]: _, ...others } }) => ({
        processorParameters: others,
    }));

    const toggle = (processorId) => useStore.setState(({ processorsUnfolded: all }) => ({
        processorsUnfolded: { ...all, [processorId]: !all[processorId] },
    }));

    return (
        <>
            <h3>Processors</h3>
            {coreState === null && <p>PhotonCore is not running.</p>}
            {coreState !== null && coreDataset === null && <p>Import a point cloud to run a processor.</p>}
            {otherRun && <OperationStatus operation={otherRun} onCancel={onCancel} />}
            {processors.map(processor => {
                const operation = operations[processorRuns[processor.id]];
                const parameters = processor.parameters ?? [];
                const edited = processorParameters[processor.id];
                const values = parameterValues(parameters, edited);
                const invalid = parameters.some(p => parameterError(p, values[p.key]) !== null);
                // The inputs of several processors would make a long page. Hidden ones must not be why Run is disabled.
                const foldable = processors.length > 1 && parameters.length > 0;
                const shown = !foldable || invalid || !!unfolded[processor.id];
                return (
                    <div key={processor.id} className="plugin-processor">
                        <div className="plugin-processor-row">
                            <div>
                                <div className="plugin-card-name">{processor.name}</div>
                                <div className="plugin-processor-desc">{processor.description}</div>
                            </div>
                            <div className="plugin-processor-actions">
                                {foldable && (
                                    <Button
                                        size="small"
                                        disabled={invalid}
                                        aria-expanded={shown}
                                        aria-label={`Settings of ${processor.name}`}
                                        endIcon={shown ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                        onClick={() => toggle(processor.id)}>
                                        Settings
                                    </Button>
                                )}
                                <Button
                                    size="small"
                                    variant="contained"
                                    disabled={!ready || invalid}
                                    aria-label={`Run ${processor.name}`}
                                    onClick={() => start(processor.id, values)}>
                                    Run
                                </Button>
                            </div>
                        </div>
                        {parameters.length > 0 && shown && (
                            <ProcessorParameters
                                processor={processor}
                                values={values}
                                edited={edited !== undefined}
                                onChange={(key, value) => setParameter(processor.id, key, value)}
                                onReset={() => resetParameters(processor.id)} />
                        )}
                        {operation && <OperationStatus operation={operation} onCancel={onCancel} />}
                    </div>
                );
            })}
        </>
    );
}

export function PluginSidebar({ plugins, selectedId, onSelect, onClose, onImport, restartRequired, onRestart, error }) {
    const processors = useStore((state) => state.processors);
    const coreState = useStore((state) => state.coreState);
    const [search, setSearch] = useState('');
    const [addMenuAnchor, setAddMenuAnchor] = useState(null);

    const processorsOf = (plugin) => processors.filter(p => p.plugin_id === plugin.id);
    const query = search.trim().toLowerCase();
    const filtered = plugins.filter(plugin =>
        [plugin.name, plugin.id, ...processorsOf(plugin).flatMap(p => [p.name, p.description])]
            .some(field => field?.toLowerCase().includes(query))
    );

    const handleAddFromDevice = () => {
        setAddMenuAnchor(null);
        onImport();
    };

    const emptyMessage = () => {
        if (plugins.length > 0) return 'No matches.';
        return coreState === null ? 'PhotonCore is not running.' : 'No plugins installed.';
    };

    return (
        <aside className="plugin-sidebar">
            <div className="plugin-sidebar-header">
                <span>PLUGINS</span>
                <IconButton size="small" onClick={onClose} aria-label="Close plugins panel">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </div>

            <div className="plugin-sidebar-search">
                <TextField
                    size="small"
                    placeholder="Search plugins..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    fullWidth />
            </div>

            {error && <div className="plugin-error">{error}</div>}
            {restartRequired && <RestartPrompt onRestart={onRestart} />}

            <div className="plugin-list">
                {filtered.length === 0 && <div className="plugin-empty">{emptyMessage()}</div>}

                {filtered.map(plugin => (
                    <div
                        key={plugin.id}
                        className={`plugin-card ${plugin.id === selectedId ? 'selected' : ''} ${plugin.enabled ? '' : 'disabled'}`}
                        onClick={() => onSelect(plugin.id)}>
                        <PluginIcon plugin={plugin} className="plugin-icon-small" />
                        <div className="plugin-card-text">
                            <div className="plugin-card-name">{plugin.name}</div>
                            <div className="plugin-card-desc">
                                {processorsOf(plugin).map(p => p.name).join(', ')}
                            </div>
                            <div className="plugin-card-badge">{pluginStatus(plugin)}</div>
                        </div>
                    </div>
                ))}
            </div>

            <div className="plugin-sidebar-footer">
                <Button variant="outlined" fullWidth onClick={e => setAddMenuAnchor(e.currentTarget)}>
                    + Add Plugin...
                </Button>
                <Menu
                    anchorEl={addMenuAnchor}
                    open={!!addMenuAnchor}
                    onClose={() => setAddMenuAnchor(null)}>
                    <MenuItem onClick={handleAddFromDevice}>From Device</MenuItem>
                    <MenuItem disabled>From Market</MenuItem>
                </Menu>
            </div>
        </aside>
    );
}

export function PluginDetails({ plugin, onClose, onToggle, onRun, onCancel, error }) {
    const ready = useStore((state) => state.coreState === 'CORE_STATE_READY');
    return (
        <section className="plugin-details">
            <IconButton className="plugin-details-close" onClick={onClose} aria-label="Close plugin details">
                <CloseIcon />
            </IconButton>

            {error && <div className="plugin-error">{error}</div>}

            <div className="plugin-details-header">
                <PluginIcon plugin={plugin} className="plugin-icon-large" />
                <div>
                    <div className="plugin-details-name">
                        {plugin.name}
                        {plugin.version && <span className="plugin-version">v{plugin.version}</span>}
                    </div>
                    <div className="plugin-details-id">{plugin.id}</div>
                    {!plugin.builtIn && (
                        <div className="plugin-details-actions">
                            <Button
                                size="small"
                                variant={plugin.enabled ? 'outlined' : 'contained'}
                                disabled={!ready}
                                onClick={() => onToggle(plugin.id, !plugin.enabled)}>
                                {plugin.enabled ? 'Disable' : 'Enable'}
                            </Button>
                            <span className="plugin-card-badge">{pluginStatus(plugin)}</span>
                        </div>
                    )}
                </div>
            </div>

            <ProcessorList pluginId={plugin.id} onRun={onRun} onCancel={onCancel} />
        </section>
    );
}