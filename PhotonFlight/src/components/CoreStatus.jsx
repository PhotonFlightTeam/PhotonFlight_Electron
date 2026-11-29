import { useState } from 'react';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import MemoryIcon from '@mui/icons-material/Memory';
import useStore from '../useStore';

const LABELS = {
  ready: 'PhotonCore is running',
  connecting: 'PhotonCore is starting...',
  disconnected: 'PhotonCore is stopped',
};

// Shows whether PhotonCore is running and restarts it after a failure.
export default function CoreStatus() {
  const { state, error } = useStore((store) => store.coreConnection);
  const [restarting, setRestarting] = useState(false);
  const failed = state === 'failed';
  const label = failed
    ? `PhotonCore is not running${error ? `: ${error}` : '.'} Click to restart it.`
    : LABELS[state];

  const restart = async () => {
    setRestarting(true);
    try {
      await window.electronAPI.core.restart();
    } catch (restartError) {
      // The connection status reports why
      console.error('[PhotonCore] Restart failed:', restartError);
    } finally {
      setRestarting(false);
    }
  };

  return (
    <Tooltip title={label} placement="right">
      <span className="core-status" data-state={state}>
        <IconButton aria-label={label} disabled={!failed || restarting} onClick={restart}>
          <MemoryIcon />
        </IconButton>
      </span>
    </Tooltip>
  );
}
