import { MapPin } from 'lucide-react';
import useStore from '../useStore';
import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import React from 'react';
import { Html } from '@react-three/drei';
import { isCoreSource } from '../coreDataset';
import { addAnnotation, removeAnnotations } from '../coreAnnotations';
import { cleanError } from '../ipcError';

// Viewer coordinates are world coordinates minus the dataset origin and the viewer's centering shift.
const toWorld = ([x, y, z], origin, [cx, cy, cz]) => ({
    x: (origin?.x ?? 0) + cx + x,
    y: (origin?.y ?? 0) + cy + y,
    z: (origin?.z ?? 0) + cz + z,
});
const toViewer = (position, origin, [cx, cy, cz]) => new THREE.Vector3(
    position.x - (origin?.x ?? 0) - cx,
    position.y - (origin?.y ?? 0) - cy,
    position.z - (origin?.z ?? 0) - cz,
);

// Core rejects edits when it's busy or the dataset moved on; say so instead of dropping the pin silently
const report = (edit) => {
    useStore.setState({ pinError: null });
    edit.catch((error) => useStore.setState({ pinError: cleanError(error) }));
};

// Pins of a Core dataset are Core's annotations. Files that Core doesn't hold
// keep their pins in the store, in viewer coordinates.
export default function PinTool({ pointsRef, activeTool, fileUrl }) {
    // Get camera and WebGL from Three.js state
    const { camera, gl } = useThree();
    const inCore = isCoreSource(fileUrl);
    const pinpoints = useStore((state) => state.pinpoints);
    const annotations = useStore((state) => state.annotations);
    const origin = useStore((state) => state.coreDataset?.origin);
    const viewCenter = useStore((state) => state.viewCenter);

    const pins = [];
    if (inCore && viewCenter) {
        for (const { id, position, text } of annotations) {
            if (position) pins.push({ id, text, position: toViewer(position, origin, viewCenter) });
        }
    } else if (!inCore && pinpoints) {
        for (let i = 0; i < pinpoints.length; i += 3) {
            pins.push({ id: i, position: new THREE.Vector3(pinpoints[i], pinpoints[i + 1], pinpoints[i + 2]) });
        }
    }

    const onClick = (event, canvas, camera) => {
        if (activeTool !== 'Pin') return; // Ensure tool is active

        // Find the mouse position relative to the canvas
        const rect = canvas.getBoundingClientRect();

        const mouse = new THREE.Vector2();
        mouse.x = ((event.clientX - rect.left) / canvas.clientWidth) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / canvas.clientHeight) * 2 + 1;

        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(mouse, camera);
        raycaster.params.Points.threshold = 0.5; // Adjust based on your point size/scene scale

        // Intersect the ray with the points in the scene
        if (!pointsRef.current) return;
        const intersects = raycaster.intersectObject(pointsRef.current);
        const points = useStore.getState().positions;
        if (intersects.length === 0 || !points) return;

        // Get index of the closest point to the mouse position
        const index = intersects[0].index * 3;
        const point = [points[index], points[index + 1], points[index + 2]];

        if (inCore) {
            if (viewCenter) report(addAnnotation(toWorld(point, origin, viewCenter)));
        } else {
            useStore.setState({ pinpoints: [...(useStore.getState().pinpoints ?? []), ...point] });
        }
    };


    const onKeyDown = (event) => {
        if (activeTool !== 'Pin') return; // Ensure tool is active
        if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') return;

        // Clear all pinpoints when 'x' is pressed
        if (event.key.toLowerCase() === 'x') {
            if (!inCore) useStore.setState({ pinpoints: [] });
            // Holding the key repeats it, and those annotations are already being removed
            else if (!event.repeat && annotations.length > 0) {
                report(removeAnnotations(annotations.map(({ id }) => id)));
            }
        }
    }

    useEffect(() => {
        // Add event listeners for click and keydown events
        const canvas = gl.domElement;
        const handleClick = (event) => onClick(event, canvas, camera);
        const handleKeyDown = (event) => onKeyDown(event);

        canvas.addEventListener('click', handleClick);
        canvas.addEventListener('keydown', handleKeyDown);

        return () => {
            canvas.removeEventListener('click', handleClick);
            canvas.removeEventListener('keydown', handleKeyDown);
        };
    }, [camera, gl, onClick]);

    return(
        <>
            {pins.map(({ id, position, text }) => (
                <React.Fragment key={id}>
                    <mesh position={position}>
                        <sphereGeometry args={[0.5, 16, 16]} />
                        <meshStandardMaterial color="red" />
                    </mesh>
                    <Html position={position} center>
                        <span className="pin-marker">
                            <MapPin color="red" size={20} />
                            {text && <span className="pin-text">{text}</span>}
                        </span>
                    </Html>
                </React.Fragment>
            ))}
        </>
    );
}