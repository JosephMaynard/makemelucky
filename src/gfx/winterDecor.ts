// December in the lounge: snow drifting past the machine, a string of fairy
// lights swagged across the top of the frame, and a festive hat perched on the
// machine's rim. Every visit deals a different combination (which hat, what
// colour, which lights and how they twinkle, what kind of snow), so a return
// visitor finds the room dressed a little differently each time.
//
// The decor belongs to the idle room only. When an effect starts the snow and
// lights fade out and the hat hops off; they come back when it is over. Effects
// move, shrink, hide and fly through the machine, and nothing here should be
// caught up in any of that.
//
// Cost: the snow and the bulbs are one Points draw each, positions computed in
// the vertex shader from time (no CPU per flake), and the hat is a handful of
// meshes. Under reduced motion there is no snow and the lights hold still.

import * as THREE from 'three';
import { tween, rand, pick } from '../core/anim';
import { canvasTexture } from './textures';
import type { LuckyScene } from '../core/scene';
import type { Machine } from '../machine/machine';
import type { SpriteSet } from './textures';

const REST_DISTANCE = 5.35; // camera to the machine plane (scene.ts)
const LOOK_Y = -0.15; // the camera's aim (scene.ts)
const MACHINE_Y = -0.32; // machine.group's height (machine.ts)
const RIM_R = 1.37; // where a hat sits, in machine-local units

// ── What this visit gets ────────────────────────────────────────────────────

export type HatKind = 'santa' | 'bobble' | 'crown' | 'elf' | 'antlers' | 'earmuffs' | 'topHat';
export type LightsKind = 'classic' | 'warm' | 'candy' | 'icy' | 'gold';
export type TwinkleKind = 'breathe' | 'chase' | 'sparkle';
export type SnowKind = 'gentle' | 'flurry' | 'big';

export interface DecorChoice {
	hat: HatKind;
	hatColour: string;
	lights: LightsKind;
	twinkle: TwinkleKind;
	snow: SnowKind;
}

const HAT_COLOURS: Record<HatKind, readonly string[]> = {
	santa: ['red', 'red', 'green', 'gold'],
	bobble: ['red', 'green', 'navy', 'mustard', 'teal'],
	crown: ['red', 'gold', 'green', 'blue', 'purple', 'pink', 'orange'],
	elf: ['green', 'red'],
	antlers: ['tan', 'dark'],
	earmuffs: ['red', 'pink', 'teal', 'white'],
	topHat: ['black', 'green']
};

const LIGHTS: Record<LightsKind, readonly number[]> = {
	classic: [0xff3030, 0x30e050, 0x3a78ff, 0xffb020, 0xff48d0],
	warm: [0xffd090, 0xffc070, 0xffe2b0],
	candy: [0xff3030, 0xfff0dc, 0x30e050],
	icy: [0xb8e4ff, 0xffffff, 0x70c0ff],
	gold: [0xffc040, 0xff3050, 0xffe090]
};

/** Deal this visit's decor. Every hat and every colourway is equally likely. */
export function chooseDecor(): DecorChoice {
	const hat = pick(Object.keys(HAT_COLOURS) as HatKind[]);
	return {
		hat,
		hatColour: pick(HAT_COLOURS[hat]),
		lights: pick(Object.keys(LIGHTS) as LightsKind[]),
		twinkle: pick(['breathe', 'chase', 'sparkle'] as const),
		snow: pick(['gentle', 'flurry', 'big'] as const)
	};
}

// ── Small helpers ───────────────────────────────────────────────────────────

/** A dropped hat: lands, bounces twice, settles. */
function bounce(t: number): number {
	const n = 7.5625;
	const d = 2.75;
	if (t < 1 / d) return n * t * t;
	if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
	if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
	return n * (t -= 2.625 / d) * t + 0.984375;
}

/** Lumpy fur: push each vertex along its normal by a little value noise. */
function fluff<T extends THREE.BufferGeometry>(geo: T, amount: number, freq = 18): T {
	geo.computeVertexNormals();
	const pos = geo.attributes.position;
	const nrm = geo.attributes.normal;
	const p = new THREE.Vector3();
	// merge seams first so the displacement can't open cracks along them
	const key = (x: number, y: number, z: number) => `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
	const offsets = new Map<string, number>();
	for (let i = 0; i < pos.count; i++) {
		p.fromBufferAttribute(pos, i);
		const k = key(p.x, p.y, p.z);
		let d = offsets.get(k);
		if (d === undefined) {
			d =
				Math.sin(p.x * freq + 1.3) * Math.sin(p.y * freq * 1.17 + 0.4) * Math.sin(p.z * freq * 0.93 + 2.1) * 0.6 +
				Math.sin(p.x * freq * 2.3 + p.z * freq * 1.9) * 0.25 +
				(Math.random() - 0.5) * 0.3;
			offsets.set(k, d);
		}
		pos.setXYZ(i, p.x + nrm.getX(i) * d * amount, p.y + nrm.getY(i) * d * amount, p.z + nrm.getZ(i) * d * amount);
	}
	geo.computeVertexNormals();
	return geo;
}

/** Every material in the decor fades, so each is transparent from the start
 *  (toggling `transparent` later means a recompile). */
function fadeable<T extends THREE.Material>(m: T): T {
	m.transparent = true;
	return m;
}

function felt(color: number, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.MeshPhysicalMaterial {
	return fadeable(
		new THREE.MeshPhysicalMaterial({
			color,
			roughness: 0.86,
			metalness: 0,
			sheen: 1,
			sheenRoughness: 0.5,
			sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.45),
			envMapIntensity: 0.55,
			...opts
		})
	);
}

function fur(color = 0xf6f2ea): THREE.MeshStandardMaterial {
	return fadeable(new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, envMapIntensity: 0.5 }));
}

/** A knitted stripe pattern: V stitches in rows, two colours in bands. */
function knitTexture(a: string, b: string, stripes: boolean): THREE.CanvasTexture {
	const W = 256;
	const H = 256;
	const cv = document.createElement('canvas');
	cv.width = W;
	cv.height = H;
	const c = cv.getContext('2d')!;
	const rows = 16;
	const cols = 16;
	const rh = H / rows;
	const cw = W / cols;
	for (let r = 0; r < rows; r++) {
		const band = stripes ? (Math.floor(r / 3) % 2 === 0 ? a : b) : a;
		c.fillStyle = band;
		c.fillRect(0, r * rh, W, rh);
		for (let k = 0; k < cols; k++) {
			const x = k * cw;
			const y = r * rh;
			// each stitch: two little slanted loops making a V, shaded top to bottom
			for (const side of [-1, 1]) {
				const g = c.createLinearGradient(0, y, 0, y + rh);
				g.addColorStop(0, 'rgba(255,255,255,0.22)');
				g.addColorStop(1, 'rgba(0,0,0,0.32)');
				c.fillStyle = g;
				c.beginPath();
				c.ellipse(x + cw / 2 + side * cw * 0.2, y + rh / 2, cw * 0.2, rh * 0.62, side * 0.5, 0, Math.PI * 2);
				c.fill();
			}
		}
	}
	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.anisotropy = 4;
	return tex;
}

/** Tissue paper: a flat colour with crumpled creases. */
function tissueTexture(color: string): THREE.CanvasTexture {
	const S = 256;
	const cv = document.createElement('canvas');
	cv.width = S;
	cv.height = S;
	const c = cv.getContext('2d')!;
	c.fillStyle = color;
	c.fillRect(0, 0, S, S);
	for (let i = 0; i < 60; i++) {
		c.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)';
		c.lineWidth = rand(1, 3);
		c.beginPath();
		const x = rand(0, S);
		const y = rand(0, S);
		c.moveTo(x, y);
		c.lineTo(x + rand(-60, 60), y + rand(-90, 90));
		c.stroke();
	}
	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	return tex;
}

// ── The hats ────────────────────────────────────────────────────────────────
// Each builder returns a group whose origin sits on the rim with +Y pointing
// out from the machine and +Z toward the camera, about 0.45 wide at the base.

/** A tapering cone drooping over to one side: the Father Christmas hat and
 *  the elf hat are both this, at different heights and droops. */
function droopingCone(base: number, height: number, droop: number, curl: number): { geo: THREE.LatheGeometry; tip: THREE.Vector3 } {
	const pts: THREE.Vector2[] = [];
	const n = 24;
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		pts.push(new THREE.Vector2(Math.max(0.004, base * Math.pow(1 - t, 0.9) * (1 + 0.08 * Math.sin(t * Math.PI))), t * height));
	}
	const geo = new THREE.LatheGeometry(pts, 40, 0, Math.PI * 2);
	// bend: the higher up, the further it flops over towards +x and down
	const bend = (v: THREE.Vector3) => {
		const t = Math.max(0, v.y / height - 0.22) / 0.78;
		const a = droop * Math.pow(t, 1.6) + curl * Math.pow(t, 6);
		// rotate the point about a pivot on the axis at the start of the bend
		const py = height * 0.22;
		const y = v.y - py;
		const x = v.x;
		v.x = x * Math.cos(a) + y * Math.sin(a);
		v.y = py - x * Math.sin(a) + y * Math.cos(a);
		return v;
	};
	const pos = geo.attributes.position;
	const p = new THREE.Vector3();
	for (let i = 0; i < pos.count; i++) {
		bend(p.fromBufferAttribute(pos, i));
		pos.setXYZ(i, p.x, p.y, p.z);
	}
	geo.computeVertexNormals();
	return { geo, tip: bend(new THREE.Vector3(0, height, 0)) };
}

function buildSanta(colour: string): THREE.Group {
	const body = { red: 0xb8121c, green: 0x1d6b34, gold: 0xc9952e }[colour] ?? 0xb8121c;
	const g = new THREE.Group();
	const { geo, tip } = droopingCone(0.2, 0.62, 1.55, 0.3);
	const hat = new THREE.Mesh(geo, felt(body, colour === 'gold' ? { metalness: 0.45, roughness: 0.5, sheen: 0.3 } : {}));
	hat.position.y = 0.04;
	g.add(hat);
	const trim = new THREE.Mesh(fluff(new THREE.TorusGeometry(0.205, 0.062, 14, 48), 0.018, 30), fur());
	trim.rotation.x = Math.PI / 2;
	trim.position.y = 0.05;
	g.add(trim);
	const pom = new THREE.Mesh(fluff(new THREE.IcosahedronGeometry(0.075, 4), 0.016, 40), fur());
	pom.position.copy(tip).add(new THREE.Vector3(0.01, 0.04, 0));
	g.add(pom);
	return g;
}

function buildBobble(colour: string): THREE.Group {
	const ways: Record<string, [string, string, number]> = {
		red: ['#b8202a', '#f2ece0', 0xf2ece0],
		green: ['#1f6a3a', '#efe6cf', 0xefe6cf],
		navy: ['#1c2c5c', '#f2f2f2', 0xd23a3a],
		mustard: ['#c99a24', '#5a2a4a', 0x5a2a4a],
		teal: ['#1a7a7a', '#f08a6a', 0xf08a6a]
	};
	const [a, b, bob] = ways[colour] ?? ways.red;
	const g = new THREE.Group();
	// the crown of the hat: a rounded dome
	const pts: THREE.Vector2[] = [];
	for (let i = 0; i <= 20; i++) {
		const t = (i / 20) * (Math.PI / 2);
		pts.push(new THREE.Vector2(Math.max(0.003, Math.cos(t) * 0.205), 0.1 + Math.sin(t) * 0.3));
	}
	const knit = knitTexture(a, b, true);
	knit.repeat.set(7, 1);
	const domeMat = fadeable(new THREE.MeshStandardMaterial({ map: knit, bumpMap: knit, bumpScale: 2.2, roughness: 0.95, envMapIntensity: 0.45 }));
	const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), domeMat);
	g.add(dome);
	// the turned-up cuff, ribbed
	const ribTex = knitTexture(b, b, false);
	ribTex.repeat.set(14, 1);
	const cuffMat = fadeable(new THREE.MeshStandardMaterial({ map: ribTex, bumpMap: ribTex, bumpScale: 2.5, roughness: 0.95, envMapIntensity: 0.45 }));
	const cuffPts = [new THREE.Vector2(0.205, 0), new THREE.Vector2(0.232, 0.01), new THREE.Vector2(0.236, 0.07), new THREE.Vector2(0.226, 0.125), new THREE.Vector2(0.2, 0.13)];
	const cuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 48), cuffMat);
	g.add(cuff);
	const bobble = new THREE.Mesh(fluff(new THREE.IcosahedronGeometry(0.095, 4), 0.022, 34), fur(bob));
	bobble.position.y = 0.45;
	g.add(bobble);
	return g;
}

function buildCrown(colour: string): THREE.Group {
	const css = { red: '#d8283a', gold: '#e8b830', green: '#2aa04a', blue: '#2a6ad8', purple: '#8a3ad0', pink: '#f05aa0', orange: '#f07a20' }[colour] ?? '#d8283a';
	const g = new THREE.Group();
	const points = 8;
	const seg = points * 8;
	const pos: number[] = [];
	const uv: number[] = [];
	for (let i = 0; i <= seg; i++) {
		const t = i / seg;
		const a = t * Math.PI * 2;
		const tooth = 1 - Math.abs(((t * points) % 1) * 2 - 1); // 0 at valleys, 1 at the points
		const top = 0.13 + 0.1 * tooth;
		for (const [y, r] of [[0, 0.215], [top, 0.215 + top * 0.12]]) {
			pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
			uv.push(t * 4, y * 3);
		}
	}
	const idx: number[] = [];
	for (let i = 0; i < seg; i++) {
		const k = i * 2;
		idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	geo.setIndex(idx);
	geo.computeVertexNormals();
	const tex = tissueTexture(css);
	const mat = fadeable(
		new THREE.MeshStandardMaterial({
			map: tex,
			bumpMap: tex,
			bumpScale: 1.5,
			roughness: 0.8,
			side: THREE.DoubleSide,
			// tissue lets the light through: a little glow of its own colour
			emissive: new THREE.Color(css),
			emissiveIntensity: 0.18,
			envMapIntensity: 0.6
		})
	);
	g.add(new THREE.Mesh(geo, mat));
	return g;
}

function buildElf(colour: string): THREE.Group {
	const [body, stripeA] = colour === 'red' ? [0xb8121c, '#1d7a3a'] : [0x1f8a3a, '#c81e2a'];
	const g = new THREE.Group();
	const { geo, tip } = droopingCone(0.17, 0.74, 1.2, 2.6);
	const hat = new THREE.Mesh(geo, felt(body));
	hat.position.y = 0.06;
	g.add(hat);
	// a candy-striped cuff
	const cv = document.createElement('canvas');
	cv.width = 256;
	cv.height = 32;
	const c = cv.getContext('2d')!;
	for (let i = 0; i < 16; i++) {
		c.fillStyle = i % 2 ? '#f4efe4' : stripeA;
		c.beginPath();
		c.moveTo(i * 16, 0);
		c.lineTo(i * 16 + 16, 0);
		c.lineTo(i * 16 + 32, 32);
		c.lineTo(i * 16 + 16, 32);
		c.fill();
	}
	const stripeTex = canvasTexture(cv);
	stripeTex.colorSpace = THREE.SRGBColorSpace;
	stripeTex.wrapS = THREE.RepeatWrapping;
	const cuff = new THREE.Mesh(
		new THREE.LatheGeometry([new THREE.Vector2(0.17, 0), new THREE.Vector2(0.19, 0.01), new THREE.Vector2(0.19, 0.08), new THREE.Vector2(0.17, 0.09)], 48),
		fadeable(new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.8, envMapIntensity: 0.5 }))
	);
	g.add(cuff);
	const bell = new THREE.Mesh(
		new THREE.SphereGeometry(0.045, 20, 14),
		fadeable(new THREE.MeshStandardMaterial({ color: 0xf0c060, metalness: 1, roughness: 0.22, envMapIntensity: 2 }))
	);
	bell.position.copy(tip).add(new THREE.Vector3(0, 0.06 - 0.04, 0));
	g.add(bell);
	return g;
}

function buildTopHat(colour: string): THREE.Group {
	// near-black silk vanished into the dark wall: charcoal with a strong sheen
	const silk = colour === 'green' ? 0x1e4a30 : 0x2c2c36;
	const g = new THREE.Group();
	const mat = fadeable(new THREE.MeshPhysicalMaterial({ color: silk, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.18, sheen: 1, sheenColor: new THREE.Color(0x8899aa), envMapIntensity: 1.6 }));
	const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.135, 0.3, 40), mat);
	crown.position.y = 0.17;
	g.add(crown);
	const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.018, 48), mat);
	brim.position.y = 0.02;
	brim.scale.z = 0.85;
	g.add(brim);
	const band = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.14, 0.05, 40, 1, true), fadeable(new THREE.MeshStandardMaterial({ color: 0xc81e2a, roughness: 0.45, emissive: 0x3a0408 })));
	band.position.y = 0.06;
	g.add(band);
	// a sprig of holly tucked in the band
	const leaf = new THREE.Shape();
	leaf.moveTo(0, 0);
	const spikes = 4;
	for (let i = 1; i <= spikes; i++) {
		const t = i / spikes;
		leaf.lineTo(t * 0.11 - 0.013, 0.018 + Math.sin(t * Math.PI) * 0.02);
		leaf.lineTo(t * 0.11, 0.008 + Math.sin(t * Math.PI) * 0.026);
	}
	for (let i = spikes; i >= 1; i--) {
		const t = i / spikes;
		leaf.lineTo(t * 0.11 - 0.013, -0.018 - Math.sin(t * Math.PI) * 0.02);
		leaf.lineTo((t - 1 / spikes) * 0.11, -0.008 - Math.sin(t * Math.PI) * 0.026);
	}
	leaf.closePath();
	const leafGeo = new THREE.ExtrudeGeometry(leaf, { depth: 0.006, bevelEnabled: false });
	const leafMat = fadeable(new THREE.MeshStandardMaterial({ color: 0x1d5a2a, roughness: 0.3, envMapIntensity: 1.2 }));
	for (const [rz, ry] of [[0.5, 0.3], [2.3, -0.2], [1.3, 0.5]]) {
		const l = new THREE.Mesh(leafGeo, leafMat);
		l.position.set(-0.08, 0.07, 0.13);
		l.rotation.set(0, ry, rz);
		g.add(l);
	}
	const berryMat = fadeable(new THREE.MeshStandardMaterial({ color: 0xd0101c, roughness: 0.25, emissive: 0x400004 }));
	for (const [x, y] of [[-0.085, 0.075], [-0.065, 0.085], [-0.072, 0.06]]) {
		const b = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), berryMat);
		b.position.set(x, y, 0.15);
		g.add(b);
	}
	return g;
}

/** Headband pieces follow the rim itself, so these two are built in the
 *  machine's own frame (origin at its centre) rather than on a seat. */
function rimArc(radius: number, tube: number, from: number, to: number, mat: THREE.Material): THREE.Mesh {
	const arc = new THREE.TorusGeometry(radius, tube, 10, 64, to - from);
	const m = new THREE.Mesh(arc, mat);
	// a torus arc starts at local +X; turn it so it runs from `from` to `to`
	// measured clockwise from the top
	m.rotation.z = Math.PI / 2 - to;
	return m;
}

function buildAntlers(colour: string): THREE.Group {
	const g = new THREE.Group();
	const horn = fadeable(new THREE.MeshStandardMaterial({ color: colour === 'dark' ? 0x4a2e1a : 0x9a6a3c, roughness: 0.75, envMapIntensity: 0.6 }));
	const bandMat = fadeable(new THREE.MeshStandardMaterial({ color: 0x8a1018, roughness: 0.6 }));
	g.add(rimArc(RIM_R + 0.02, 0.028, -0.95, 0.95, bandMat));
	// each antler is built standing on its own seat (+y out of the rim) so
	// layout() can slide it round the band to suit the screen
	const holders: THREE.Group[] = [];
	for (const side of [-1, 1]) {
		const holder = new THREE.Group();
		const pt = (u: number, s: number) => new THREE.Vector3(side * s, u, 0);
		const beam = new THREE.CatmullRomCurve3([pt(0, 0), pt(0.18, 0.04), pt(0.36, 0.13), pt(0.5, 0.26)]);
		holder.add(new THREE.Mesh(new THREE.TubeGeometry(beam, 20, 0.04, 8), horn));
		// tines branch off the beam, inwards and up
		for (const [u, len, lean] of [[0.35, 0.16, -0.12], [0.62, 0.15, -0.05], [0.85, 0.1, 0.06]]) {
			const p0 = beam.getPoint(u);
			const tine = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(side * lean, len * 0.6, 0)), p0.clone().add(new THREE.Vector3(side * lean * 1.6, len, 0))]);
			holder.add(new THREE.Mesh(new THREE.TubeGeometry(tine, 10, 0.028, 7), horn));
		}
		const knob = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), horn);
		knob.position.copy(beam.getPoint(1));
		holder.add(knob);
		holder.userData.side = side;
		holders.push(holder);
		g.add(holder);
	}
	g.userData.layout = (shoulder: number) => {
		for (const h of holders) {
			const at = h.userData.side * THREE.MathUtils.lerp(0.36, 0.74, shoulder);
			h.position.set(Math.sin(at) * (RIM_R + 0.03), Math.cos(at) * (RIM_R + 0.03), 0);
			h.rotation.z = -at;
		}
	};
	return g;
}

function buildEarmuffs(colour: string): THREE.Group {
	const [muff, band] = ({ white: [0xf6f2ea, 0xc81e2a], red: [0xc8202c, 0xf0ece2], pink: [0xf08ab0, 0xf0ece2], teal: [0x2a9a9a, 0xf0ece2] } as Record<string, [number, number]>)[colour] ?? [0xc8202c, 0xf0ece2];
	const g = new THREE.Group();
	// the band has to stand clear of the silver rim or it simply isn't there
	const bandMat = fadeable(new THREE.MeshStandardMaterial({ color: band, roughness: 0.5, envMapIntensity: 0.8 }));
	g.add(rimArc(RIM_R + 0.075, 0.042, -0.9, 0.9, bandMat));
	for (const side of [-1, 1]) {
		const at = side * 0.9;
		const m = new THREE.Mesh(fluff(new THREE.IcosahedronGeometry(0.23, 5), 0.016, 70), fur(muff));
		m.position.set(Math.sin(at) * (RIM_R + 0.09), Math.cos(at) * (RIM_R + 0.09), 0.04);
		m.rotation.z = -at;
		m.scale.set(1, 0.6, 1);
		g.add(m);
	}
	return g;
}

const HATS: Record<HatKind, { build: (colour: string) => THREE.Group; onRim: boolean }> = {
	santa: { build: buildSanta, onRim: false },
	bobble: { build: buildBobble, onRim: false },
	crown: { build: buildCrown, onRim: false },
	elf: { build: buildElf, onRim: false },
	topHat: { build: buildTopHat, onRim: false },
	antlers: { build: buildAntlers, onRim: true },
	earmuffs: { build: buildEarmuffs, onRim: true }
};

// ── Snow ────────────────────────────────────────────────────────────────────

const SNOW: Record<SnowKind, { count: number; fall: [number, number]; size: [number, number]; crystals: number; wind: number }> = {
	gentle: { count: 460, fall: [0.18, 0.38], size: [0.018, 0.045], crystals: 0.1, wind: 0.12 },
	flurry: { count: 820, fall: [0.32, 0.7], size: [0.014, 0.04], crystals: 0.06, wind: 0.4 },
	big: { count: 240, fall: [0.13, 0.28], size: [0.04, 0.095], crystals: 0.3, wind: 0.08 }
};

function crystalTexture(): THREE.CanvasTexture {
	const S = 64;
	const cv = document.createElement('canvas');
	cv.width = cv.height = S;
	const c = cv.getContext('2d')!;
	c.translate(S / 2, S / 2);
	c.strokeStyle = '#fff';
	c.lineCap = 'round';
	c.shadowColor = 'rgba(255,255,255,0.9)';
	c.shadowBlur = 3;
	for (let i = 0; i < 6; i++) {
		c.save();
		c.rotate((i / 6) * Math.PI * 2);
		c.lineWidth = 3;
		c.beginPath();
		c.moveTo(0, 0);
		c.lineTo(0, -S * 0.44);
		c.stroke();
		c.lineWidth = 2;
		for (const [y, l] of [[0.22, 0.12], [0.33, 0.08]]) {
			for (const s of [-1, 1]) {
				c.beginPath();
				c.moveTo(0, -S * y);
				c.lineTo(s * S * l, -S * (y + l));
				c.stroke();
			}
		}
		c.restore();
	}
	return canvasTexture(cv);
}

function buildSnow(kind: SnowKind, sprites: SpriteSet): { points: THREE.Points; material: THREE.ShaderMaterial } {
	const cfg = SNOW[kind];
	const n = cfg.count;
	const pos = new Float32Array(n * 3);
	const seed = new Float32Array(n * 4);
	const size = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		// depth: some behind the machine (it hides them as they pass), most
		// between it and the camera, a few big soft ones right up close
		const r = Math.random();
		const z = r < 0.32 ? rand(-0.7, -0.08) : r < 0.84 ? rand(0.1, 1.7) : rand(1.7, 3.1);
		pos[i * 3] = 0;
		pos[i * 3 + 1] = rand(cfg.fall[0], cfg.fall[1]); // fall speed, world units a second
		pos[i * 3 + 2] = z;
		seed[i * 4] = Math.random();
		seed[i * 4 + 1] = Math.random();
		seed[i * 4 + 2] = Math.random();
		seed[i * 4 + 3] = Math.random() < cfg.crystals ? 1 : 0;
		// near flakes are out of focus: bigger and softer
		size[i] = rand(cfg.size[0], cfg.size[1]) * (z > 1.7 ? 1.6 : 1) * (seed[i * 4 + 3] ? 1.7 : 1);
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
	geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
	geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uDot: { value: sprites.softDot },
			uCrystal: { value: crystalTexture() },
			uTime: { value: 0 },
			uTanHalf: { value: 0.36 },
			uAspect: { value: 1.4 },
			uScale: { value: 800 },
			uOpacity: { value: 0 },
			uWind: { value: (Math.random() < 0.5 ? -1 : 1) * cfg.wind }
		},
		vertexShader: /* glsl */ `
			attribute vec4 aSeed;
			attribute float aSize;
			uniform float uTime;
			uniform float uTanHalf;
			uniform float uAspect;
			uniform float uScale;
			uniform float uOpacity;
			uniform float uWind;
			varying float vAlpha;
			varying float vKind;
			varying float vAngle;
			void main() {
				float z = position.z;
				float dist = ${REST_DISTANCE.toFixed(2)} - z;
				// the visible frame at this depth, with a margin so nothing pops in
				float halfH = uTanHalf * dist * 1.1 + 0.1;
				float halfW = halfH * uAspect + 0.25;
				float cy = ${LOOK_Y.toFixed(2)} * dist / ${REST_DISTANCE.toFixed(2)};
				float span = 2.0 * halfH;
				float fy = fract(aSeed.y - uTime * position.y / span);
				float y = cy - halfH + fy * span;
				float fx = fract(aSeed.x + uTime * uWind * position.y / (2.0 * halfW));
				float sway = sin(uTime * (0.5 + aSeed.z * 0.9) + aSeed.z * 6.2832) * (0.05 + 0.12 * aSeed.z);
				float x = (fx - 0.5) * 2.0 * halfW + sway;
				vec4 mv = modelViewMatrix * vec4(x, y, z, 1.0);
				gl_PointSize = aSize * uScale / -mv.z;
				gl_Position = projectionMatrix * mv;
				float edge = smoothstep(0.0, 0.05, fy) * smoothstep(1.0, 0.95, fy);
				// the big out-of-focus flakes up close are fainter
				float near = 1.0 - smoothstep(1.6, 3.0, z) * 0.5;
				vAlpha = uOpacity * edge * near;
				vKind = aSeed.w;
				vAngle = uTime * (aSeed.z - 0.5) * 1.2 + aSeed.x * 6.2832;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uDot;
			uniform sampler2D uCrystal;
			varying float vAlpha;
			varying float vKind;
			varying float vAngle;
			void main() {
				vec2 p = gl_PointCoord - 0.5;
				float s = sin(vAngle);
				float c = cos(vAngle);
				vec2 uv = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
				float a = vKind > 0.5 ? texture2D(uCrystal, uv).a : texture2D(uDot, gl_PointCoord).a;
				// a cool white, a shade under the bloom threshold
				gl_FragColor = vec4(vec3(0.78, 0.84, 0.9), a * vAlpha * 0.9);
			}
		`,
		transparent: true,
		depthWrite: false
	});
	const points = new THREE.Points(geo, material);
	points.frustumCulled = false; // positions live in the shader
	points.renderOrder = 3;
	return { points, material };
}

// ── Fairy lights ────────────────────────────────────────────────────────────

const LIGHTS_Z = -0.6; // just in front of the quilted wall (z -0.75)

interface LightString {
	group: THREE.Group;
	material: THREE.ShaderMaterial;
	wireMat: THREE.MeshStandardMaterial;
	capMat: THREE.MeshStandardMaterial;
	dispose(): void;
}

function buildLights(palette: readonly number[], twinkle: TwinkleKind, halfH: number, halfW: number, cy: number): LightString {
	const group = new THREE.Group();
	const top = cy + halfH + 0.04;
	const span = halfW + 0.15;
	const swags = Math.max(2, Math.min(5, Math.round((2 * span) / 1.55)));
	const sag = Math.min(0.62, halfH * 0.24);
	const pts: THREE.Vector3[] = [];
	for (let s = 0; s < swags; s++) {
		const x0 = -span + (2 * span * s) / swags;
		const x1 = -span + (2 * span * (s + 1)) / swags;
		const steps = 16;
		for (let k = s === 0 ? 0 : 1; k <= steps; k++) {
			const u = k / steps;
			const dip = sag * (1 - Math.pow(2 * u - 1, 2)) * (0.85 + 0.15 * Math.sin(s * 2.1));
			pts.push(new THREE.Vector3(x0 + (x1 - x0) * u, top - dip, LIGHTS_Z + Math.sin(u * Math.PI) * 0.06));
		}
	}
	const curve = new THREE.CatmullRomCurve3(pts);
	const wireMat = fadeable(new THREE.MeshStandardMaterial({ color: 0x18261a, roughness: 0.55, metalness: 0.2 }));
	group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 4, 0.007, 5), wireMat));

	const length = curve.getLength();
	const count = Math.floor(length / 0.17);
	const bulbPos = new Float32Array(count * 3);
	const bulbCol = new Float32Array(count * 3);
	const bulbPhase = new Float32Array(count);
	const bulbIdx = new Float32Array(count);
	// little glass bulbs hanging off the wire, lit from inside
	const capMat = fadeable(new THREE.MeshStandardMaterial({ color: 0x2a3a2a, roughness: 0.5 }));
	const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 8), capMat, count);
	const glassGeo = new THREE.CapsuleGeometry(0.016, 0.022, 4, 10);
	const glassMat = fadeable(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
	const glass = new THREE.InstancedMesh(glassGeo, glassMat, count);
	const m = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const c = new THREE.Color();
	for (let i = 0; i < count; i++) {
		const p = curve.getPointAt((i + 0.5) / count);
		const hang = new THREE.Vector3(Math.sin(i * 2.7) * 0.35, -1, 0.15).normalize();
		q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), hang);
		m.compose(p.clone().addScaledVector(hang, 0.014), q, new THREE.Vector3(1, 1, 1));
		caps.setMatrixAt(i, m);
		const bulb = p.clone().addScaledVector(hang, 0.045);
		m.compose(bulb, q, new THREE.Vector3(1, 1, 1));
		glass.setMatrixAt(i, m);
		bulbPos.set([bulb.x, bulb.y, bulb.z], i * 3);
		c.set(palette[i % palette.length]);
		glass.setColorAt(i, c.clone().multiplyScalar(1.4));
		bulbCol.set([c.r, c.g, c.b], i * 3);
		bulbPhase[i] = Math.random() * Math.PI * 2;
		bulbIdx[i] = i;
	}
	group.add(caps, glass);

	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.BufferAttribute(bulbPos, 3));
	geo.setAttribute('aColor', new THREE.BufferAttribute(bulbCol, 3));
	geo.setAttribute('aPhase', new THREE.BufferAttribute(bulbPhase, 1));
	geo.setAttribute('aIdx', new THREE.BufferAttribute(bulbIdx, 1));
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uTime: { value: 0 },
			uScale: { value: 800 },
			uOpacity: { value: 0 },
			uMode: { value: { breathe: 0, chase: 1, sparkle: 2 }[twinkle] },
			uStill: { value: 0 }
		},
		vertexShader: /* glsl */ `
			attribute vec3 aColor;
			attribute float aPhase;
			attribute float aIdx;
			uniform float uTime;
			uniform float uScale;
			uniform float uOpacity;
			uniform float uMode;
			uniform float uStill;
			varying vec3 vColor;
			varying float vBright;
			void main() {
				float b;
				if (uMode < 0.5) {
					b = 0.68 + 0.32 * sin(uTime * 1.3 + aPhase);
				} else if (uMode < 1.5) {
					b = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(aIdx * 0.8 - uTime * 2.6), 3.0);
				} else {
					float h = fract(sin(floor(uTime * 1.6 + aPhase * 2.0) * 12.9898 + aPhase * 78.233) * 43758.5453);
					b = 0.62 + 0.38 * step(0.72, h);
				}
				vBright = mix(b, 0.85, uStill) * uOpacity;
				vColor = aColor;
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				gl_PointSize = 0.3 * uScale / -mv.z;
				gl_Position = projectionMatrix * mv;
			}
		`,
		fragmentShader: /* glsl */ `
			varying vec3 vColor;
			varying float vBright;
			void main() {
				float d = length(gl_PointCoord - 0.5) * 2.0;
				float halo = pow(max(0.0, 1.0 - d), 2.6) * 0.75;
				float core = smoothstep(0.2, 0.05, d);
				vec3 col = vColor * halo + mix(vColor, vec3(1.0), 0.5) * core * 0.6;
				gl_FragColor = vec4(col * vBright, 1.0);
			}
		`,
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending
	});
	const glow = new THREE.Points(geo, material);
	glow.renderOrder = 2;
	group.add(glow);
	return {
		group,
		material,
		wireMat,
		capMat,
		dispose() {
			group.traverse((o) => {
				const mesh = o as THREE.Mesh;
				if (mesh.geometry) mesh.geometry.dispose();
			});
			wireMat.dispose();
			capMat.dispose();
			glassMat.dispose();
			material.dispose();
		}
	};
}

// ── The decor ───────────────────────────────────────────────────────────────

export class WinterDecor {
	choice: DecorChoice;
	scene: LuckyScene;
	machine: Machine;
	snow: { points: THREE.Points; material: THREE.ShaderMaterial } | null;
	lights: LightString | null;
	/** Positioned on the rim; `hop` inside it is what jumps about. */
	seat: THREE.Group;
	hop: THREE.Group;
	hatMats: THREE.Material[];
	shown: boolean;
	/** 0..1: how present the whole decor is (the snow and lights fade on this). */
	presence: number;
	_presenceTween: number;
	_hatTween: number;
	_side: number;
	_tilt: number;
	/** How far round the rim the hat sits on a landscape screen (radians). */
	_shoulder: number;
	_built: THREE.Group;

	constructor(scene: LuckyScene, machine: Machine, sprites: SpriteSet, choice: DecorChoice = chooseDecor()) {
		this.choice = choice;
		this.scene = scene;
		this.machine = machine;
		this.presence = 0;
		this._presenceTween = 0;
		this._hatTween = 0;
		this.shown = false;

		this.snow = scene.reducedMotion ? null : buildSnow(choice.snow, sprites);
		if (this.snow) scene.scene.add(this.snow.points);
		this.lights = null;
		this._buildLights();

		// the hat, perched off-centre at a jaunty angle (the rim-hugging ones
		// sit square on the top)
		const hat = HATS[choice.hat];
		this._side = Math.random() < 0.5 ? -1 : 1;
		// well round to the shoulder: on a desktop the screen panel covers the
		// top of the machine, and a hat hidden behind it is no hat at all
		this._shoulder = rand(0.7, 0.84);
		this._tilt = 0;
		this.seat = new THREE.Group();
		this.hop = new THREE.Group();
		this.seat.add(this.hop);
		const built = hat.build(choice.hatColour);
		if (!hat.onRim) {
			// droopy hats droop away from the side they sit on
			built.scale.set(this._side * 1.2, 1.2, 1.2);
			built.rotation.z = -this._side * 0.08;
		}
		this._built = built;
		this.hop.add(built);
		this.hatMats = [];
		built.traverse((o) => {
			const mesh = o as THREE.Mesh;
			if (!mesh.isMesh) return;
			const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
			for (const m of mats) if (!this.hatMats.includes(m)) this.hatMats.push(m);
		});
		this.seat.visible = false;
		machine.group.add(this.seat);

		this.resize();
		scene.addUpdatable((dt, t) => this._update(dt, t));
	}

	/** The visible frame at depth z (half height, half width, centre y). */
	_frame(z: number): [number, number, number] {
		const cam = this.scene.camera;
		const dist = REST_DISTANCE - z;
		const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist;
		return [halfH, halfH * cam.aspect, (LOOK_Y * dist) / REST_DISTANCE];
	}

	_buildLights(): void {
		if (this.lights) {
			this.scene.scene.remove(this.lights.group);
			this.lights.dispose();
		}
		const [halfH, halfW, cy] = this._frame(LIGHTS_Z);
		this.lights = buildLights(LIGHTS[this.choice.lights], this.choice.twinkle, halfH, halfW, cy);
		this.lights.material.uniforms.uStill.value = this.scene.reducedMotion ? 1 : 0;
		this.scene.scene.add(this.lights.group);
		this._applyPresence();
	}

	/** Call after the scene's own resize: the lights are laid out to the frame. */
	resize(): void {
		const cam = this.scene.camera;
		const px = this.scene.renderer.domElement.height;
		const scale = px / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
		if (this.snow) {
			const u = this.snow.material.uniforms;
			u.uTanHalf.value = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
			u.uAspect.value = cam.aspect;
			u.uScale.value = scale;
		}
		this._lastLayout = `${cam.fov.toFixed(2)}:${cam.aspect.toFixed(3)}`;
		this._placeHat();
		this._buildLights();
		if (this.lights) this.lights.material.uniforms.uScale.value = scale;
	}
	_lastLayout = '';

	/** On a landscape screen the screen panel covers the top of the machine,
	 *  so the hat sits well round on the shoulder. On a phone held upright the
	 *  panel is above the machine and the shoulder is the edge of the screen,
	 *  so the hat sits near the top. */
	_placeHat(): void {
		const wide = THREE.MathUtils.smoothstep(this.scene.camera.aspect, 0.7, 1.15);
		const layout = this._built.userData.layout as ((shoulder: number) => void) | undefined;
		if (layout) {
			layout(wide);
			return;
		}
		if (HATS[this.choice.hat].onRim) return;
		this._tilt = this._side * THREE.MathUtils.lerp(0.3, this._shoulder, wide);
		this.seat.position.set(Math.sin(this._tilt) * RIM_R, Math.cos(this._tilt) * RIM_R - 0.012, 0);
		this.seat.rotation.z = -this._tilt;
	}

	_applyPresence(): void {
		const p = this.presence;
		if (this.snow) this.snow.material.uniforms.uOpacity.value = p;
		if (this.lights) {
			this.lights.material.uniforms.uOpacity.value = p;
			this.lights.wireMat.opacity = p;
			this.lights.capMat.opacity = p;
			this.lights.group.traverse((o) => {
				const mesh = o as THREE.InstancedMesh;
				if (mesh.isInstancedMesh && mesh.material !== this.lights!.capMat) (mesh.material as THREE.Material).opacity = p;
			});
			this.lights.group.visible = p > 0.001;
		}
		if (this.snow) this.snow.points.visible = p > 0.001;
	}

	_update(_dt: number, t: number): void {
		if (this.snow) this.snow.material.uniforms.uTime.value = t;
		if (this.lights) this.lights.material.uniforms.uTime.value = t;
		// the scene resizes itself on window resize; follow it (and the DPR
		// governor, which changes the drawing buffer) without a listener of our own
		const cam = this.scene.camera;
		const layout = `${cam.fov.toFixed(2)}:${cam.aspect.toFixed(3)}`;
		if (layout !== this._lastLayout) this.resize();
		else if (this.lights) {
			const scale = this.scene.renderer.domElement.height / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
			if (Math.abs(this.lights.material.uniforms.uScale.value - scale) > 1) {
				this.lights.material.uniforms.uScale.value = scale;
				if (this.snow) this.snow.material.uniforms.uScale.value = scale;
			}
		}
	}

	_setHatOpacity(o: number): void {
		for (const m of this.hatMats) m.opacity = o;
	}

	_fadePresence(to: number, ms: number): Promise<void> {
		const from = this.presence;
		const id = ++this._presenceTween;
		return tween(ms, 'inOutQuad', (v) => {
			if (id !== this._presenceTween) return;
			this.presence = from + (to - from) * v;
			this._applyPresence();
		});
	}

	/** Bring everything in: the first time at boot, and after every effect. */
	async show(first = false): Promise<void> {
		if (this.shown) return;
		this.shown = true;
		const id = ++this._hatTween;
		void this._fadePresence(1, first ? 1800 : 1200);
		this.seat.visible = true;
		this.hop.rotation.set(0, 0, 0);
		if (this.scene.reducedMotion) {
			this.hop.position.set(0, 0, 0);
			await tween(500, 'linear', (v) => id === this._hatTween && this._setHatOpacity(v));
			return;
		}
		// the hat drops back on from above and settles with a bounce
		this._setHatOpacity(0);
		await tween(first ? 1000 : 760, bounce, (v, t) => {
			if (id !== this._hatTween) return;
			this.hop.position.y = (1 - v) * 0.9;
			this.hop.rotation.z = (1 - v) * 0.35 * this._side;
			this._setHatOpacity(Math.min(1, t * 5));
		});
	}

	/** Out of the way for an effect: snow and lights fade, the hat hops off. */
	async hide(): Promise<void> {
		if (!this.shown) return;
		this.shown = false;
		const id = ++this._hatTween;
		void this._fadePresence(0, 450);
		await tween(this.scene.reducedMotion ? 250 : 420, 'inQuad', (v) => {
			if (id !== this._hatTween) return;
			if (!this.scene.reducedMotion) {
				this.hop.position.y = v * 0.7;
				this.hop.rotation.z = v * 0.9 * this._side;
			}
			this._setHatOpacity(1 - v);
		});
		if (id === this._hatTween) this.seat.visible = false;
	}

	/** The button went down: the hat jumps a little. */
	jolt(): void {
		if (!this.shown || this.scene.reducedMotion) return;
		const id = ++this._hatTween;
		void tween(380, 'linear', (_v, t) => {
			if (id !== this._hatTween) return;
			this.hop.position.y = Math.sin(t * Math.PI) * 0.07;
			this.hop.rotation.z = Math.sin(t * Math.PI * 3) * 0.06 * (1 - t);
		});
	}

	/** Somebody poked the hat. Returns true if they hit it. */
	poke(ndc: THREE.Vector2): boolean {
		if (!this.shown) return false;
		const ray = new THREE.Raycaster();
		ray.setFromCamera(ndc, this.scene.camera);
		if (!ray.intersectObject(this.seat, true).length) return false;
		if (this.scene.reducedMotion) return true;
		const id = ++this._hatTween;
		void tween(700, 'linear', (_v, t) => {
			if (id !== this._hatTween) return;
			this.hop.position.y = Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.3;
			this.hop.rotation.y = Math.min(1, t * 1.6) * Math.PI * 2;
			this.hop.rotation.z = Math.sin(t * Math.PI * 4) * 0.08 * (1 - t);
		});
		return true;
	}
}
