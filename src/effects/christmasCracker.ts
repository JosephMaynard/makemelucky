// Effect: CHRISTMAS CRACKER (December only, see luck/season.ts). A foil
// cracker tumbles in and lies across the machine. Nobody is holding it: it
// strains apart on its own in three jerky tugs, the crimped necks stretching
// and a warm glow leaking through the tearing seam, then it goes BANG. The
// halves fly off in opposite directions while streamers, confetti and shreds
// of the wrapping paper spray out of the tear. A tissue-paper crown pops out
// and lands, slightly askew, on top of the machine, and the joke slip floats
// up to be read: the setup first, the punchline a beat later.
//
// The cracker is a port of the one in Magical Trails (CrackerScene.tsx, the
// same author's code): the torn seam is cut from one function so the two
// halves meet exactly until they are pulled apart. Everything here is built
// once and kept for the visit, materials included, so a second pull compiles
// nothing; warm() builds and compiles it before the first.

import * as THREE from 'three';
import { canvasTexture } from '../gfx/textures';
import { tween, delay, rand, pick, shuffle } from '../core/anim';
import { dimLights, flashPulse, shockwave, precompileWith } from './helpers';
import { track } from '../services/analytics';
import type { EffectContext } from '../types';

export const sound = 'luckySymbol';
export const duration = 10200;

// ── The jokes ────────────────────────────────────────────────────────────────
// Shipped copy: no em or en dashes. Secular, family friendly, and a fair
// share of them properly bad, because that is the tradition.
interface Joke {
	id: string;
	kind: 'groaner' | 'good';
	setup: string;
	punch: string;
}

const JOKES: readonly Joke[] = [
	{ id: 'mince-spy', kind: 'groaner', setup: 'Who hides in the bakery at Christmas?', punch: 'A mince spy.' },
	{ id: 'santa-claps', kind: 'groaner', setup: 'What do you call a man who claps at Christmas?', punch: 'Santa Claps.' },
	{ id: 'turkey-drumsticks', kind: 'groaner', setup: 'Why did the turkey join the band?', punch: 'Because it had the drumsticks.' },
	{ id: 'frostbite', kind: 'groaner', setup: 'What do you get if you cross a snowman with a vampire?', punch: 'Frostbite.' },
	{ id: 'old-snowman', kind: 'groaner', setup: 'What do you call an old snowman?', punch: 'Water.' },
	{ id: 'dropping-needles', kind: 'groaner', setup: 'Why are Christmas trees so bad at knitting?', punch: 'They keep dropping their needles.' },
	{ id: 'stamp', kind: 'groaner', setup: 'What did the stamp say to the Christmas card?', punch: "Stick with me and we'll go places." },
	{ id: 'sandy-claws', kind: 'groaner', setup: 'What do you call Santa on the beach?', punch: 'Sandy Claws.' },
	{ id: 'fleece-navidad', kind: 'groaner', setup: 'How do sheep say Merry Christmas?', punch: 'Fleece Navidad.' },
	{ id: 'holly-davidson', kind: 'groaner', setup: 'What does Santa ride on his day off?', punch: 'A Holly Davidson.' },
	{ id: 'elf-abet', kind: 'groaner', setup: 'What do elves learn at school?', punch: 'The elf-abet.' },
	{ id: 'no-eye-deer', kind: 'groaner', setup: 'What do you call a reindeer with no eyes?', punch: 'No eye deer.' },
	{ id: 'smell-carrots', kind: 'groaner', setup: 'What did one snowman say to the other?', punch: 'Can you smell carrots?' },
	{ id: 'picking-nose', kind: 'groaner', setup: 'Why was the snowman rummaging in the bag of carrots?', punch: 'He was picking his nose.' },
	{ id: 'pudding-teeth', kind: 'groaner', setup: 'What is the best thing to put into a Christmas pudding?', punch: 'Your teeth.' },
	{ id: 'santa-paws', kind: 'groaner', setup: 'Who delivers presents to cats?', punch: 'Santa Paws.' },
	{ id: 'soots-him', kind: 'groaner', setup: 'Why does Santa go down the chimney?', punch: 'Because it soots him.' },
	{ id: 'chill-out', kind: 'groaner', setup: 'What do snowmen do in the evening?', punch: 'Chill out.' },
	{ id: 'quacker', kind: 'groaner', setup: 'What do you get if you cross Santa with a duck?', punch: 'A Christmas quacker.' },
	{ id: 'wrapper', kind: 'groaner', setup: 'What do you call an elf who sings?', punch: 'A wrapper.' },
	{ id: 'nice-gnawing', kind: 'groaner', setup: 'What did the beaver say to the Christmas tree?', punch: 'Nice gnawing you.' },
	{ id: 'naughty-sprout', kind: 'groaner', setup: 'What is green and sits in the corner?', punch: 'A naughty sprout.' },
	{ id: 'good-ones-pulled', kind: 'good', setup: 'Why are cracker jokes so bad?', punch: 'All the good ones get pulled.' },
	{ id: 'elephant', kind: 'good', setup: 'I bought my friend an elephant for Christmas.', punch: "He said thanks. I said don't mention it." },
	{ id: 'anti-gravity', kind: 'good', setup: "I'm reading a book about anti-gravity.", punch: "I can't put it down." },
	{ id: 'instructions', kind: 'good', setup: 'Instructions: pull cracker.', punch: 'You have already done this. Well done.' },
	{ id: 'hat-mandatory', kind: 'good', setup: 'Please wear the paper hat.', punch: 'This is not a request.' },
	{ id: 'sprout-odds', kind: 'good', setup: 'Statistically, one person at the table likes sprouts.', punch: "Statistically, it isn't you." },
	{ id: 'subordinate-clauses', kind: 'good', setup: "What do you call Santa's little helpers?", punch: 'Subordinate Clauses.' },
	{ id: 'abdominal-snowman', kind: 'good', setup: 'What do you call a snowman with a six-pack?', punch: 'The abdominal snowman.' },
	{ id: 'chickens-day-off', kind: 'good', setup: 'Why did the turkey cross the road?', punch: "It was the chicken's day off." },
	{ id: 'light-trim', kind: 'good', setup: 'I asked the Christmas tree what it wanted.', punch: 'It said just a light trim.' },
	{ id: 'tinselitis', kind: 'good', setup: 'What do you get if you eat the Christmas decorations?', punch: 'Tinselitis.' },
	{ id: 'broken-drum', kind: 'good', setup: 'What is the best present you can get?', punch: "A broken drum. You can't beat it." },
	{ id: 'snow-use', kind: 'good', setup: "Knock knock. Who's there? Snow. Snow who?", punch: "Snow use, I've forgotten the joke." },
	{ id: 'lettuce-in', kind: 'good', setup: "Knock knock. Who's there? Lettuce. Lettuce who?", punch: "Lettuce in, it's freezing out here." },
	{ id: 'the-snap', kind: 'good', setup: 'Crackers go bang because of a strip of card called a snap.', punch: "That's it. That's the joke." },
	{ id: 'complaints', kind: 'good', setup: 'This cracker was made by a luck machine.', punch: 'Please direct all complaints to the button.' },
	{ id: 'luck-machine-hat', kind: 'good', setup: 'Why does the luck machine wear a paper hat?', punch: 'Same reason as everyone else. Peer pressure.' }
];

/** Every joke once before any repeats, for the length of a visit. */
let jokeBag: Joke[] = [];
function nextJoke(): Joke {
	if (!jokeBag.length) jokeBag = shuffle(JOKES);
	return jokeBag.pop()!;
}

// ── Colourways ───────────────────────────────────────────────────────────────
interface Colourway {
	name: string;
	primary: string;
	secondary: string;
}
const COLOURWAYS: readonly Colourway[] = [
	{ name: 'red-gold', primary: '#b3202e', secondary: '#f2c14e' },
	{ name: 'green-silver', primary: '#1d6b3c', secondary: '#e4eaee' },
	{ name: 'blue-silver', primary: '#1f4f9e', secondary: '#e8eef4' },
	{ name: 'purple-gold', primary: '#5b2a86', secondary: '#f2c14e' },
	{ name: 'gold-red', primary: '#e3b23c', secondary: '#a8131f' }
];
const CROWNS: readonly { name: string; color: number }[] = [
	{ name: 'red', color: 0xd8333a },
	{ name: 'green', color: 0x3aa35a },
	{ name: 'yellow', color: 0xf3c93a },
	{ name: 'blue', color: 0x3f7fd8 },
	{ name: 'pink', color: 0xef6fa8 },
	{ name: 'purple', color: 0x9a5ad6 },
	{ name: 'orange', color: 0xf08a2c }
];
const STREAMER_COLOURS = [0xff4d6d, 0xffd166, 0x4cc9a7, 0x5bc0eb, 0xc77dff, 0xffffff];
const CONFETTI_COLOURS = [0xe63946, 0xf2c14e, 0x2a9d8f, 0xf7f3e8, 0x8e44ad, 0x5bc0eb];

// ── Layout (local units, built standing up: +Y top half, tear at y = 0) ─────
const BODY_R = 0.2;
const BODY_HALF = 0.34;
const NECK_LEN = 0.11;
const NECK_R = 0.078;
const END_R = 0.145;
const END_LEN = 0.3;
const FRILL_LEN = 0.075;
const FRILL_R = 0.205;
const CRACKER_LEN = 2 * (BODY_HALF + NECK_LEN + END_LEN + FRILL_LEN);
const TEAR_TEETH = 11;
const TEAR_DEPTH = 0.03;
const TEAR_SEGMENTS = TEAR_TEETH * 6;
const MAX_GAP = 0.05;
const NECK_STRETCH = 0.6;

/** Height of the torn seam at angle `theta` round the tube: a triangle wave
 *  with a little deterministic raggedness, so it reads as ripped paper. */
function tearHeight(theta: number): number {
	const t = (theta / (Math.PI * 2)) * TEAR_TEETH;
	const frac = t - Math.floor(t);
	const tri = 1 - 4 * Math.abs(frac - 0.5);
	const ragged = Math.sin(theta * 7.3) * 0.25 + Math.sin(theta * 17.9) * 0.15;
	return TEAR_DEPTH * (tri + ragged * 0.6);
}

/** One half of the middle tube, from the torn seam out to y = ±BODY_HALF. */
function buildBodyHalf(direction: 1 | -1): THREE.BufferGeometry {
	const ring = TEAR_SEGMENTS + 1;
	const positions = new Float32Array(ring * 2 * 3);
	const normals = new Float32Array(ring * 2 * 3);
	const uvs = new Float32Array(ring * 2 * 2);
	for (let i = 0; i < ring; i++) {
		const theta = (i / TEAR_SEGMENTS) * Math.PI * 2;
		const x = Math.cos(theta);
		const z = Math.sin(theta);
		const yEdge = tearHeight(theta);
		const yFar = direction * BODY_HALF;
		for (let row = 0; row < 2; row++) {
			const v = i * 2 + row;
			const y = row === 0 ? yEdge : yFar;
			positions.set([x * BODY_R, y, z * BODY_R], v * 3);
			normals.set([x, 0, z], v * 3);
			uvs.set([i / TEAR_SEGMENTS, (y + BODY_HALF) / (2 * BODY_HALF)], v * 2);
		}
	}
	const index: number[] = [];
	for (let i = 0; i < TEAR_SEGMENTS; i++) {
		const a = i * 2;
		const b = a + 1;
		const c = a + 2;
		const d = a + 3;
		if (direction === 1) index.push(a, b, c, c, b, d);
		else index.push(a, c, b, c, d, b);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
	g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
	g.setIndex(index);
	return g;
}

function neckProfile(): THREE.Vector2[] {
	return [
		new THREE.Vector2(BODY_R, 0),
		new THREE.Vector2(BODY_R * 0.84, NECK_LEN * 0.16),
		new THREE.Vector2(NECK_R * 1.3, NECK_LEN * 0.34),
		new THREE.Vector2(NECK_R, NECK_LEN * 0.5),
		new THREE.Vector2(NECK_R * 1.24, NECK_LEN * 0.66),
		new THREE.Vector2(END_R * 0.9, NECK_LEN * 0.84),
		new THREE.Vector2(END_R, NECK_LEN)
	];
}

function frillProfile(): THREE.Vector2[] {
	const steps = 7;
	const points: THREE.Vector2[] = [];
	for (let i = 0; i <= steps; i++) {
		const p = i / steps;
		const ripple = Math.sin(p * Math.PI * 2.6) * 0.014;
		points.push(new THREE.Vector2(END_R + (FRILL_R - END_R) * p + ripple, FRILL_LEN * p));
	}
	return points;
}

/** Deterministic 0..1 noise, so a colourway's paper is the same every time. */
function lcg(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

function starPath(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
	c.beginPath();
	for (let i = 0; i < 10; i++) {
		const radius = i % 2 === 0 ? r : r * 0.44;
		const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
		if (i === 0) c.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
		else c.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
	}
	c.closePath();
	c.fill();
}

function snowflakePath(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
	c.beginPath();
	for (let i = 0; i < 6; i++) {
		const a = (i / 6) * Math.PI * 2;
		const dx = Math.cos(a);
		const dy = Math.sin(a);
		c.moveTo(x, y);
		c.lineTo(x + dx * r, y + dy * r);
		const bx = x + dx * r * 0.62;
		const by = y + dy * r * 0.62;
		c.moveTo(bx, by);
		c.lineTo(bx + Math.cos(a + 0.9) * r * 0.3, by + Math.sin(a + 0.9) * r * 0.3);
		c.moveTo(bx, by);
		c.lineTo(bx + Math.cos(a - 0.9) * r * 0.3, by + Math.sin(a - 0.9) * r * 0.3);
	}
	c.stroke();
}

/** Foil wrapping paper: diagonal ribbon stripes, stars and snowflakes. */
function wrapTexture(primary: string, secondary: string): THREE.CanvasTexture {
	const size = 512;
	const cv = document.createElement('canvas');
	cv.width = cv.height = size;
	const c = cv.getContext('2d')!;
	c.fillStyle = primary;
	c.fillRect(0, 0, size, size);
	const shade = c.createLinearGradient(0, 0, 0, size);
	shade.addColorStop(0, 'rgba(0,0,0,0.28)');
	shade.addColorStop(0.5, 'rgba(255,255,255,0.1)');
	shade.addColorStop(1, 'rgba(0,0,0,0.28)');
	c.fillStyle = shade;
	c.fillRect(0, 0, size, size);
	c.save();
	c.globalAlpha = 0.18;
	c.strokeStyle = secondary;
	c.lineWidth = 9;
	for (let x = -size; x < size * 2; x += 64) {
		c.beginPath();
		c.moveTo(x, 0);
		c.lineTo(x + size, size);
		c.stroke();
	}
	c.restore();
	const rnd = lcg(0x5eed);
	c.fillStyle = secondary;
	c.strokeStyle = secondary;
	c.lineWidth = 3;
	const cell = size / 4;
	for (let gx = 0; gx < 4; gx++) {
		for (let gy = 0; gy < 4; gy++) {
			const x = (gx + 0.25 + rnd() * 0.5) * cell;
			const y = (gy + 0.25 + rnd() * 0.5) * cell;
			if ((gx + gy) % 2 === 0) {
				c.globalAlpha = 0.85;
				starPath(c, x, y, cell * 0.17);
			} else {
				c.globalAlpha = 0.6;
				snowflakePath(c, x, y, cell * 0.17);
			}
		}
	}
	c.globalAlpha = 1;
	const tex = canvasTexture(cv);
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(3, 1);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;
}

/** Tissue paper: greyscale creases, tinted by the crown's material colour. */
function tissueTexture(): THREE.CanvasTexture {
	const W = 256;
	const H = 64;
	const cv = document.createElement('canvas');
	cv.width = W;
	cv.height = H;
	const c = cv.getContext('2d')!;
	c.fillStyle = '#e6e6e6';
	c.fillRect(0, 0, W, H);
	const rnd = lcg(0xc0ffee);
	for (let i = 0; i < 70; i++) {
		const x = rnd() * W;
		const w = 1 + rnd() * 4;
		c.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.25 + rnd() * 0.4})` : `rgba(0,0,0,${0.08 + rnd() * 0.16})`;
		c.beginPath();
		c.moveTo(x, 0);
		c.lineTo(x + w, 0);
		c.lineTo(x + w + (rnd() - 0.5) * 18, H);
		c.lineTo(x + (rnd() - 0.5) * 18, H);
		c.fill();
	}
	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = THREE.RepeatWrapping;
	return tex;
}

/** A zigzag paper crown: a band with TEETH points, open at both ends. */
function crownGeometry(radius: number, band: number, tooth: number, teeth = 7): THREE.BufferGeometry {
	const sub = 3; // vertices along each half-tooth edge, so the band stays round
	const N = teeth * 2 * sub;
	const pos: number[] = [];
	const nor: number[] = [];
	const uv: number[] = [];
	for (let i = 0; i <= N; i++) {
		const a = (i / N) * Math.PI * 2;
		const phase = (i / sub) % 2; // 0 at a peak, 1 at a valley
		const up = 1 - Math.min(phase, 2 - phase);
		const top = band + tooth * up;
		const x = Math.sin(a) * radius;
		const z = Math.cos(a) * radius;
		pos.push(x, 0, z, x, top, z);
		nor.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 0, Math.cos(a));
		uv.push((i / N) * 4, 0, (i / N) * 4, top / (band + tooth));
	}
	const idx: number[] = [];
	for (let i = 0; i < N; i++) {
		const a = i * 2;
		idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	g.setIndex(idx);
	return g;
}

// ── The slip ────────────────────────────────────────────────────────────────
const SLIP_W = 2.4;
const SLIP_H = 0.98;
const SLIP_PX_W = 1024;
const SLIP_PX_H = 418;

/** Break `text` into at most two lines at the word that evens them out. */
function fitLines(c: CanvasRenderingContext2D, text: string, maxW: number, font: (px: number) => void, size: number, min: number): { lines: string[]; size: number } {
	font(size);
	if (c.measureText(text).width <= maxW) return { lines: [text], size };
	const words = text.split(' ');
	let lines = [text];
	let best = Infinity;
	for (let i = 1; i < words.length; i++) {
		const a = words.slice(0, i).join(' ');
		const b = words.slice(i).join(' ');
		const worst = Math.max(c.measureText(a).width, c.measureText(b).width);
		if (worst < best) {
			best = worst;
			lines = [a, b];
		}
	}
	while (best > maxW && size > min) {
		font(--size);
		best = Math.max(...lines.map((l) => c.measureText(l).width));
	}
	return { lines, size };
}

/** White cracker-slip paper with the setup, and the punchline when `punch`. */
function slipTexture(joke: Joke, punch: boolean, primary: string): THREE.CanvasTexture {
	const W = SLIP_PX_W;
	const H = SLIP_PX_H;
	const cv = document.createElement('canvas');
	cv.width = W;
	cv.height = H;
	const c = cv.getContext('2d')!;
	const paper = c.createLinearGradient(0, 0, 0, H);
	paper.addColorStop(0, '#fdfbf3');
	paper.addColorStop(1, '#f1ecdc');
	c.fillStyle = paper;
	c.fillRect(0, 0, W, H);
	// the fibres and the fold creases of a slip that has been rolled up in a tube
	const rnd = lcg(joke.id.length * 7919);
	c.fillStyle = 'rgba(140,120,80,0.05)';
	for (let i = 0; i < 240; i++) c.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 22, 1);
	for (const fx of [W * 0.25, W * 0.5, W * 0.75]) {
		const g = c.createLinearGradient(fx - 10, 0, fx + 10, 0);
		g.addColorStop(0, 'rgba(0,0,0,0)');
		g.addColorStop(0.5, 'rgba(90,70,40,0.07)');
		g.addColorStop(1, 'rgba(0,0,0,0)');
		c.fillStyle = g;
		c.fillRect(fx - 10, 0, 20, H);
	}
	c.strokeStyle = primary;
	c.globalAlpha = 0.6;
	c.lineWidth = 3;
	c.strokeRect(16, 14, W - 32, H - 28);
	c.globalAlpha = 1;

	c.textAlign = 'center';
	c.textBaseline = 'middle';
	c.fillStyle = primary;
	c.font = "bold 24px Georgia, 'Times New Roman', serif";
	c.fillText('A   G E N U I N E   C R A C K E R   J O K E', W / 2, 50);

	const maxW = W - 120;
	const setupFont = (px: number) => (c.font = `${px}px Georgia, 'Times New Roman', serif`);
	const setup = fitLines(c, joke.setup, maxW, setupFont, 62, 40);
	setupFont(setup.size);
	c.fillStyle = '#2b2318';
	const setupH = setup.size * 1.2;
	const setupTop = 150 - ((setup.lines.length - 1) * setupH) / 2;
	setup.lines.forEach((l, i) => c.fillText(l, W / 2, setupTop + i * setupH));

	if (punch) {
		const punchFont = (px: number) => (c.font = `bold italic ${px}px Georgia, 'Times New Roman', serif`);
		const p = fitLines(c, joke.punch, maxW, punchFont, 72, 44);
		punchFont(p.size);
		c.fillStyle = '#9e1b24';
		const pH = p.size * 1.18;
		const pTop = 304 - ((p.lines.length - 1) * pH) / 2;
		p.lines.forEach((l, i) => c.fillText(l, W / 2, pTop + i * pH));
	} else {
		c.fillStyle = 'rgba(43,35,24,0.35)';
		c.font = "bold 60px Georgia, 'Times New Roman', serif";
		c.fillText('.  .  .', W / 2, 296);
	}

	const tex = canvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;
}

// ── The kit, built once and kept ─────────────────────────────────────────────
interface Half {
	group: THREE.Group;
	neck: THREE.Mesh;
	end: THREE.Group;
}

interface Burst {
	mesh: THREE.InstancedMesh;
	pos: Float32Array;
	vel: Float32Array;
	seed: Float32Array;
	gravity: number;
	drag: number;
	size: number;
	stretch: boolean;
}

interface Kit {
	root: THREE.Group; // world position + scale
	tumble: THREE.Group; // the in-flight spin and the strain shiver
	body: THREE.Group; // lays the standing cracker on its side
	top: Half;
	bottom: Half;
	wrap: THREE.MeshPhysicalMaterial;
	gold: THREE.MeshStandardMaterial;
	glow: THREE.Sprite;
	glowMat: THREE.SpriteMaterial;
	flash: THREE.Sprite;
	flashMat: THREE.SpriteMaterial;
	wraps: Map<string, THREE.CanvasTexture>;
	crown: THREE.Group;
	crownMesh: THREE.Mesh;
	crownMat: THREE.MeshStandardMaterial;
	slip: THREE.Mesh;
	slipGeo: THREE.PlaneGeometry;
	slipFlat: Float32Array;
	slipMat: THREE.MeshBasicMaterial;
	blank: THREE.CanvasTexture;
	streamers: Burst;
	confetti: Burst;
	shreds: Burst;
}

let kit: Kit | null = null;
let staged: Colourway | null = null;

function makeHalf(direction: 1 | -1, geo: Record<string, THREE.BufferGeometry>, wrap: THREE.Material, gold: THREE.Material, card: THREE.Material): Half {
	const top = direction === 1;
	const group = new THREE.Group();
	group.add(new THREE.Mesh(top ? geo.bodyTop : geo.bodyBottom, wrap));
	group.add(new THREE.Mesh(top ? geo.cardTop : geo.cardBottom, card));
	const neck = new THREE.Mesh(top ? geo.neckTop : geo.neckBottom, wrap);
	neck.position.y = direction * BODY_HALF;
	group.add(neck);
	const end = new THREE.Group();
	end.position.y = direction * (BODY_HALF + NECK_LEN);
	const ribbon = new THREE.Mesh(geo.ribbon, gold);
	ribbon.position.y = -direction * NECK_LEN * 0.45;
	const endTube = new THREE.Mesh(geo.end, wrap);
	endTube.position.y = (direction * END_LEN) / 2;
	const frill = new THREE.Mesh(top ? geo.frillTop : geo.frillBottom, wrap);
	frill.position.y = direction * END_LEN;
	end.add(ribbon, endTube, frill);
	group.add(end);
	return { group, neck, end };
}

function makeBurst(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, colours: readonly number[], opts: { gravity: number; drag: number; size: number; stretch: boolean }): Burst {
	const mesh = new THREE.InstancedMesh(geometry, material, count);
	mesh.frustumCulled = false;
	mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	const col = new THREE.Color();
	for (let i = 0; i < count; i++) {
		mesh.setColorAt(i, col.set(colours[i % colours.length]));
		mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
	}
	mesh.renderOrder = 6;
	return { mesh, pos: new Float32Array(count * 3), vel: new Float32Array(count * 3), seed: new Float32Array(count), ...opts };
}

function getKit(softDot: THREE.Texture): Kit {
	if (kit) return kit;
	const flip = (g: THREE.BufferGeometry) => g.clone().rotateX(Math.PI);
	const cardLen = BODY_HALF - TEAR_DEPTH - 0.012;
	const cardTop = new THREE.CylinderGeometry(BODY_R * 0.93, BODY_R * 0.93, cardLen, 32, 1, true).translate(0, BODY_HALF - cardLen / 2, 0);
	const neckTop = new THREE.LatheGeometry(neckProfile(), 40);
	const frillTop = new THREE.LatheGeometry(frillProfile(), 22);
	const geo = {
		bodyTop: buildBodyHalf(1),
		bodyBottom: buildBodyHalf(-1),
		cardTop,
		cardBottom: flip(cardTop),
		neckTop,
		neckBottom: flip(neckTop),
		end: new THREE.CylinderGeometry(END_R, END_R, END_LEN, 40),
		frillTop,
		frillBottom: flip(frillTop),
		ribbon: new THREE.TorusGeometry(NECK_R * 1.15, 0.016, 10, 32).rotateX(Math.PI / 2)
	};
	const first = COLOURWAYS[0];
	const wraps = new Map<string, THREE.CanvasTexture>();
	wraps.set(first.name, wrapTexture(first.primary, first.secondary));
	const wrap = new THREE.MeshPhysicalMaterial({
		map: wraps.get(first.name)!,
		metalness: 0.3,
		roughness: 0.28,
		clearcoat: 1,
		clearcoatRoughness: 0.14,
		envMapIntensity: 1.1,
		side: THREE.DoubleSide
	});
	const gold = new THREE.MeshStandardMaterial({ color: first.secondary, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.2 });
	const card = new THREE.MeshStandardMaterial({ color: 0xc8a273, roughness: 0.92, side: THREE.DoubleSide, emissive: 0xff9a3c, emissiveIntensity: 0 });

	const top = makeHalf(1, geo, wrap, gold, card);
	const bottom = makeHalf(-1, geo, wrap, gold, card);
	const body = new THREE.Group();
	body.rotation.z = -Math.PI / 2; // the top half points right
	body.add(top.group, bottom.group);
	const tumble = new THREE.Group();
	tumble.add(body);
	const root = new THREE.Group();
	root.add(tumble);

	// the glow that leaks through the tearing seam, and the bang's flash
	const glowMat = new THREE.SpriteMaterial({ map: softDot, color: 0xffb860, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
	const glow = new THREE.Sprite(glowMat);
	glow.renderOrder = 7;
	root.add(glow);
	const flashMat = new THREE.SpriteMaterial({ map: softDot, color: 0xfff0d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
	const flash = new THREE.Sprite(flashMat);
	flash.renderOrder = 9;
	flash.visible = false;

	// the paper crown
	// a touch of its own colour as emissive: tissue glows when light comes
	// through it, and the room is dimmed while the crown is on
	const crownMat = new THREE.MeshStandardMaterial({ color: CROWNS[0].color, emissive: CROWNS[0].color, emissiveIntensity: 0.32, map: tissueTexture(), roughness: 0.82, metalness: 0, side: THREE.DoubleSide, transparent: true, opacity: 1 });
	const crownMesh = new THREE.Mesh(crownGeometry(0.3, 0.1, 0.13), crownMat);
	const crown = new THREE.Group();
	crown.add(crownMesh);
	crown.visible = false;

	// the slip
	const slipGeo = new THREE.PlaneGeometry(SLIP_W, SLIP_H, 32, 2);
	const slipFlat = Float32Array.from(slipGeo.attributes.position.array as Float32Array);
	const blankCv = document.createElement('canvas');
	blankCv.width = blankCv.height = 4;
	const bc = blankCv.getContext('2d')!;
	bc.fillStyle = '#fbf8ee';
	bc.fillRect(0, 0, 4, 4);
	const blank = canvasTexture(blankCv);
	blank.colorSpace = THREE.SRGBColorSpace;
	// Unlit, like the fortune slip: lit paper sulks grey or blooms, and 0.88
	// keeps the white under the bloom threshold so the print stays crisp.
	// It also ignores depth: the confetti falls past it towards the camera,
	// and a joke you can't read through the confetti is no joke at all.
	const slipMat = new THREE.MeshBasicMaterial({ map: blank, color: new THREE.Color(0.88, 0.88, 0.88), side: THREE.DoubleSide, transparent: true, opacity: 1, depthTest: false, depthWrite: false });
	const slip = new THREE.Mesh(slipGeo, slipMat);
	slip.renderOrder = 8;
	slip.visible = false;

	// the burst: one material, three shapes
	const paper = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide, envMapIntensity: 1.2 });
	const streamers = makeBurst(new THREE.BoxGeometry(0.22, 1, 0.05), paper, 110, STREAMER_COLOURS, { gravity: 3.2, drag: 0.9, size: 0.026, stretch: true });
	const confetti = makeBurst(new THREE.PlaneGeometry(1, 0.62), paper, 150, CONFETTI_COLOURS, { gravity: 2.4, drag: 1.4, size: 0.055, stretch: false });
	const shreds = makeBurst(new THREE.PlaneGeometry(1, 0.7), paper, 60, [0xb3202e, 0xf2c14e], { gravity: 3.6, drag: 1.0, size: 0.075, stretch: false });

	kit = { root, tumble, body, top, bottom, wrap, gold, glow, glowMat, flash, flashMat, wraps, crown, crownMesh, crownMat, slip, slipGeo, slipFlat, slipMat, blank, streamers, confetti, shreds };
	return kit;
}

/** Dress the cracker in a colourway (textures are made once per colourway). */
function dress(k: Kit, cw: Colourway): void {
	let tex = k.wraps.get(cw.name);
	if (!tex) {
		tex = wrapTexture(cw.primary, cw.secondary);
		k.wraps.set(cw.name, tex);
	}
	k.wrap.map = tex; // same map slot, so no recompile
	k.gold.color.set(cw.secondary);
	const shredCol = new THREE.Color();
	for (let i = 0; i < k.shreds.mesh.count; i++) k.shreds.mesh.setColorAt(i, shredCol.set(i % 3 === 2 ? cw.secondary : cw.primary));
	k.shreds.mesh.instanceColor!.needsUpdate = true;
}

/** Pull the halves apart by `t` (0 closed, 1 about to bang). */
function strain(k: Kit, t: number): void {
	const gap = (MAX_GAP * t) / 2;
	for (const [h, dir] of [[k.top, 1], [k.bottom, -1]] as const) {
		h.group.position.y = dir * gap;
		const stretch = 1 + NECK_STRETCH * t;
		h.neck.scale.y = stretch;
		h.end.position.y = dir * (BODY_HALF + NECK_LEN * stretch);
	}
}

/** Put the kit back to a closed cracker, everything hidden, ready for next time. */
function resetKit(k: Kit): void {
	for (const h of [k.top, k.bottom]) {
		k.body.add(h.group);
		h.group.position.set(0, 0, 0);
		h.group.rotation.set(0, 0, 0);
		h.group.scale.setScalar(1);
		h.group.visible = true;
	}
	strain(k, 0);
	k.tumble.rotation.set(0, 0, 0);
	k.tumble.position.set(0, 0, 0);
	k.glowMat.opacity = 0;
	k.flashMat.opacity = 0;
	k.flash.visible = false;
	k.crown.visible = false;
	k.crownMat.opacity = 1;
	k.slip.visible = false;
	k.slipMat.opacity = 1;
	k.slipMat.map = k.blank;
	for (const b of [k.streamers, k.confetti, k.shreds]) b.mesh.visible = false;
}

/** Build the cracker and compile its shaders while nobody is watching. */
export function warm(ctx: EffectContext): void {
	const k = getKit(ctx.sprites.softDot);
	staged = pick(COLOURWAYS);
	dress(k, staged);
	ctx.scene.envTexture('lounge');
	// everything the play will draw, visible so the compile sees it
	k.root.position.set(0, -0.3, 1.3);
	k.slip.visible = k.crown.visible = k.flash.visible = true;
	for (const b of [k.streamers, k.confetti, k.shreds]) b.mesh.visible = true;
	const guests = [k.root, k.crown, k.slip, k.flash, k.streamers.mesh, k.confetti.mesh, k.shreds.mesh];
	precompileWith(ctx.scene, guests)
		.catch(() => { /* compiled on first draw instead */ })
		.finally(() => resetKit(k));
}

// ── The burst sim ────────────────────────────────────────────────────────────
const scratch = new THREE.Object3D();
const scratchDir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Launch a burst from the seam: a ring round a horizontal tube, so the spray
 *  goes up, down and towards the camera more than along the cracker. */
function launch(b: Burst, origin: THREE.Vector3, radius: number, speed: number, upBias: number): void {
	const n = b.mesh.count;
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		const theta = Math.random() * Math.PI * 2;
		const s = speed * rand(0.35, 1);
		b.pos[o] = origin.x + rand(-0.4, 0.4) * radius;
		b.pos[o + 1] = origin.y + Math.cos(theta) * radius * 0.8;
		b.pos[o + 2] = origin.z + Math.sin(theta) * radius * 0.8;
		b.vel[o] = rand(-0.75, 0.75) * s;
		b.vel[o + 1] = Math.cos(theta) * s * 1.25 + upBias;
		b.vel[o + 2] = Math.abs(Math.sin(theta)) * s * 0.8 + 0.3;
		b.seed[i] = Math.random() * Math.PI * 2;
	}
	b.mesh.visible = true;
}

function stepBurst(b: Burst, dt: number, age: number, life: number): void {
	const fade = Math.max(0, Math.min(1, (life - age) / 0.6));
	const damping = Math.max(0, 1 - b.drag * dt);
	const n = b.mesh.count;
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		b.vel[o + 1] -= b.gravity * dt;
		b.vel[o] *= damping;
		b.vel[o + 1] *= damping;
		b.vel[o + 2] *= damping;
		// paper flutters: a little sideways wander as it falls
		b.vel[o] += Math.sin(age * 5 + b.seed[i] * 3) * 0.9 * dt;
		b.pos[o] += b.vel[o] * dt;
		b.pos[o + 1] += b.vel[o + 1] * dt;
		b.pos[o + 2] += b.vel[o + 2] * dt;
		scratch.position.set(b.pos[o], b.pos[o + 1], b.pos[o + 2]);
		if (b.stretch) {
			scratchDir.set(b.vel[o], b.vel[o + 1], b.vel[o + 2]);
			const sp = scratchDir.length();
			if (sp > 1e-4) scratch.quaternion.setFromUnitVectors(UP, scratchDir.divideScalar(sp));
			const len = b.size * (3 + Math.min(sp, 4) * 1.8);
			scratch.scale.set(b.size * 4 * fade, len * fade, b.size * 4 * fade);
		} else {
			scratch.rotation.set(age * 3.4 + b.seed[i], age * 2.2 + b.seed[i] * 1.7, age * 1.6 + b.seed[i]);
			scratch.scale.setScalar(b.size * (0.7 + 0.6 * ((b.seed[i] * 7) % 1)) * fade);
		}
		scratch.updateMatrix();
		b.mesh.setMatrixAt(i, scratch.matrix);
	}
	b.mesh.instanceMatrix.needsUpdate = true;
}

// ── The show ─────────────────────────────────────────────────────────────────
export async function play(ctx: EffectContext): Promise<void> {
	const { scene, machine, particles, sprites, haptics, audio } = ctx;
	const room = scene.scene;
	const frameHalfH = (z: number) => Math.tan(THREE.MathUtils.degToRad(scene.camera.fov / 2)) * (5.35 - z);
	const frameHalfW = (z: number) => frameHalfH(z) * scene.camera.aspect;

	const k = getKit(sprites.softDot);
	resetKit(k);
	const cw = staged ?? pick(COLOURWAYS);
	staged = null;
	dress(k, cw);
	const crownPick = pick(CROWNS);
	k.crownMat.color.set(crownPick.color);
	k.crownMat.emissive.set(crownPick.color);
	const joke = nextJoke();
	const setupTex = slipTexture(joke, false, cw.primary);
	const punchTex = slipTexture(joke, true, cw.primary);

	// ---- a warm lamp, the room a touch lower
	const restore = dimLights(scene, 0.62, 700);
	scene.fxLight.color.set(0xffb45e);
	scene.fxLight.intensity = 0;

	// ---- the cracker: sized to the frame, lying across the machine
	const REST = new THREE.Vector3(0, -0.28, 1.3);
	const length = Math.min(3.0, frameHalfW(REST.z) * 2 * 0.8);
	const S = length / CRACKER_LEN;
	k.root.scale.setScalar(S);
	k.glow.scale.set(0.12, 0.6, 1);
	const REST_TILT_X = 0.32; // a peek along the top of the tube
	const REST_TILT_Y = -0.12;
	const startPos = new THREE.Vector3(-(frameHalfW(REST.z) + length * 0.7), 1.6, REST.z - 0.3);
	k.root.position.copy(startPos);
	room.add(k.root);

	const tumbleIn = tween(1150, 'outQuad', (v) => {
		k.root.position.lerpVectors(startPos, REST, v);
		k.root.position.y += Math.sin(Math.PI * v) * 0.5;
		k.tumble.rotation.z = (1 - v) * Math.PI * 2.5;
		k.tumble.rotation.x = REST_TILT_X + (1 - v) * 2.2;
		k.tumble.rotation.y = REST_TILT_Y;
	});
	audio.sfx('swoosh', { gain: 0.55, pitch: 0.85 });
	haptics.vibrate(15);
	await tumbleIn;
	k.tumble.rotation.set(REST_TILT_X, REST_TILT_Y, 0);
	audio.sfx('clack', { gain: 0.35, pitch: 0.55 });
	// it lands with a little rock
	await tween(420, 'linear', (_v, t) => {
		k.tumble.rotation.z = Math.sin(t * Math.PI * 3) * 0.07 * (1 - t);
		k.root.position.y = REST.y + Math.abs(Math.sin(t * Math.PI * 2)) * 0.05 * (1 - t);
	});
	k.root.position.copy(REST);
	k.tumble.rotation.z = 0;

	// ---- three tugs, nobody holding it
	scene.fxLight.position.copy(REST).add(new THREE.Vector3(0, 0.1, 0.5));
	let tension = 0;
	const setTension = (t: number) => {
		tension = t;
		strain(k, t);
		k.glowMat.opacity = Math.pow(t, 1.5);
		k.glow.scale.set(0.12 + t * 0.16, 0.55 + t * 0.25, 1);
		scene.fxLight.intensity = t * 3.2;
	};
	const tug = async (to: number, relax: number, i: number) => {
		audio.sfx('tick', { gain: 0.5, pitch: 0.5 + i * 0.12 });
		audio.sfx('clack', { gain: 0.25 + i * 0.1, pitch: 0.38 + i * 0.05 });
		haptics.vibrate(20 + i * 12);
		scene.shake(0.06 + i * 0.05);
		const from = tension;
		await tween(150, 'outBack', (v) => setTension(from + (to - from) * v));
		await tween(320, 'linear', (v, t) => {
			setTension(to + (relax - to) * v);
			k.tumble.rotation.z = Math.sin(t * Math.PI * 9) * 0.03 * (1 - t) * (1 + i);
		});
		k.tumble.rotation.z = 0;
	};
	await delay(120);
	await tug(0.34, 0.26, 0);
	await delay(160);
	await tug(0.64, 0.54, 1);
	await delay(120);
	await tug(0.9, 0.86, 2);
	// the last strain: shivering, glowing, about to go
	audio.sfx('tick', { gain: 0.45, pitch: 0.42 });
	await tween(380, 'linear', (v, t) => {
		setTension(0.86 + v * 0.14);
		k.tumble.rotation.z = Math.sin(t * Math.PI * 22) * 0.025;
		k.tumble.position.y = Math.sin(t * Math.PI * 17) * 0.008;
	});
	k.tumble.rotation.z = 0;
	k.tumble.position.y = 0;

	// ---- BANG
	k.root.updateMatrixWorld(true);
	const seam = new THREE.Vector3().setFromMatrixPosition(k.glow.matrixWorld);
	audio.sfx('boom', { gain: 0.75, pitch: 1.35 });
	audio.sfx('pop', { gain: 0.8, pitch: 0.7 });
	audio.sfx('clack', { gain: 0.6, pitch: 1.1 });
	haptics.vibrate([60, 30, 90]);
	scene.shake(0.55);
	k.glowMat.opacity = 0;
	flashPulse(machine, 0.35, 70, 520, 0xffe2b0);
	tween(650, 'outQuad', (v) => (scene.fxLight.intensity = 6 * (1 - v) + 0.6 * v));
	k.flash.visible = true;
	k.flash.position.set(seam.x, seam.y, seam.z + 0.15);
	room.add(k.flash);
	tween(380, 'outQuad', (v) => {
		// sized to the cracker, which is sized to the frame: a fixed flash
		// whited out the whole screen on a phone
		k.flashMat.opacity = 0.62 * (1 - v);
		k.flash.scale.setScalar(length * (0.12 + v * 0.38));
	}).then(() => (k.flash.visible = false));
	shockwave(room, seam, { color: 0xffe0a0, maxScale: length * 0.5, duration: 480, z: seam.z + 0.05 });
	delay(70).then(() => shockwave(room, seam, { color: 0xffffff, maxScale: length * 0.3, duration: 360, z: seam.z + 0.1 }));

	// the halves fly apart, tumbling, and leave the frame
	const halves = [
		{ h: k.top, vel: new THREE.Vector3(rand(3.2, 3.8), rand(2.4, 3.0), 0.6), spin: new THREE.Vector3(rand(-3, 3), rand(-4, 4), -rand(6, 8)) },
		{ h: k.bottom, vel: new THREE.Vector3(-rand(3.0, 3.6), rand(1.4, 2.0), 0.5), spin: new THREE.Vector3(rand(-3, 3), rand(-4, 4), rand(5, 7)) }
	];
	for (const { h } of halves) room.attach(h.group);
	const flyOut = Math.abs(frameHalfW(REST.z)) + length;

	// the burst out of the tear
	const radius = BODY_R * S;
	launch(k.streamers, seam, radius, 3.4, 0.9);
	launch(k.confetti, seam, radius, 2.6, 1.3);
	launch(k.shreds, seam, radius, 3.0, 0.7);
	for (const b of [k.streamers, k.confetti, k.shreds]) room.add(b.mesh);
	particles.burst({
		texture: sprites.star4,
		count: 60,
		origin: seam.clone(),
		originSpread: radius,
		speed: [1.4, 3.8],
		drag: 0.95,
		gravity: new THREE.Vector3(0, -1.2, 0),
		life: [0.5, 1.2],
		size: [0.05, 0.12],
		colors: [0xffe9ad, 0xffd27a, 0xffffff],
		spin: [-4, 4]
	});
	particles.burst({
		texture: sprites.spark,
		count: 80,
		origin: seam.clone(),
		originSpread: radius * 0.6,
		speed: [2, 5],
		drag: 0.9,
		life: [0.2, 0.5],
		size: [0.02, 0.06],
		colors: [0xfff3cf, 0xffffff]
	});
	particles.burst({
		texture: sprites.softDot,
		count: 26,
		origin: seam.clone(),
		originSpread: radius * 0.7,
		speed: [0.2, 0.7],
		drag: 0.92,
		gravity: new THREE.Vector3(0, 0.25, 0),
		life: [0.6, 1.1],
		size: [0.22, 0.45],
		colors: [0x6e6258, 0x8a7f74, 0x544a43]
	});

	const LIFE = 2.6;
	let age = 0;
	let burstLive = true;
	const stopSim = scene.addUpdatable((dt) => {
		age += dt;
		for (const { h, vel, spin } of halves) {
			if (!h.group.visible) continue;
			vel.y -= 7 * dt;
			h.group.position.addScaledVector(vel, dt);
			h.group.rotation.x += spin.x * dt;
			h.group.rotation.y += spin.y * dt;
			h.group.rotation.z += spin.z * dt;
			if (Math.abs(h.group.position.x - REST.x) > flyOut || age > 1.6) h.group.visible = false;
		}
		if (burstLive) {
			for (const b of [k.streamers, k.confetti, k.shreds]) stepBurst(b, dt, age, LIFE);
			if (age > LIFE) {
				burstLive = false;
				for (const b of [k.streamers, k.confetti, k.shreds]) b.mesh.visible = false;
			}
		}
	});

	// ---- the crown pops out and lands on the machine, askew
	const side = Math.random() < 0.5 ? 1 : -1;
	const a = side * rand(0.16, 0.26); // a little round from the very top
	const RIM = 1.39;
	const land = new THREE.Vector3(Math.sin(a) * (RIM - 0.02), -0.32 + Math.cos(a) * (RIM - 0.02), 0.06);
	const crownTiltZ = -a - side * 0.12;
	const crownTiltX = 0.38; // tipped toward the camera so the points read
	k.crown.visible = true;
	k.crown.position.copy(seam);
	k.crown.scale.setScalar(0.2);
	room.add(k.crown);
	const crownFrom = seam.clone();
	audio.sfx('swoosh', { gain: 0.35, pitch: 1.5 });
	const crownFlight = tween(1100, 'inOutQuad', (v) => {
		k.crown.position.lerpVectors(crownFrom, land, v);
		k.crown.position.y += Math.sin(Math.PI * v) * 1.1;
		k.crown.scale.setScalar(0.2 + 0.8 * Math.min(1, v * 1.6));
		k.crown.rotation.set(crownTiltX * v + (1 - v) * 1.2, (1 - v) * Math.PI * 5, crownTiltZ * v);
	}).then(async () => {
		audio.sfx('pop', { gain: 0.5, pitch: 1.4 });
		audio.sfx('ding', { gain: 0.3, pitch: 1.6 });
		particles.burst({
			texture: sprites.star4,
			count: 16,
			origin: land.clone().add(new THREE.Vector3(0, 0.12, 0.1)),
			originSpread: 0.16,
			speed: [0.4, 1.2],
			life: [0.4, 0.9],
			size: [0.03, 0.07],
			colors: [0xffffff, 0xffe9ad]
		});
		// lands with a squash and a wobble
		await tween(520, 'linear', (_v, t) => {
			const s = Math.sin(t * Math.PI * 3) * Math.exp(-t * 4) * 0.18;
			k.crown.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
			k.crown.rotation.z = crownTiltZ + Math.sin(t * Math.PI * 4) * 0.06 * (1 - t);
		});
		k.crown.scale.setScalar(1);
		k.crown.rotation.z = crownTiltZ;
	});

	// ---- the slip falls out of the tube and floats up to be read
	await delay(380);
	const fit = Math.min(1, (frameHalfW(1.15) * 2 * 0.9) / SLIP_W);
	const hold = new THREE.Vector3(0, -0.2, 1.15);
	k.slipMat.map = setupTex;
	k.slipMat.opacity = 1;
	const curl = (amount: number) => {
		const pos = k.slipGeo.attributes.position;
		for (let i = 0; i < pos.count; i++) {
			const u = k.slipFlat[i * 3] / (SLIP_W / 2);
			const roll = Math.max(0, u - 0.5) / 0.5;
			pos.setZ(i, -amount * (0.14 * u * u + 0.26 * roll * roll * roll));
		}
		pos.needsUpdate = true;
		k.slipGeo.computeVertexNormals();
	};
	curl(1);
	k.slip.position.copy(seam);
	k.slip.rotation.set(0, 0, 0);
	k.slip.scale.set(0.08 * fit, 0.3 * fit, 1);
	k.slip.visible = true;
	room.add(k.slip);
	const slipFrom = seam.clone();
	audio.sfx('swoosh', { gain: 0.3, pitch: 1.8 });
	await tween(900, 'outCubic', (v) => {
		k.slip.position.lerpVectors(slipFrom, hold, v);
		k.slip.position.y += Math.sin(Math.PI * v) * 0.25;
		k.slip.rotation.z = (1 - v) * 0.9 - Math.sin(v * Math.PI) * 0.1;
		k.slip.rotation.x = (1 - v) * -0.8;
		k.slip.scale.set((0.08 + 0.92 * v) * fit, (0.3 + 0.7 * v) * fit, 1);
		curl(1 - v * 0.88);
	});
	audio.sfx('chime', { gain: 0.45, pitch: 1.2 });
	track('cracker_pulled', { joke: joke.id, kind: joke.kind, wrap: cw.name, crown: crownPick.name });

	const drift = (t: number) => {
		k.slip.position.y = hold.y + Math.sin(t * Math.PI * 2) * 0.02;
		k.slip.rotation.z = Math.sin(t * Math.PI * 3) * 0.012;
		k.slip.rotation.x = Math.sin(t * Math.PI * 2 + 1) * 0.035;
		curl(0.12 + Math.sin(t * Math.PI * 4) * 0.02);
	};
	await crownFlight;
	// the setup, on its own, for a beat
	const setupHold = Math.max(1500, Math.min(2300, joke.setup.length * 32));
	await tween(setupHold, 'linear', (_v, t) => drift(t * 0.6));

	// ---- the punchline
	k.slipMat.map = punchTex;
	audio.sfx('ding', { gain: 0.4, pitch: 1.3 });
	haptics.vibrate(15);
	tween(260, 'linear', (_v, t) => {
		const s = 1 + Math.sin(t * Math.PI) * 0.045;
		k.slip.scale.set(fit * s, fit * s, 1);
	});
	const sparkle = particles.emitter({
		texture: sprites.star4,
		count: 60,
		emitRate: 22,
		origin: k.slip.position,
		originSpread: (SLIP_W / 2) * fit,
		speed: [0.05, 0.25],
		gravity: new THREE.Vector3(0, 0.12, 0),
		life: [0.6, 1.2],
		size: [0.015, 0.04],
		colors: [0xffe9ad, 0xffffff, 0xffd27a],
		fadeIn: 0.25
	});
	const punchHold = Math.max(2300, Math.min(2900, (joke.punch.length + joke.setup.length * 0.4) * 42));
	await tween(punchHold, 'linear', (_v, t) => drift(0.6 + t));
	sparkle.stop();

	// ---- the slip flutters off, the crown fades, the lights come back
	audio.sfx('swoosh', { gain: 0.35, pitch: 1.1 });
	const slipStart = k.slip.position.clone();
	const flutter = tween(800, 'inQuad', (v) => {
		k.slip.position.set(slipStart.x + v * 1.6, slipStart.y + Math.sin(v * Math.PI * 2) * 0.15 - v * 0.4, slipStart.z - v * 0.3);
		k.slip.rotation.z = -v * 0.9;
		k.slip.rotation.y = v * 1.1;
		curl(0.12 + v * 0.7);
		k.slipMat.opacity = 1 - Math.max(0, v - 0.35) / 0.65;
	});
	const crownGone = delay(250).then(() =>
		tween(650, 'inQuad', (v) => {
			k.crownMat.opacity = 1 - v;
			k.crown.position.y = land.y + v * 0.12;
		})
	);
	tween(700, 'outQuad', (v) => (scene.fxLight.intensity = 0.6 * (1 - v)));
	await Promise.all([flutter, crownGone]);

	// ---- teardown: the kit goes back in the box for next time
	stopSim();
	room.remove(k.root, k.crown, k.slip, k.flash, k.streamers.mesh, k.confetti.mesh, k.shreds.mesh);
	for (const { h } of halves) room.remove(h.group);
	resetKit(k);
	setupTex.dispose();
	punchTex.dispose();
	await restore(800);
	scene.fxLight.intensity = 0;
}
