import * as THREE from 'three';
import { tween } from '../core/anim';
import type { LuckyScene } from '../core/scene';
import type { Machine } from '../machine/machine';

/** The shockwave's material, as its keeper (sharedShaders.ts) builds it too. */
export function ringMaterial(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
	return new THREE.MeshBasicMaterial({
		color,
		transparent: true,
		opacity: 1,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		side: THREE.DoubleSide
	});
}

/** Expanding additive ring shockwave. */
export function shockwave(
	scene: THREE.Scene,
	position: THREE.Vector3,
	{ color = 0xbfe8ff, maxScale = 4, duration = 700, z = 0.3 }: { color?: THREE.ColorRepresentation; maxScale?: number; duration?: number; z?: number } = {}
) {
	const geo = new THREE.RingGeometry(0.88, 1, 64);
	const mat = ringMaterial(color);
	const ring = new THREE.Mesh(geo, mat);
	ring.position.copy(position);
	ring.position.z = z;
	scene.add(ring);
	return tween(duration, 'outCubic', (v) => {
		ring.scale.setScalar(0.3 + v * maxScale);
		mat.opacity = 0.7 * (1 - v);
	}).then(() => {
		scene.remove(ring);
		geo.dispose();
		mat.dispose();
	});
}

/** Dim the scene lights for a dramatic moment; returns a restore().
 *  As the lights fall the rim light rises (silhouette stays readable) and the
 *  vignette deepens (dark reads as graded, not just dim). */
export function dimLights(luckyScene: LuckyScene, level = 0.3, duration = 600) {
	const key0 = luckyScene.keyLight.intensity;
	const fill0 = luckyScene.fillLight.intensity;
	const env0 = luckyScene.scene.environmentIntensity;
	const rim0 = luckyScene.rimLight.intensity;
	const darkness = Math.max(0, 1 - level); // 0 = no dim, 1 = blackout
	tween(duration, 'inOutQuad', (v) => {
		luckyScene.keyLight.intensity = key0 * (1 - v * (1 - level));
		luckyScene.fillLight.intensity = fill0 * (1 - v * (1 - level));
		luckyScene.scene.environmentIntensity = env0 * (1 - v * (1 - level));
		luckyScene.rimLight.intensity = rim0 + v * darkness * 1.1;
		luckyScene.setVignetteBoost(v * darkness);
	});
	return (restoreDuration: number = 800) =>
		tween(restoreDuration, 'inOutQuad', (v) => {
			const w = level + (1 - level) * v;
			luckyScene.keyLight.intensity = key0 * w;
			luckyScene.fillLight.intensity = fill0 * w;
			luckyScene.scene.environmentIntensity = env0 * w;
			luckyScene.rimLight.intensity = rim0 + (1 - v) * darkness * 1.1;
			luckyScene.setVignetteBoost((1 - v) * darkness);
		});
}

/** Quick white-out pulse using the machine's big glow sprite. */
export async function flashPulse(machine: Machine, peak = 1, upMs = 90, downMs = 500, color: THREE.ColorRepresentation = 0xffffff): Promise<void> {
	await tween(upMs, 'outQuad', (v) => machine.setOuterGlow(v * peak, color));
	return tween(downMs, 'outQuad', (v) => machine.setOuterGlow(peak * (1 - v)));
}

/** Point on the edge of the visible area, roughly, in machine-plane space. */
export function offscreenPoint(angle: number, radius = 4.6, z = 0.35): THREE.Vector3 {
	return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, z);
}

/** Recursively dispose every geometry and material under `root` (dedup via a
 *  Set so shared resources aren't double-disposed; handles material arrays).
 *  Deliberately leaves textures alone — effects routinely reuse sprites/quilt
 *  textures from the shared ctx bundle via `.map`, and disposing a material
 *  never touches its textures anyway, so nothing shared gets clobbered. If an
 *  effect builds its own local texture (a beam gradient, a canvas texture) it
 *  still owns disposing that itself. Also skips geometry on THREE.Sprite —
 *  every Sprite instance shares one static module-level geometry, so disposing
 *  it here would break every other sprite in the app. */
export function disposeObject(root: THREE.Object3D): void {
	const disposed = new Set<THREE.BufferGeometry | THREE.Material>();
	root.traverse((o) => {
		const obj = o as THREE.Object3D & {
			geometry?: THREE.BufferGeometry;
			material?: THREE.Material | THREE.Material[];
			isSprite?: boolean;
		};
		if (obj.geometry && !obj.isSprite && !disposed.has(obj.geometry)) {
			obj.geometry.dispose();
			disposed.add(obj.geometry);
		}
		if (obj.material) {
			for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
				if (!disposed.has(m)) {
					m.dispose();
					disposed.add(m);
				}
			}
		}
	});
}

/**
 * Compile, off the press path, every shader the room will need once `guests`
 * (lights and props) join it. Program keys include the count of each light
 * type, so an effect that brings even one light recompiles the WHOLE machine
 * on its first frame: 1.5 to 1.7 s of linking on a 4x-throttled CPU (discoFever
 * and jollyRoger, profiled 2026-10-21), and the tap that lands in that frame is
 * what PostHog reports as a poor INP. Call it from warm(ctx) with objects built
 * exactly as play() builds them, then hand those same objects to play(): a
 * compiled program lives on its material, and disposing a throwaway material
 * would throw the program away with it.
 */
export async function precompileWith(scene: LuckyScene, guests: THREE.Object3D[], fog: THREE.Fog | THREE.FogExp2 | null = null): Promise<void> {
	const { renderer, camera } = scene;
	const room = scene.scene;
	const target = new THREE.WebGLRenderTarget(1, 1);
	const prevTarget = renderer.getRenderTarget();
	const prevFog = room.fog;
	const lend = () => {
		for (const g of guests) room.add(g);
		if (fog) room.fog = fog;
	};
	const reclaim = () => {
		for (const g of guests) room.remove(g);
		room.fog = prevFog;
		renderer.setRenderTarget(prevTarget);
	};
	try {
		// compiled as the frames will draw it: into the composer's linear buffer,
		// not the tone-mapped screen, or every variant is one nothing ever uses
		renderer.setRenderTarget(target);
		lend();
		// the synchronous half gathers lights and starts every compile; the
		// guests can leave before the links finish in the background
		const compiled = renderer.compile(room, camera);
		reclaim();
		await linked(renderer, compiled);
	} finally {
		reclaim();
		target.dispose();
	}
}

/**
 * Resolves once every program in `materials` has finished linking: three's
 * compileAsync wait, without its crash. compileAsync polls every material in
 * the room and calls `currentProgram.isReady()` on each, but a material that
 * is disposed while it waits (a particle burst or shockwave ending, which is
 * exactly what is on screen when warm() runs straight after an effect) has no
 * program any more, and the TypeError, thrown from a timer, reached PostHog
 * from 11 visitors in a fortnight ("Cannot read properties of undefined
 * (reading 'isReady')"). A disposed material has nothing left to wait for, so
 * here it just drops out. The wait gives up after 10 s, so a lost context
 * (whose programs never report ready) cannot keep it polling for ever.
 */
function linked(renderer: THREE.WebGLRenderer, materials: Set<THREE.Material>): Promise<void> {
	const giveUp = performance.now() + 10_000;
	return new Promise((resolve) => {
		const check = () => {
			for (const material of materials) {
				const program = (renderer.properties.get(material) as { currentProgram?: { isReady(): boolean } }).currentProgram;
				if (!program || program.isReady()) materials.delete(material);
			}
			if (materials.size === 0 || performance.now() > giveUp) resolve();
			else setTimeout(check, 10);
		};
		setTimeout(check, 10);
	});
}
