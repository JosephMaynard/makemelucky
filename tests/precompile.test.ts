import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { precompileWith } from '../src/effects/helpers';
import type { LuckyScene } from '../src/core/scene';

// A renderer just real enough for precompileWith: compile() hands back the
// room's materials, properties.get() what three keeps per material.
function stubScene(programs: Map<THREE.Material, { isReady(): boolean } | undefined>) {
	const room = new THREE.Scene();
	const renderer = {
		getRenderTarget: () => null,
		setRenderTarget: () => {},
		compile: () => new Set(programs.keys()),
		properties: { get: (m: THREE.Material) => ({ currentProgram: programs.get(m) }) }
	};
	return { scene: { renderer, camera: new THREE.PerspectiveCamera(), scene: room } as unknown as LuckyScene, room };
}

describe('precompileWith', () => {
	it('survives a material disposed while its program links (no isReady crash)', async () => {
		let ready = false;
		const linking = new THREE.MeshBasicMaterial();
		const disposed = new THREE.MeshBasicMaterial(); // three dropped its properties: no program
		const { scene, room } = stubScene(new Map([[linking, { isReady: () => ready }], [disposed, undefined]]));
		const guest = new THREE.Object3D();
		const done = precompileWith(scene, [guest]);
		expect(room.children).not.toContain(guest); // lent only for the synchronous half
		setTimeout(() => (ready = true), 30);
		await expect(done).resolves.toBeUndefined();
	});
});
