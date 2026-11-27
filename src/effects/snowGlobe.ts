// SNOW GLOBE (December): the machine becomes the tiny figure inside a snow
// globe. The quilted wall is lifted out of the machine (so it stays put while
// the machine shrinks), a lacquered base rises from below the frame, the glass
// pops in around the miniature, a glint sweeps across it, and then the whole
// globe is SHAKEN three times. The snow inside is a small CPU sim confined to
// the glass: every shake throws it into a swirling flurry (the globe's own
// acceleration, fed back as a fictitious force, so it sloshes the right way),
// and then it drifts slowly back down onto the drift at the machine's feet,
// with a little gold glitter among it for luck. Finally the globe sinks away,
// the machine grows back and the wall goes back where it was.
//
// The glass is a fresnel ShaderMaterial (rim, two specular highlights, a
// sweeping glint), not MeshPhysicalMaterial transmission, which would cost a
// full extra scene pass every frame on an iPad. Sphere and base are squashed
// in z so nothing ever reaches back through the wall at z -0.75; head on,
// nobody can tell.
//
// The set is built once (warm() builds and compiles it while the previous
// effect's quip is on screen) and kept for the visit: disposing its materials
// would throw their compiled programs away and the next globe would stall on
// its first frame. Per-play variety (base finish, snow colour) only changes
// uniforms and colours, never anything a program is keyed on.

import * as THREE from 'three';
import { tween, delay, rand, pick, lerp } from '../core/anim';
import { canvasTexture } from '../gfx/textures';
import { particleMaterial } from '../gfx/particles';
import { dimLights, precompileWith } from './helpers';
import { track } from '../services/analytics';
import type { EffectContext } from '../types';

export const sound = 'rimLight';
export const duration = 9000;

// ── Dimensions (world units, globe-local: origin at the glass's centre) ─────
const GLOBE_Y = -0.08; // world y of the glass's centre
const GLASS_R = 1.05;
const SQUASH = 0.68; // z scale of the glass, so its back stays clear of the wall
const INNER_R = 0.97; // where the snow bounces off the inside of the glass
const SHRUNK = 0.52; // the machine's scale inside the globe
const MACHINE_IN_Y = 0.06; // the tiny machine's centre, globe-local: standing in the drift
const MACHINE_REST_Y = -0.32;
const BASE_TOP = -0.88; // globe-local y where the glass meets the base
const BASE_H = 0.42;
const BASE_SQUASH = 0.7;
const DRIFT_TOP = -0.62; // the snow drift's crown
const DRIFT_EDGE = -0.8; // and its edge, where it meets the glass
const DRIFT_R = 0.64; // ellipse-normalised radius of the drift

const SNOW_MAX = 620;
const GLITTER_MAX = 200;

type SnowKind = 'white' | 'glitter' | 'iridescent';
type BaseKind = 'walnut' | 'black' | 'green';

const BASES: Record<BaseKind, { color: number; roughness: number; clearcoat: number }> = {
	walnut: { color: 0x8a5634, roughness: 0.42, clearcoat: 0.35 },
	black: { color: 0x17171c, roughness: 0.2, clearcoat: 1 },
	green: { color: 0x1d5a3c, roughness: 0.22, clearcoat: 1 }
};
const SNOW_COUNTS: Record<SnowKind, [number, number]> = {
	white: [560, 50],
	glitter: [420, 190],
	iridescent: [520, 60]
};
const GOLDS = [0xffd27a, 0xffe9ad, 0xf0b84a, 0xfff3cf];

// ── Glass ───────────────────────────────────────────────────────────────────
// Colours arrive as THREE.Color uniforms, already in the linear working space
// the composer's buffer expects, so no pow(2.2) is needed on them here.
const GLASS_VERT = /* glsl */ `
	uniform float uSquash;
	varying vec3 vNormalV;
	varying vec3 vViewV;
	varying vec3 vObj;
	void main() {
		vObj = position;
		// shaded as the round sphere it pretends to be: the squash's true
		// normals tilt sideways and the fresnel fogged the whole face.
		// modelView = R * S, so R * n = modelView * S^-1 * n.
		vNormalV = normalize(mat3(modelViewMatrix) * (normal * vec3(1.0, 1.0, 1.0 / uSquash)));
		vec4 mv = modelViewMatrix * vec4(position, 1.0);
		vViewV = -mv.xyz;
		gl_Position = projectionMatrix * mv;
	}
`;
const GLASS_FRAG = /* glsl */ `
	uniform vec3 uTint;
	uniform float uOpacity;
	uniform float uGlint;
	uniform float uSide;
	uniform float uFlip;
	varying vec3 vNormalV;
	varying vec3 vViewV;
	varying vec3 vObj;
	void main() {
		// three flips the winding for a BackSide material, so gl_FrontFacing
		// is true on the far wall too: the flip has to come from a uniform
		vec3 N = normalize(vNormalV) * uFlip;
		vec3 V = normalize(vViewV);
		float facing = clamp(dot(N, V), 0.0, 1.0);
		float fres = pow(1.0 - facing, 3.2);
		vec3 L1 = normalize(vec3(-0.55, 0.65, 0.55));
		vec3 L2 = normalize(vec3(0.75, -0.25, 0.6));
		float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 160.0) * 0.8;
		float s2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 40.0) * 0.35;
		// a window-shaped reflection: a soft vertical arc down the left side
		float arc = smoothstep(0.5, 0.62, -N.x) * smoothstep(0.85, 0.6, -N.x) * smoothstep(-0.6, 0.3, N.y) * 0.22;
		// the sweeping glint, a diagonal band across the glass
		float d = vObj.x * 0.8 + vObj.y * 0.6 - uGlint;
		float glint = exp(-d * d * 22.0) * (0.25 + fres) * 0.9;
		float light = s1 + s2 + arc + glint;
		vec3 col = uTint * fres + vec3(light);
		float a = (0.015 + fres * 0.6 + light) * uOpacity * uSide;
		gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
	}
`;

function glassMaterial(side: THREE.Side, strength: number): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		uniforms: {
			uTint: { value: new THREE.Color(0xcfe6ff) },
			uOpacity: { value: 0 },
			uGlint: { value: -2 },
			uSide: { value: strength },
			uSquash: { value: SQUASH },
			uFlip: { value: side === THREE.BackSide ? -1 : 1 }
		},
		vertexShader: GLASS_VERT,
		fragmentShader: GLASS_FRAG,
		transparent: true,
		depthWrite: false,
		side
	});
}

// ── Snow ────────────────────────────────────────────────────────────────────
// Normal blending, not additive: additive white flakes vanish against the
// gold face; these have to read as white things in front of it.
const SNOW_VERT = /* glsl */ `
	attribute float aSize;
	attribute vec3 aColor;
	varying vec3 vColor;
	uniform float uScale;
	void main() {
		vColor = aColor;
		vec4 mv = modelViewMatrix * vec4(position, 1.0);
		gl_PointSize = aSize * uScale / -mv.z;
		gl_Position = projectionMatrix * mv;
	}
`;
const SNOW_FRAG = /* glsl */ `
	uniform sampler2D uMap;
	uniform float uOpacity;
	varying vec3 vColor;
	void main() {
		float a = texture2D(uMap, gl_PointCoord).a;
		a = smoothstep(0.0, 0.55, a);
		gl_FragColor = vec4(vColor, a * uOpacity);
	}
`;

// ── Canvas art ──────────────────────────────────────────────────────────────
function plaqueTexture(): THREE.CanvasTexture {
	const W = 512;
	const H = 128;
	const cv = document.createElement('canvas');
	cv.width = W;
	cv.height = H;
	const c = cv.getContext('2d')!;
	const brass = c.createLinearGradient(0, 0, 0, H);
	brass.addColorStop(0, '#f6dc94');
	brass.addColorStop(0.45, '#d6aa52');
	brass.addColorStop(0.55, '#c4963e');
	brass.addColorStop(1, '#a87a2a');
	c.fillStyle = brass;
	c.fillRect(0, 0, W, H);
	// brushed lines
	c.globalAlpha = 0.08;
	c.fillStyle = '#fff';
	for (let i = 0; i < 90; i++) c.fillRect(0, Math.random() * H, W, 1);
	c.globalAlpha = 1;
	// bevel
	c.strokeStyle = 'rgba(255,245,210,0.8)';
	c.lineWidth = 4;
	c.strokeRect(6, 6, W - 12, H - 12);
	c.strokeStyle = 'rgba(90,60,20,0.6)';
	c.lineWidth = 2;
	c.strokeRect(14, 14, W - 28, H - 28);
	// engraved lettering: a light lower edge under dark letters reads as cut in
	c.textAlign = 'center';
	c.textBaseline = 'middle';
	c.font = "700 52px 'Roboto Slab', Georgia, serif";
	c.fillStyle = 'rgba(255,240,200,0.7)';
	c.fillText('MAKE ME LUCKY', W / 2, H / 2 + 3);
	c.fillStyle = '#4a3010';
	c.fillText('MAKE ME LUCKY', W / 2, H / 2);
	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;
}

/** Greyscale lacquered-wood grain, tinted per play by the material colour. */
function grainTexture(): THREE.CanvasTexture {
	const W = 512;
	const H = 128;
	const cv = document.createElement('canvas');
	cv.width = W;
	cv.height = H;
	const c = cv.getContext('2d')!;
	c.fillStyle = '#d8d8d8';
	c.fillRect(0, 0, W, H);
	for (let i = 0; i < 70; i++) {
		const y0 = Math.random() * H;
		const amp = rand(2, 9);
		const f = rand(0.006, 0.02);
		const ph = rand(0, 6);
		c.strokeStyle = `rgba(60,60,60,${rand(0.06, 0.22).toFixed(2)})`;
		c.lineWidth = rand(0.6, 2.4);
		c.beginPath();
		for (let x = 0; x <= W; x += 8) {
			const y = y0 + Math.sin(x * f + ph) * amp;
			if (x === 0) c.moveTo(x, y);
			else c.lineTo(x, y);
		}
		c.stroke();
	}
	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	return tex;
}

// ── The set ─────────────────────────────────────────────────────────────────
interface GlobeSet {
	root: THREE.Group; // positioned at the glass's centre; shaken as one
	glassBack: THREE.Mesh;
	glassFront: THREE.Mesh;
	glassMats: THREE.ShaderMaterial[];
	base: THREE.Group; // the rig: drum, rings and plaque
	baseMat: THREE.MeshPhysicalMaterial;
	fadeMats: (THREE.Material & { opacity: number })[];
	drift: THREE.Mesh;
	snow: THREE.Points;
	snowMat: THREE.ShaderMaterial;
	glitter: THREE.Points;
	glitterMat: THREE.ShaderMaterial;
}

let set: GlobeSet | null = null;

/** The snow drift's surface height at ellipse-normalised radius `rho`. */
const driftY = (rho: number) => DRIFT_TOP + (DRIFT_EDGE - DRIFT_TOP) * Math.min(1, (rho / DRIFT_R) ** 2);

function buildSet(ctx: EffectContext): GlobeSet {
	const root = new THREE.Group();
	root.name = 'snowGlobe';

	// glass: back faces first (dimmer), snow between, front faces over the top
	const glassGeo = new THREE.SphereGeometry(GLASS_R, 72, 48);
	const backMat = glassMaterial(THREE.BackSide, 0.45);
	const frontMat = glassMaterial(THREE.FrontSide, 1);
	const glassBack = new THREE.Mesh(glassGeo, backMat);
	const glassFront = new THREE.Mesh(glassGeo, frontMat);
	for (const g of [glassBack, glassFront]) g.scale.set(1, 1, SQUASH);
	glassBack.renderOrder = 1;
	glassFront.renderOrder = 3;
	root.add(glassBack, glassFront);

	// the snow drift at the machine's feet
	const profile = [
		new THREE.Vector2(0.56, BASE_TOP),
		new THREE.Vector2(0.67, DRIFT_EDGE - 0.02),
		new THREE.Vector2(0.62, DRIFT_EDGE + 0.04),
		new THREE.Vector2(0.48, -0.72),
		new THREE.Vector2(0.28, -0.655),
		new THREE.Vector2(0.001, DRIFT_TOP)
	];
	const driftMat = new THREE.MeshStandardMaterial({
		color: 0xf4f7ff,
		roughness: 0.88,
		metalness: 0,
		emissive: 0x6f7c90,
		emissiveIntensity: 0.35,
		side: THREE.DoubleSide,
		transparent: true,
		opacity: 0
	});
	const drift = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), driftMat);
	drift.scale.z = SQUASH;
	root.add(drift);

	// the base: a tapered lacquered drum, a collar, a plinth, gold rings and a plaque
	const base = new THREE.Group();
	base.scale.z = BASE_SQUASH;
	const grain = grainTexture();
	const baseMat = new THREE.MeshPhysicalMaterial({
		color: BASES.black.color,
		map: grain,
		roughness: 0.3,
		metalness: 0,
		clearcoat: 1,
		clearcoatRoughness: 0.12,
		transparent: true,
		opacity: 1
	});
	const goldMat = new THREE.MeshStandardMaterial({
		color: 0xe2b25a,
		metalness: 1,
		roughness: 0.24,
		emissive: 0x4a3008,
		emissiveIntensity: 0.6,
		transparent: true,
		opacity: 1
	});
	const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.96, BASE_H, 72), baseMat);
	drum.position.y = BASE_TOP - BASE_H / 2;
	const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.8, 0.07, 72), baseMat);
	collar.position.y = BASE_TOP + 0.02;
	const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.04, 0.07, 72), baseMat);
	plinth.position.y = BASE_TOP - BASE_H - 0.035;
	const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.022, 10, 96), goldMat);
	ringTop.rotation.x = Math.PI / 2;
	ringTop.position.y = BASE_TOP - 0.015;
	const ringBot = new THREE.Mesh(new THREE.TorusGeometry(0.965, 0.026, 10, 96), goldMat);
	ringBot.rotation.x = Math.PI / 2;
	ringBot.position.y = BASE_TOP - BASE_H + 0.005;
	base.add(drum, collar, plinth, ringTop, ringBot);
	// the rig carries the squashed drum and the (unsquashed) plaque together
	const baseRig = new THREE.Group();
	baseRig.add(base);
	root.add(baseRig);

	// the plaque sits on the drum's sloping front; built outside the squashed
	// group so its lettering isn't squeezed, tilted to the drum's real slope
	const plaqueMat = new THREE.MeshBasicMaterial({
		map: plaqueTexture(),
		color: new THREE.Color(0.9, 0.9, 0.9),
		transparent: true,
		opacity: 1
	});
	const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.165), plaqueMat);
	const midR = (0.8 + 0.96) / 2;
	plaque.position.set(0, BASE_TOP - BASE_H / 2, midR * BASE_SQUASH + 0.006);
	plaque.rotation.x = -Math.atan2((0.96 - 0.8) * BASE_SQUASH, BASE_H);
	baseRig.add(plaque);

	// snow and glitter
	const snowGeo = new THREE.BufferGeometry();
	snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
	snowGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SNOW_MAX), 1));
	snowGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(SNOW_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
	const snowMat = new THREE.ShaderMaterial({
		uniforms: { uMap: { value: ctx.sprites.softDot }, uScale: { value: ctx.particles.scale || 700 }, uOpacity: { value: 0 } },
		vertexShader: SNOW_VERT,
		fragmentShader: SNOW_FRAG,
		transparent: true,
		depthWrite: false
	});
	const snow = new THREE.Points(snowGeo, snowMat);
	snow.renderOrder = 2;
	snow.frustumCulled = false;
	root.add(snow);

	const glitGeo = new THREE.BufferGeometry();
	glitGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GLITTER_MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
	glitGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(GLITTER_MAX), 1));
	glitGeo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(GLITTER_MAX), 1).setUsage(THREE.DynamicDrawUsage));
	glitGeo.setAttribute('aRot', new THREE.BufferAttribute(new Float32Array(GLITTER_MAX), 1).setUsage(THREE.DynamicDrawUsage));
	glitGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(GLITTER_MAX * 3), 3));
	// the same recipe as every particle burst, so its program is already
	// compiled and kept for the visit (sharedShaders.ts)
	const glitterMat = particleMaterial(ctx.sprites.star4);
	const glitter = new THREE.Points(glitGeo, glitterMat);
	glitter.renderOrder = 2;
	glitter.frustumCulled = false;
	root.add(glitter);

	return {
		root,
		glassBack,
		glassFront,
		glassMats: [backMat, frontMat],
		base: baseRig,
		baseMat,
		fadeMats: [driftMat, baseMat, goldMat, plaqueMat],
		drift,
		snow,
		snowMat,
		glitter,
		glitterMat
	};
}

/** Build and compile the globe while the visitor is still reading the last quip. */
export function warm(ctx: EffectContext): void {
	if (set) return;
	set = buildSet(ctx);
	// parked far below the frame for the compile; play() moves it into place
	set.root.position.set(0, -20, 0);
	void precompileWith(ctx.scene, [set.root]).catch(() => { /* compiled on demand instead */ });
}

// ── The flake sim ───────────────────────────────────────────────────────────
interface Flakes {
	n: number;
	pos: Float32Array; // globe-local
	vel: Float32Array;
	mass: Float32Array; // how hard gravity pulls this one (glitter flutters)
	phase: Float32Array;
	resting: Uint8Array;
}

function makeFlakes(n: number): Flakes {
	const f: Flakes = {
		n,
		pos: new Float32Array(n * 3),
		vel: new Float32Array(n * 3),
		mass: new Float32Array(n),
		phase: new Float32Array(n),
		resting: new Uint8Array(n)
	};
	for (let i = 0; i < n; i++) {
		// settled on the drift to start with, spread by area
		const rho = Math.sqrt(Math.random()) * DRIFT_R * 0.97;
		const a = Math.random() * Math.PI * 2;
		const x = Math.cos(a) * rho;
		const z = Math.sin(a) * rho * SQUASH;
		f.pos.set([x, driftY(rho) + 0.012, z], i * 3);
		f.mass[i] = rand(0.6, 1.4);
		f.phase[i] = Math.random() * Math.PI * 2;
		f.resting[i] = 1;
	}
	return f;
}

/** Throw every flake into the air: up, round in a swirl, and against the shake. */
function kick(f: Flakes, dir: number, strength: number): void {
	for (let i = 0; i < f.n; i++) {
		const o = i * 3;
		const x = f.pos[o];
		const z = f.pos[o + 2];
		f.resting[i] = 0;
		const s = strength * rand(0.5, 1.2);
		// mostly every which way (a flurry, not a clump), a bias against the
		// shake, up off the drift, and round about the machine in a swirl
		const r = Math.hypot(x, z) || 1;
		f.vel[o] += rand(-2, 2) * s - dir * 0.4 * s + (-z / r) * 0.9 * s;
		f.vel[o + 1] += rand(0.2, 2.2) * s;
		f.vel[o + 2] += rand(-0.9, 0.9) * s + (x / r) * 0.5 * s;
	}
}

function stepFlakes(f: Flakes, dt: number, t: number, ax: number, ay: number, gravity: number, drag: number): void {
	const keep = Math.exp(-drag * dt);
	const c = INNER_R * SQUASH;
	for (let i = 0; i < f.n; i++) {
		if (f.resting[i]) continue;
		const o = i * 3;
		let vx = f.vel[o];
		let vy = f.vel[o + 1];
		let vz = f.vel[o + 2];
		// the globe's own acceleration, felt by the water as the opposite push
		vx -= ax * dt * 0.55;
		vy -= (ay + gravity * f.mass[i]) * dt;
		// a lazy side-to-side sway as each flake falls
		vx += Math.sin(t * 1.7 + f.phase[i]) * 0.22 * dt;
		vz += Math.cos(t * 1.3 + f.phase[i]) * 0.12 * dt;
		vx *= keep;
		vy *= keep;
		vz *= keep;
		let x = f.pos[o] + vx * dt;
		let y = f.pos[o + 1] + vy * dt;
		let z = f.pos[o + 2] + vz * dt;
		// the glass: project back inside the squashed sphere, losing the outward push
		const q = (x * x + y * y) / (INNER_R * INNER_R) + (z * z) / (c * c);
		if (q > 1) {
			const k = 1 / Math.sqrt(q);
			x *= k;
			y *= k;
			z *= k;
			// normal of the ellipsoid at that point
			let nx = x / (INNER_R * INNER_R);
			let ny = y / (INNER_R * INNER_R);
			let nz = z / (c * c);
			const nl = Math.hypot(nx, ny, nz) || 1;
			nx /= nl;
			ny /= nl;
			nz /= nl;
			const vn = vx * nx + vy * ny + vz * nz;
			if (vn > 0) {
				vx -= vn * nx * 1.3;
				vy -= vn * ny * 1.3;
				vz -= vn * nz * 1.3;
			}
		}
		// the drift
		const rho = Math.hypot(x, z / SQUASH);
		const floor = driftY(rho) + 0.01;
		if (y < floor) {
			y = floor;
			const speed = Math.hypot(vx, vy, vz);
			if (speed < 0.5 && Math.abs(ax) < 0.5) {
				f.resting[i] = 1;
				vx = vy = vz = 0;
			} else {
				vy = Math.abs(vy) * 0.25;
				vx *= 0.6;
				vz *= 0.6;
			}
		}
		f.pos[o] = x;
		f.pos[o + 1] = y;
		f.pos[o + 2] = z;
		f.vel[o] = vx;
		f.vel[o + 1] = vy;
		f.vel[o + 2] = vz;
	}
}

// ── Play ────────────────────────────────────────────────────────────────────
export async function play(ctx: EffectContext): Promise<void> {
	const { scene, machine, particles, sprites, audio, haptics } = ctx;
	const g = set ?? buildSet(ctx);
	set = null; // taken; put back at the end so the next globe is ready-made

	const snowKind: SnowKind = pick(['white', 'glitter', 'iridescent'] as const);
	const baseKind: BaseKind = pick(['walnut', 'black', 'green'] as const);
	track('snow_globe_shaken', { snow: snowKind, base: baseKind });

	// ---- dress this play
	const finish = BASES[baseKind];
	g.baseMat.color.set(finish.color);
	g.baseMat.roughness = finish.roughness;
	g.baseMat.clearcoat = finish.clearcoat;
	for (const m of g.glassMats) {
		m.uniforms.uOpacity.value = 0;
		m.uniforms.uGlint.value = -2;
	}
	for (const m of g.fadeMats) m.opacity = 1;
	(g.drift.material as THREE.MeshStandardMaterial).opacity = 0;
	g.snowMat.uniforms.uOpacity.value = 0;
	// Point sizes scale with the canvas height, but a portrait phone's camera
	// widens its field of view to fit the machine's width, so the same flake
	// reads chunkier there. Normalise to the landscape view (tan ≈ 0.3).
	const fovFit = Math.min(1, 0.3 / Math.tan(THREE.MathUtils.degToRad(scene.camera.fov / 2)));
	g.snowMat.uniforms.uScale.value = (particles.scale || 700) * fovFit;
	g.glitterMat.uniforms.uScale.value = (particles.scale || 700) * fovFit;

	const [nSnow, nGlit] = SNOW_COUNTS[snowKind];
	const snow = makeFlakes(nSnow);
	const glit = makeFlakes(nGlit);
	for (let i = 0; i < nGlit; i++) glit.mass[i] = rand(0.35, 0.7); // glitter flutters down slower
	const snowGeo = g.snow.geometry;
	const glitGeo = g.glitter.geometry;
	snowGeo.setDrawRange(0, nSnow);
	glitGeo.setDrawRange(0, nGlit);
	const sizeA = snowGeo.getAttribute('aSize') as THREE.BufferAttribute;
	const colA = snowGeo.getAttribute('aColor') as THREE.BufferAttribute;
	const hue = new Float32Array(nSnow);
	const tmp = new THREE.Color();
	for (let i = 0; i < nSnow; i++) {
		sizeA.setX(i, rand(0.045, 0.095));
		hue[i] = Math.random();
		if (snowKind === 'iridescent') tmp.setHSL(hue[i], 0.7, 0.86);
		else tmp.set(0xffffff);
		colA.setXYZ(i, tmp.r, tmp.g, tmp.b);
	}
	sizeA.needsUpdate = true;
	colA.needsUpdate = true;
	const gSize = glitGeo.getAttribute('aSize') as THREE.BufferAttribute;
	const gCol = glitGeo.getAttribute('aColor') as THREE.BufferAttribute;
	const gAlpha = glitGeo.getAttribute('aAlpha') as THREE.BufferAttribute;
	const gRot = glitGeo.getAttribute('aRot') as THREE.BufferAttribute;
	for (let i = 0; i < nGlit; i++) {
		gSize.setX(i, rand(0.06, 0.12));
		tmp.set(pick(GOLDS));
		gCol.setXYZ(i, tmp.r, tmp.g, tmp.b);
		gRot.setX(i, Math.random() * Math.PI);
	}
	gSize.needsUpdate = true;
	gCol.needsUpdate = true;
	let snowAlpha = 0; // shared fade for the flakes (glitter alpha is per flake)

	const writeFlakes = (t: number) => {
		const p = snowGeo.getAttribute('position') as THREE.BufferAttribute;
		(p.array as Float32Array).set(snow.pos.subarray(0, nSnow * 3));
		p.needsUpdate = true;
		if (snowKind === 'iridescent') {
			for (let i = 0; i < nSnow; i++) {
				tmp.setHSL((hue[i] + t * 0.12) % 1, 0.75, 0.84);
				colA.setXYZ(i, tmp.r, tmp.g, tmp.b);
			}
			colA.needsUpdate = true;
		}
		g.snowMat.uniforms.uOpacity.value = snowAlpha;
		const gp = glitGeo.getAttribute('position') as THREE.BufferAttribute;
		(gp.array as Float32Array).set(glit.pos.subarray(0, nGlit * 3));
		gp.needsUpdate = true;
		for (let i = 0; i < nGlit; i++) {
			// glitter catches the light as it turns: a sharp twinkle per flake
			const tw = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * 5 + glit.phase[i] * 3)), 6);
			gAlpha.setX(i, tw * snowAlpha * (glit.resting[i] ? 0.55 : 1));
			gRot.setX(i, gRot.getX(i) + (glit.resting[i] ? 0 : 0.08));
		}
		gAlpha.needsUpdate = true;
		gRot.needsUpdate = true;
	};

	// ---- the globe's motion, applied to the globe AND the tiny machine as one
	const C = new THREE.Vector3(0, GLOBE_Y, 0);
	const pivot = new THREE.Vector3(0, GLOBE_Y + BASE_TOP - BASE_H, 0); // the shake rocks on the base's foot
	const shake = { x: 0, y: 0, rot: 0 };
	const machineLocal = new THREE.Vector3(0, MACHINE_IN_Y, 0); // globe-local
	const machineRestPos = machine.group.position.clone();
	const machineRestRot = machine.group.rotation.clone();
	const machineRestScale = machine.group.scale.clone();
	let machineInGlobe = 0; // 0 = at rest, 1 = shrunk into the globe
	const rotAboutPivot = (local: THREE.Vector3, out: THREE.Vector3) => {
		// globe-local → world, through the shake's rock about the pivot
		const wx = C.x + local.x - pivot.x;
		const wy = C.y + local.y - pivot.y;
		const c = Math.cos(shake.rot);
		const s = Math.sin(shake.rot);
		return out.set(pivot.x + wx * c - wy * s + shake.x, pivot.y + wx * s + wy * c + shake.y, local.z);
	};
	const tmpV = new THREE.Vector3();
	const placeGlobe = () => {
		rotAboutPivot(tmpV.set(0, 0, 0), g.root.position);
		g.root.rotation.z = shake.rot;
		// the machine eases from its rest pose into its spot in the globe
		const inGlobe = rotAboutPivot(machineLocal, tmpV);
		machine.group.position.lerpVectors(machineRestPos, inGlobe, machineInGlobe);
		machine.group.rotation.z = lerp(machineRestRot.z, shake.rot, machineInGlobe);
		machine.group.scale.setScalar(lerp(machineRestScale.x, SHRUNK, machineInGlobe));
	};

	// ---- the sim runs for the whole effect
	let simT = 0;
	let lastVx = 0;
	let lastVy = 0;
	let lastX = 0;
	let lastY = 0;
	let gravity = 0.9;
	let drag = 2.2;
	const stopSim = scene.addUpdatable((dt) => {
		if (dt <= 0) return;
		simT += dt;
		// the globe's acceleration, from its motion this frame
		const vx = (shake.x - lastX) / dt;
		const vy = (shake.y - lastY) / dt;
		const ax = (vx - lastVx) / dt;
		const ay = (vy - lastVy) / dt;
		lastX = shake.x;
		lastY = shake.y;
		lastVx = vx;
		lastVy = vy;
		const clampA = (a: number) => Math.max(-30, Math.min(30, a));
		stepFlakes(snow, dt, simT, clampA(ax), clampA(ay), gravity, drag);
		stepFlakes(glit, dt, simT, clampA(ax), clampA(ay), gravity * 0.8, drag * 1.3);
		writeFlakes(simT);
		placeGlobe();
	});

	// ---- the room: a little dimmer, a cool moonlit key on the glass
	const restore = dimLights(scene, 0.6, 900);
	scene.fxLight.color.set(0xd6e8ff);
	scene.fxLight.position.set(-0.9, 1.4, 2.4);
	tween(900, 'inOutQuad', (v) => (scene.fxLight.intensity = v * 1.6));

	// ---- ARRIVAL: the wall stays, the machine shrinks into the globe
	const wall = machine.backdrop;
	const wallParent = wall.parent;
	const wallPos = wall.position.clone();
	const wallRot = wall.rotation.clone();
	const wallScale = wall.scale.clone();
	scene.scene.attach(wall);
	let torn = false;
	const tearDown = () => {
		if (torn) return;
		torn = true;
		stopSim();
		machine.group.position.copy(machineRestPos);
		machine.group.rotation.copy(machineRestRot);
		machine.group.scale.copy(machineRestScale);
		// put the wall back exactly, not through attach()'s float round trip
		(wallParent ?? machine.group).add(wall);
		wall.position.copy(wallPos);
		wall.rotation.copy(wallRot);
		wall.scale.copy(wallScale);
		scene.scene.remove(g.root);
		g.root.position.set(0, -20, 0);
		g.root.rotation.set(0, 0, 0);
		g.base.position.y = 0;
		set = g; // kept, compiled, for the next globe
	};
	try {
		g.root.position.copy(C);
		scene.scene.add(g.root);
		const baseFrom = -2.8; // the base starts below the frame (globe-local offset)
		g.base.position.y = baseFrom;
		audio.sfx('swoosh', { gain: 0.45, pitch: 0.7 });
		haptics.vibrate(15);
		tween(1100, 'inOutCubic', (v) => (machineInGlobe = v));
		// the machine's big additive halo, shrunk into the glass, fogs it white
		const glow0 = machine.outerGlow.material.opacity;
		tween(500, 'outQuad', (v) => machine.setOuterGlow(lerp(glow0, 0.06, v)));
		tween(1050, 'outCubic', (v) => (g.base.position.y = baseFrom * (1 - v)));
		await delay(450);
		tween(700, 'outBack', (v) => {
			const s = 1.14 - 0.14 * v;
			g.glassBack.scale.set(s, s, SQUASH); // never deeper: the wall is right behind
			g.glassFront.scale.set(s, s, SQUASH);
			for (const m of g.glassMats) m.uniforms.uOpacity.value = Math.min(1, v * 1.3);
			(g.drift.material as THREE.MeshStandardMaterial).opacity = Math.min(1, v * 1.5);
			snowAlpha = Math.min(1, v * 1.5);
		});
		await delay(700);

		// ---- the base lands: a soft wooden thunk
		audio.sfx('clack', { gain: 0.55, pitch: 0.55 });
		haptics.vibrate(30);
		scene.shake(0.12);

		// ---- the glint
		await delay(150);
		audio.sfx('chime', { gain: 0.35, pitch: 1.9 });
		await tween(650, 'inOutQuad', (v) => {
			for (const m of g.glassMats) m.uniforms.uGlint.value = -1.7 + v * 3.4;
		});
		for (const m of g.glassMats) m.uniforms.uGlint.value = -3;
		await delay(150);

		// ---- THE SHAKE: three hard shakes, each a swing out and back
		for (let k = 0; k < 3; k++) {
			const dir = k % 2 === 0 ? 1 : -1;
			const amp = 0.3 - k * 0.03;
			audio.sfx('swoosh', { gain: 0.5, pitch: 1.1 + k * 0.12 });
			haptics.vibrate([30, 20, 40]);
			scene.shake(0.32);
			kick(snow, dir, 1.0);
			kick(glit, dir, 0.9);
			await tween(460, 'linear', (_v, t) => {
				const s = Math.sin(t * Math.PI * 2);
				shake.x = dir * amp * s;
				shake.y = Math.abs(s) * 0.05;
				shake.rot = -dir * 0.14 * s;
			});
			shake.x = shake.y = shake.rot = 0;
			audio.sfx('clack', { gain: 0.4, pitch: 0.9 + k * 0.15 });
			await delay(50);
		}

		// ---- the settle: a slow fall, the snow drifting down round the machine
		gravity = 0.75;
		drag = 2.3;
		audio.sfx('chime', { gain: 0.3, pitch: 1.3 });
		const settleSparkle = particles.emitter({
			texture: sprites.star4,
			count: 40,
			emitRate: 6,
			origin: new THREE.Vector3(0, GLOBE_Y + 0.4, 0.7),
			originSpread: 0.75,
			speed: [0.02, 0.1],
			gravity: new THREE.Vector3(0, 0.05, 0),
			life: [0.6, 1.2],
			size: [0.015, 0.04],
			colors: [0xffffff, 0xdff0ff, 0xffe9ad]
		});
		await delay(3900);
		settleSparkle.stop();

		// ---- EXIT: the glass melts away first, then the base sinks and the
		// machine grows back (growing it through still-visible glass looked broken)
		audio.sfx('swoosh', { gain: 0.4, pitch: 0.6 });
		particles.burst({
			texture: sprites.star4,
			count: 46,
			origin: new THREE.Vector3(0, GLOBE_Y, 0.4),
			originSpread: 0.9,
			speed: [0.2, 0.9],
			gravity: new THREE.Vector3(0, 0.3, 0),
			life: [0.5, 1.0],
			size: [0.02, 0.06],
			colors: [0xffffff, 0xdff0ff, 0xffe9ad]
		});
		tween(900, 'inCubic', (v) => {
			g.base.position.y = baseFrom * v;
			for (const m of g.fadeMats) if (m !== g.drift.material) m.opacity = 1 - Math.max(0, v - 0.6) / 0.4;
		});
		await tween(420, 'inQuad', (v) => {
			for (const m of g.glassMats) m.uniforms.uOpacity.value = 1 - v;
			(g.drift.material as THREE.MeshStandardMaterial).opacity = 1 - v;
			snowAlpha = 1 - v;
		});
		tween(700, 'inOutQuad', (v) => machine.setOuterGlow(lerp(0.06, glow0, v)));
		await tween(1000, 'inOutCubic', (v) => (machineInGlobe = 1 - v));
	} finally {
		// ---- teardown: the machine exactly as it was, the wall back in place
		tearDown();
	}
	tween(600, 'outQuad', (v) => (scene.fxLight.intensity = 1.6 * (1 - v)));
	await restore(700);
	scene.fxLight.intensity = 0;
}
