// Keep the shaders every effect shares compiled for the whole visit.
//
// Each particle burst, shockwave and luckyWord builds its own material and
// disposes it when it is done, and three.js deletes a compiled program the
// moment no live material uses it. So whenever the last burst on screen
// ended, the next one compiled the particle shader again from scratch:
// Bhangra Baraat did it at 3.5 s, compiled the shockwave's two passes there
// too, and its luckyWord at 13.8 s (Safari, measured 2026-11-26). A Mac hides
// most of that behind its shader cache; an iPad shows it as a hitch
// mid-dance. One material of each, compiled in idle time and never disposed,
// holds the programs, so every later material with the same recipe picks
// them up ready-made.
//
// The programs are keyed on the room's lights too, so an effect that adds
// lights of its own still compiles its variants (and precompiles them in
// its warm(), as discoFever does).

import * as THREE from 'three';
import type { LuckyScene } from '../core/scene';
import { particleMaterial } from '../gfx/particles';
import { precompileWith, ringMaterial } from './helpers';
import { wordMaterial } from './wordMaterial';

const keepers: THREE.Object3D[] = [];

export function keepSharedShaders(scene: LuckyScene, texture: THREE.Texture): Promise<void> {
	if (keepers.length) return Promise.resolve();
	keepers.push(
		new THREE.Points(new THREE.BufferGeometry(), particleMaterial(texture)),
		new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 8), ringMaterial(0xffffff)),
		new THREE.Points(new THREE.BufferGeometry(), wordMaterial(texture, 1))
	);
	return precompileWith(scene, keepers);
}
