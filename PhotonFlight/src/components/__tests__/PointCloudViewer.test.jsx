import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from '@loaders.gl/core';
import * as THREE from 'three';
import PointCloudViewer from '../PointCloudViewer';
import useStore from '../../useStore';

vi.mock('@loaders.gl/core', () => ({
  load: vi.fn(),
}));

vi.mock('@react-three/drei', () => ({
  Grid: () => <div data-testid="point-cloud-grid" />,
}));

// The color attribute that each rebuilt geometry was given, i.e., what the GPU draws.
let setAttribute;
const drawnColors = () => setAttribute.mock.calls.filter(([name]) => name === 'color').at(-1)?.[1];

describe('PointCloudViewer', () => {
  beforeEach(() => {
    useStore.setState({ positions: null, corePoints: null, min: [0, 1, 0], max: [1, 0, 0] });
    vi.mocked(load).mockReset();
    setAttribute = vi.spyOn(THREE.BufferGeometry.prototype, 'setAttribute');
  });

  afterEach(() => setAttribute.mockRestore());

  it('loads point positions into the store and renders the point cloud', async () => {
    const positions = new Float32Array([1, 2, 3, 4, 5, 6]);
    vi.mocked(load).mockResolvedValue({
      attributes: { POSITION: { value: positions } },
    });
    const { container } = render(
      <PointCloudViewer fileUrl="cloud.laz" active="color" pointsRef={{ current: null }} />,
    );

    await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());

    expect(load).toHaveBeenCalledWith('cloud.laz', expect.anything());
    expect(useStore.getState().positions).toBe(positions);
  });

  it('applies the height color map when height mode is selected', async () => {
    vi.mocked(load).mockResolvedValue({
      attributes: { POSITION: { value: new Float32Array([0, 0, 10, 1, 0, 20]) } },
    });

    const { container } = render(
      <PointCloudViewer fileUrl="cloud.laz" active="height" pointsRef={{ current: null }} />,
    );

    await waitFor(() => expect(drawnColors()?.array).toEqual(new Float32Array([0, 1, 0, 1, 0, 0])));
    expect(container.querySelector('pointsmaterial')).toHaveAttribute('color', '#ffffff');
  });

  it('applies the slope color map when slope mode is selected', async () => {
    vi.mocked(load).mockResolvedValue({
      attributes: { POSITION: { value: new Float32Array([0, 0, 0, 0.1, 0, 1]) } },
    });

    render(
      <PointCloudViewer fileUrl="cloud.laz" active="slope" pointsRef={{ current: null }} />,
    );

    const mappedSlope = new Float32Array([10 / 12])[0];
    await waitFor(() => {
      expect(drawnColors()?.array).toEqual(new Float32Array([
        mappedSlope, 1 - mappedSlope, 0,
        mappedSlope, 1 - mappedSlope, 0,
      ]));
    });
  });

  it("shows the file's own RGB in color mode", async () => {
    vi.mocked(load).mockResolvedValue({
      attributes: {
        POSITION: { value: new Float32Array([0, 0, 0, 1, 1, 1]) },
        COLOR_0: { value: new Uint8Array([10, 20, 30, 255, 40, 50, 60, 255]), size: 4 },
      },
    });
    const { container } = render(<PointCloudViewer fileUrl="cloud.laz" active="color" pointsRef={{ current: null }} />);

    await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
    expect([...drawnColors().array]).toEqual([10, 20, 30, 40, 50, 60]);
    expect(drawnColors().normalized).toBe(true);
    expect(container.querySelector('pointsmaterial')).toHaveAttribute('color', '#ffffff');
  });

  it('draws one flat color in color mode when the file has no RGB', async () => {
    vi.mocked(load).mockResolvedValue({ attributes: { POSITION: { value: new Float32Array([0, 0, 0]) } } });
    const { container } = render(<PointCloudViewer fileUrl="cloud.laz" active="color" pointsRef={{ current: null }} />);

    await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
    expect(drawnColors()).toBeUndefined();
    expect(container.querySelector('pointsmaterial')).not.toHaveAttribute('color', '#ffffff');
  });

  describe('PhotonCore source', () => {
    const coreSource = { type: 'grpc', filePath: 'C:/scans/cloud.laz' };
    const corePoints = (revision, values, attributes = {}) => ({
      datasetId: 'ds', revision, positions: new Float32Array(values),
      colors: null, intensities: null, classifications: null, ...attributes,
    });

    beforeEach(() => {
      useStore.setState({ coreState: 'CORE_STATE_READY' });
      window.electronAPI = {
        core: {
          loadDatasetStream: vi.fn(() => new Promise(() => {})), // still streaming
          cancelPointStream: vi.fn(() => Promise.resolve()),
        },
      };
    });

    afterEach(() => {
      delete window.electronAPI;
    });

    it('starts a Core load and shows the points once they are published', async () => {
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledWith('C:/scans/cloud.laz');
      expect(container.querySelector('points')).toBeNull();

      const points = corePoints('1', [0, 0, 0, 2, 2, 2]);
      act(() => useStore.setState({ corePoints: points }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
      expect(useStore.getState().positions).toBe(points.positions);
    });

    it('keeps the total centering shift across rebuilds of the same points', async () => {
      const source = corePoints('1', [10, 20, 30, 14, 24, 34]);
      const view = (active) => <PointCloudViewer fileUrl={coreSource} active={active} pointsRef={{ current: null }} />;
      const { rerender } = render(view('color'));
      act(() => useStore.setState({ corePoints: source }));
      await waitFor(() => expect(useStore.getState().viewCenter).toEqual([12, 22, 32]));

      rerender(view('height'));
      expect(useStore.getState().viewCenter).toEqual([12, 22, 32]);
      act(() => useStore.setState({ corePoints: corePoints('2', [0, 0, 0, 2, 2, 2]) }));
      await waitFor(() => expect(useStore.getState().viewCenter).toEqual([1, 1, 1]));
    });

    it('swaps in a restreamed revision without reloading the file', async () => {
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      act(() => useStore.setState({ corePoints: corePoints('1', [0, 0, 0, 2, 2, 2]) }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());

      const revised = corePoints('2', [0, 0, 0, 4, 4, 4]);
      act(() => useStore.setState({ corePoints: revised }));
      await waitFor(() => expect(useStore.getState().positions).toBe(revised.positions));
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledTimes(1);
    });

    it("draws Core's RGB and swaps in the colors of a restreamed revision", async () => {
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      const original = new Uint8Array([1, 2, 3, 4, 5, 6]);
      act(() => useStore.setState({ corePoints: corePoints('1', [0, 0, 0, 2, 2, 2], { colors: original }) }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
      expect(drawnColors().array).toBe(original);

      const edited = new Uint8Array([255, 0, 0, 4, 5, 6]);
      act(() => useStore.setState({ corePoints: corePoints('2', [0, 0, 0, 2, 2, 2], { colors: edited }) }));
      await waitFor(() => expect(drawnColors().array).toBe(edited));
    });

    it("colors by Core's classifications in classification mode", async () => {
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="classification" pointsRef={{ current: null }} />);
      act(() => useStore.setState({ corePoints: corePoints('1', [0, 0, 0, 2, 2, 2], {
        colors: new Uint8Array(6), classifications: new Uint8Array([2, 6]),
      }) }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
      expect([...drawnColors().array]).toEqual([166, 120, 70, 220, 80, 60]);
    });

    it('does not show the previous file\'s points while a new file loads', async () => {
      useStore.setState({ corePoints: corePoints('7', [1, 1, 1, 3, 3, 3]) });
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      await act(async () => {});
      expect(useStore.getState().corePoints).toBeNull();
      expect(container.querySelector('points')).toBeNull();
    });

    it('clears the cloud when Core goes down and reloads the same file when it is back', async () => {
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      act(() => useStore.setState({ corePoints: corePoints('3', [0, 0, 0, 2, 2, 2]) }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());

      act(() => useStore.setState({ coreState: null }));
      expect(container.querySelector('points')).toBeNull();
      expect(useStore.getState().corePoints).toBeNull();
      expect(window.electronAPI.core.cancelPointStream).toHaveBeenCalledTimes(1);
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledTimes(1);

      act(() => useStore.setState({ coreState: 'CORE_STATE_READY' }));
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledTimes(2);
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenLastCalledWith('C:/scans/cloud.laz');
      act(() => useStore.setState({ corePoints: corePoints('1', [0, 0, 0, 2, 2, 2]) }));
      await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
    });

    it('does not reload while Core only changes between its running states', () => {
      render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      act(() => useStore.setState({ coreState: 'CORE_STATE_PROCESSING' }));
      act(() => useStore.setState({ coreState: 'CORE_STATE_READY' }));
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledTimes(1);
    });

    it('loads a file imported while Core is down once, when Core is ready', () => {
      useStore.setState({ coreState: null });
      render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      expect(window.electronAPI.core.loadDatasetStream).not.toHaveBeenCalled();
      act(() => useStore.setState({ coreState: 'CORE_STATE_READY' }));
      expect(window.electronAPI.core.loadDatasetStream).toHaveBeenCalledTimes(1);
    });

    it('reports a failed reload in the store', async () => {
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      window.electronAPI.core.loadDatasetStream.mockRejectedValue(new Error(
        "Error invoking remote method 'core:load-dataset-stream': Error: 3 INVALID_ARGUMENT: File not found"));
      render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      await waitFor(() => expect(useStore.getState().pointCloudError).toBe('File not found'));
      logError.mockRestore();
    });

    it('shows a stream error when nothing has been streamed yet', async () => {
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { container } = render(<PointCloudViewer fileUrl={coreSource} active="color" pointsRef={{ current: null }} />);
      act(() => useStore.setState({ coreStream: { state: 'error', error: 'boom' } }));
      await waitFor(() => expect(logError).toHaveBeenCalledWith('Failed to stream point cloud from PhotonCore:', 'boom'));
      expect(container.querySelector('points')).toBeNull();
      logError.mockRestore();
    });
  });

  it('keeps a file that does not come from Core when Core goes down', async () => {
    useStore.setState({ coreState: 'CORE_STATE_READY' });
    vi.mocked(load).mockResolvedValue({ attributes: { POSITION: { value: new Float32Array([0, 0, 0, 1, 1, 1]) } } });
    const { container } = render(<PointCloudViewer fileUrl="cloud.laz" active="color" pointsRef={{ current: null }} />);
    await waitFor(() => expect(container.querySelector('points')).toBeInTheDocument());
    act(() => useStore.setState({ coreState: null }));
    expect(container.querySelector('points')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when no file is selected', () => {
    const { container } = render(
      <PointCloudViewer fileUrl={null} active="color" pointsRef={{ current: null }} />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(load).not.toHaveBeenCalled();
  });

  it('renders nothing and reports a parse error when loading fails', async () => {
    const error = new Error('invalid data');
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(load).mockRejectedValue(error);

    const { container } = render(
      <PointCloudViewer fileUrl="broken.laz" active="color" pointsRef={{ current: null }} />,
    );

    await waitFor(() => expect(logError).toHaveBeenCalledWith('Failed to parse LAS file:', error));
    expect(container).toBeEmptyDOMElement();
    logError.mockRestore();
  });
});
