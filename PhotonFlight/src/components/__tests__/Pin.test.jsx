import * as THREE from 'three';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PinTool from '../Pin';
import useStore from '../../useStore';

const threeMocks = vi.hoisted(() => ({
  useThree: vi.fn(),
}));

vi.mock('@react-three/fiber', () => ({
  useThree: threeMocks.useThree,
}));

vi.mock('@react-three/drei', () => ({
  Html: ({ children, position }) => <div data-testid="pin-marker" data-position={position.toArray().join()}>{children}</div>,
}));

describe('PinTool', () => {
  let canvas;
  let intersectionSpy;

  beforeEach(() => {
    canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'clientWidth', { value: 100 });
    Object.defineProperty(canvas, 'clientHeight', { value: 100 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
    threeMocks.useThree.mockReturnValue({
      camera: new THREE.PerspectiveCamera(),
      gl: { domElement: canvas },
    });
    useStore.setState({
      positions: new Float32Array([0, 0, 0, 3, 4, 0]),
      pinpoints: null,
    });
    intersectionSpy = vi.spyOn(THREE.Raycaster.prototype, 'intersectObject');
  });

  it('adds pins at intersected points and clears them with the X key', () => {
    intersectionSpy.mockReturnValue([{ index: 1 }]);
    render(<PinTool pointsRef={{ current: {} }} activeTool="Pin" fileUrl="cloud.laz" />);

    fireEvent.click(canvas, { clientX: 50, clientY: 50 });

    expect(useStore.getState().pinpoints).toEqual([3, 4, 0]);
    expect(screen.getByTestId('pin-marker')).toBeInTheDocument();

    fireEvent.keyDown(canvas, { key: 'd' });
    expect(useStore.getState().pinpoints).toEqual([3, 4, 0]);

    fireEvent.keyDown(canvas, { key: 'x' });
    expect(useStore.getState().pinpoints).toEqual([]);
    expect(screen.queryByTestId('pin-marker')).not.toBeInTheDocument();
  });

  describe('on a Core dataset', () => {
    const source = { type: 'grpc', filePath: 'C:/scans/cloud.laz' };
    const pin = (id, x, text = '') => ({ id, dataset_id: 'ds', position: { x, y: 2000, z: 30 }, text });
    let core;

    beforeEach(() => {
      core = {
        addAnnotation: vi.fn().mockResolvedValue({ resulting_revision: '2' }),
        removeAnnotation: vi.fn().mockResolvedValue({ resulting_revision: '2' }),
      };
      window.electronAPI = { core };
      useStore.setState({
        coreDataset: { id: 'ds', revision: '1', origin: { x: 1000, y: 2000, z: 0 } },
        coreStream: { state: 'idle', error: null },
        viewCenter: [10, 20, 30], annotations: [], pinError: null,
      });
    });

    afterEach(() => {
      delete window.electronAPI;
      act(() => useStore.setState({ coreDataset: null, viewCenter: null, annotations: [], pinError: null }));
    });

    const show = () => render(<PinTool pointsRef={{ current: {} }} activeTool="Pin" fileUrl={source} />);

    it('sends the clicked point to Core in world coordinates and keeps nothing locally', async () => {
      intersectionSpy.mockReturnValue([{ index: 1 }]);
      show();
      await act(async () => { fireEvent.click(canvas, { clientX: 50, clientY: 50 }); });
      expect(core.addAnnotation).toHaveBeenCalledWith({
        datasetId: 'ds', expectedRevision: '1', position: { x: 1013, y: 2024, z: 30 }, text: '',
      });
      expect(useStore.getState().pinpoints).toBeNull();
      expect(screen.queryByTestId('pin-marker')).toBeNull();
    });

    it('draws the annotations, with their text, at viewer coordinates', () => {
      useStore.setState({ annotations: [pin('a', 1013, 'Tower'), pin('b', 1020)] });
      show();
      expect(screen.getAllByTestId('pin-marker')).toHaveLength(2);
      expect(screen.getByText('Tower')).toBeInTheDocument();
      expect(screen.getAllByTestId('pin-marker')[0]).toHaveAttribute('data-position', '3,-20,0');
    });

    it('removes every annotation with the X key, once while it is held', async () => {
      useStore.setState({ annotations: [pin('a', 1), pin('b', 2)] });
      show();
      await act(async () => {
        fireEvent.keyDown(canvas, { key: 'x' });
        fireEvent.keyDown(canvas, { key: 'x', repeat: true });
      });
      expect(core.removeAnnotation.mock.calls.map(([request]) => request.annotationId)).toEqual(['a', 'b']);
    });

    it('reports a rejected pin', async () => {
      core.addAnnotation.mockRejectedValue(new Error(
        "Error invoking remote method 'core:add-annotation': Error: 9 FAILED_PRECONDITION: Core must be ready to execute commands"));
      intersectionSpy.mockReturnValue([{ index: 1 }]);
      show();
      await act(async () => { fireEvent.click(canvas, { clientX: 50, clientY: 50 }); });
      expect(useStore.getState().pinError).toBe('Core must be ready to execute commands');
    });
  });

  it('does not add pins when the pin tool is inactive', () => {
    intersectionSpy.mockReturnValue([{ index: 0 }]);
    render(<PinTool pointsRef={{ current: {} }} activeTool="Measure" fileUrl="cloud.laz" />);

    fireEvent.click(canvas, { clientX: 50, clientY: 50 });

    expect(useStore.getState().pinpoints).toBeNull();
  });
});
