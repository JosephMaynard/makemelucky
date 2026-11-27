import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { ALL_EFFECTS, Director, CALM_EFFECTS, TRACKED } from '../src/effects/director';
import { ALL_SEASONAL, currentSeason } from '../src/luck/season';
import { QUIPS } from '../src/ui/quips';
import type { EffectContext } from '../src/types';

// The director's constructor only stores ctx — the bag logic never touches it.
const dummyCtx = {} as EffectContext;

// Mocked so play() is controllable per-test and never touches THREE/audio/etc.
vi.mock('../src/effects/powerSurge', () => ({
	sound: 'powerStreams',
	duration: 7000,
	play: vi.fn()
}));
vi.mock('../src/effects/gentleGlow', () => ({
	sound: 'lucky',
	duration: 4500,
	play: vi.fn()
}));

describe('Director', () => {
	it('exposes the effect names, unique and without gentleGlow', () => {
		const director = new Director(dummyCtx);
		expect(director.names.length).toBeGreaterThanOrEqual(20);
		expect(new Set(director.names).size).toBe(director.names.length);
		expect(director.names).not.toContain('gentleGlow'); // reduced-motion only
	});

	it('shuffle bag: every cycle plays each effect once, never the same twice in a row', () => {
		const director = new Director(dummyCtx);
		const n = director.names.length;
		const plays: string[] = [];
		for (let i = 0; i < n * 5; i++) {
			const name = director._next();
			director.last = name; // play() does this bookkeeping; the reshuffle guard reads it
			plays.push(name);
		}
		// no immediate repeats, including across reshuffle boundaries
		for (let i = 1; i < plays.length; i++) {
			expect(plays[i], `position ${i}`).not.toBe(plays[i - 1]);
		}
		// each full cycle is a permutation of all effect names
		const sorted = [...director.names].sort();
		for (let c = 0; c < 5; c++) {
			expect([...plays.slice(c * n, (c + 1) * n)].sort()).toEqual(sorted);
		}
	});
});

describe('Seasonal effects', () => {
	it('December, in local time, is winter; ?season= overrides either way', () => {
		expect(currentSeason(new Date(2026, 11, 1, 0, 5), '')).toBe('winter');
		expect(currentSeason(new Date(2026, 11, 31, 23, 55), '')).toBe('winter');
		expect(currentSeason(new Date(2026, 10, 30, 23, 55), '')).toBeNull();
		expect(currentSeason(new Date(2027, 0, 1, 0, 0), '')).toBeNull();
		expect(currentSeason(new Date(2026, 5, 1), '?season=winter')).toBe('winter');
		expect(currentSeason(new Date(2026, 11, 5), '?season=off')).toBeNull();
	});

	it('are left out of the bag out of season but stay replayable', () => {
		const director = new Director(dummyCtx, null);
		for (const name of ALL_SEASONAL) {
			expect(director.names).not.toContain(name);
			expect(director.knows(name), name).toBe(true);
		}
	});

	it('join the bag in season, dealt into the first few slots of every cycle', () => {
		const director = new Director(dummyCtx, 'winter');
		const n = director.names.length;
		for (const name of ALL_SEASONAL) expect(director.names).toContain(name);
		for (let c = 0; c < 20; c++) {
			const cycle: string[] = [];
			for (let i = 0; i < n; i++) {
				const name = director._next();
				director.last = name;
				cycle.push(name);
			}
			expect([...cycle].sort()).toEqual([...director.names].sort());
			// the repeat guard can rotate one slot to the end of a cycle
			for (const name of ALL_SEASONAL) expect(cycle.indexOf(name), `cycle ${c}: ${cycle.join(',')}`).toBeLessThan(6);
		}
	});
});

describe('TRACKED (the director\'s map of standalone soundtracks)', () => {
	it('matches every effect module\'s sound export', async () => {
		const glob = import.meta.glob('../src/effects/*.ts');
		const skip = new Set(['director', 'helpers', 'gentleGlow', 'powerSurge']); // the last two are mocked above
		const spriteCues = ['cloudsTunnel', 'spinningRim', 'luckySymbol', 'rimLight', 'powerStreams', 'buttonFall', 'button', 'charmAward', 'lucky'];
		for (const [path, load] of Object.entries(glob)) {
			const name = path.split('/').pop()!.replace('.ts', '');
			if (skip.has(name)) continue;
			const mod = (await load()) as { sound?: string };
			if (mod.sound === undefined) continue; // a helper module (luckyWord), not an effect
			if (TRACKED[name]) expect(mod.sound, name).toBe(TRACKED[name]);
			else expect(spriteCues, `${name} is scored to '${mod.sound}', which is neither a sprite cue nor listed in TRACKED`).toContain(mod.sound);
		}
	});
});

describe('QUIPS', () => {
	it('every effect has a quip and every quip has an effect', () => {
		expect(Object.keys(QUIPS).sort()).toEqual([...ALL_EFFECTS].sort());
	});

	it('quips are two short lines', () => {
		for (const [name, quip] of Object.entries(QUIPS)) {
			expect(quip, name).toHaveLength(2);
			for (const line of quip) expect(line.length, name).toBeLessThanOrEqual(18);
		}
	});
});

// A stand-in for the bits of the scene/machine that play() and the crash
// recovery reach for. Fresh per test so the recovery assertions can't leak.
function stubCtx(): EffectContext {
	const vec = () => ({
		x: 0,
		y: 0,
		z: 0,
		clone() { return { ...this, clone: this.clone, copy: this.copy }; },
		copy(v: unknown) { Object.assign(this, v); return this; }
	});
	return {
		scene: {
			reducedMotion: false,
			updatables: new Set<() => void>(),
			keyLight: { intensity: 2 },
			fillLight: { intensity: 0.55 },
			rimLight: { intensity: 0 },
			fxLight: { intensity: 0 },
			scene: { environmentIntensity: 1.35, background: null, environment: null, fog: null },
			environmentName: 'lounge',
			cameraRoll: 0,
			parallaxStrength: 1,
			setVignetteBoost: vi.fn(),
			envTexture: vi.fn(() => null)
		},
		machine: {
			mechSpeed: 1,
			resetToIdle: vi.fn(),
			group: { position: vec(), rotation: vec(), scale: vec() },
			buttonGroup: { position: vec(), rotation: vec(), scale: vec(), parent: null },
			backdrop: { visible: true, parent: null, material: { userData: {} } }
		},
		particles: { clear: vi.fn() },
		audio: { play: vi.fn(), preload: vi.fn(), ready: vi.fn(async () => true), isReady: vi.fn(() => true), stopAllLoops: vi.fn(), stopAllTracks: vi.fn() },
		lightning: { clear: vi.fn() }
	} as unknown as EffectContext;
}

describe('Director.play()', () => {
	let ctx = stubCtx();

	beforeEach(async () => {
		vi.clearAllMocks();
		ctx = stubCtx();
		const powerSurge = await import('../src/effects/powerSurge');
		const gentleGlow = await import('../src/effects/gentleGlow');
		(powerSurge.play as Mock).mockReset();
		(gentleGlow.play as Mock).mockReset();
	});

	it('happy path: sets mechSpeed to 5 during play, restores to 1 after, returns the name', async () => {
		const powerSurge = await import('../src/effects/powerSurge');
		let mechSpeedDuringPlay: number | undefined;
		(powerSurge.play as Mock).mockImplementation(async () => {
			mechSpeedDuringPlay = ctx.machine.mechSpeed;
		});
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		const name = await director.play();
		expect(name).toBe('powerSurge');
		expect(mechSpeedDuringPlay).toBe(5);
		expect(ctx.machine.mechSpeed).toBe(1);
	});

	it('crash path: resolves (does not throw), cleans up, restores mechSpeed', async () => {
		const powerSurge = await import('../src/effects/powerSurge');
		(powerSurge.play as Mock).mockRejectedValue(new Error('effect boom'));
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		const name = await director.play();
		expect(name).toBe('powerSurge');
		expect(ctx.machine.resetToIdle).toHaveBeenCalledTimes(1);
		expect(ctx.audio.stopAllLoops).toHaveBeenCalledTimes(1);
		expect(ctx.lightning.clear).toHaveBeenCalledTimes(1);
		expect(ctx.machine.mechSpeed).toBe(1);
		consoleError.mockRestore();
	});

	it('re-entrancy: a second play() while the first is in-flight returns null', async () => {
		const powerSurge = await import('../src/effects/powerSurge');
		let resolveFirst!: () => void;
		(powerSurge.play as Mock).mockImplementation(() => new Promise<void>((resolve) => (resolveFirst = resolve)));
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		const first = director.play();
		const second = await director.play();
		expect(second).toBeNull();
		// play() now awaits the effect's dynamic import before it calls play(),
		// so the mock's resolver doesn't exist until that chunk lands
		await vi.waitFor(() => expect(resolveFirst).toBeTypeOf('function'));
		resolveFirst();
		await first;
	});

	it('reducedMotion draws from the calm shortlist, overriding the forced choice', async () => {
		const gentleGlow = await import('../src/effects/gentleGlow');
		(gentleGlow.play as Mock).mockResolvedValue(undefined);
		ctx.scene.reducedMotion = true;
		const director = new Director(ctx);
		director.forced = 'jollyRoger'; // a pirate ship is not a calm effect
		const name = await director.play();
		expect(CALM_EFFECTS).toContain(name);
		expect(name).not.toBe('jollyRoger');
	});

	it('reducedMotion honours a forced choice that IS calm', async () => {
		ctx.scene.reducedMotion = true;
		const director = new Director(ctx);
		director.forced = 'gentleGlow';
		expect(await director.play()).toBe('gentleGlow');
	});
});

describe('Director crash recovery', () => {
	let ctx = stubCtx();
	beforeEach(async () => {
		vi.clearAllMocks();
		ctx = stubCtx();
		const powerSurge = await import('../src/effects/powerSurge');
		(powerSurge.play as Mock).mockReset();
	});

	it('unhooks sims the dead effect registered, and clears its particles', async () => {
		const powerSurge = await import('../src/effects/powerSurge');
		const leaked = () => {};
		(powerSurge.play as Mock).mockImplementation(async () => {
			ctx.scene.updatables.add(leaked); // an effect's own sim loop
			throw new Error('effect boom');
		});
		const preexisting = () => {};
		ctx.scene.updatables.add(preexisting); // main.ts's machine/particles tick
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const director = new Director(ctx);
		director.forced = 'powerSurge';
		await director.play();

		expect(ctx.scene.updatables.has(leaked)).toBe(false);
		expect(ctx.scene.updatables.has(preexisting)).toBe(true); // not ours to kill
		expect(ctx.particles.clear).toHaveBeenCalledTimes(1);
		expect(ctx.audio.stopAllTracks).toHaveBeenCalledTimes(1);
		consoleError.mockRestore();
	});

	it('plays the soundtrack only when audio.ready() says it is genuinely ready', async () => {
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		await director.play();
		expect(ctx.audio.ready).toHaveBeenCalledWith('powerStreams', 2500);
		expect(ctx.audio.play).toHaveBeenCalledWith('powerStreams');
	});

	it('a soundtrack that times out is skipped rather than queued to start late', async () => {
		(ctx.audio.ready as Mock).mockImplementation(async () => false);
		const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		const name = await director.play();
		expect(name).toBe('powerSurge'); // the show goes on, silently
		expect(ctx.audio.play).not.toHaveBeenCalled();
		consoleWarn.mockRestore();
	});

	it('an effect whose soundtrack has not downloaded is deferred for one whose sound is ready', async () => {
		(ctx.audio.isReady as Mock).mockImplementation((sound: string) => sound !== 'powerStreams');
		const director = new Director(ctx);
		director.bag = ['powerSurge', 'gentleGlow', 'powerSurge'];
		director.index = 0;
		const name = await director.play();
		expect(name).toBe('gentleGlow');
		expect(ctx.audio.play).toHaveBeenCalledWith('lucky');
		expect(ctx.audio.play).not.toHaveBeenCalledWith('powerStreams');
		// the deferred effect keeps a place in the bag and its music is fetched for later
		expect(director.bag.slice(0, 2)).toEqual(['gentleGlow', 'powerSurge']);
		expect(director.index).toBe(1);
		expect(ctx.audio.preload).toHaveBeenCalledWith('powerStreams');
		expect(director.last).toBe('gentleGlow');
	});

	it('with nothing ready in reach it waits longer for the drawn effect rather than swapping', async () => {
		(ctx.audio.isReady as Mock).mockImplementation(() => false);
		const director = new Director(ctx);
		director.bag = ['powerSurge', 'gentleGlow'];
		director.index = 0;
		const name = await director.play();
		expect(name).toBe('powerSurge');
		expect(ctx.audio.ready).toHaveBeenCalledWith('powerStreams', 10000);
	});

	it('a forced effect is never swapped away', async () => {
		(ctx.audio.isReady as Mock).mockImplementation(() => false);
		const director = new Director(ctx);
		director.forced = 'powerSurge';
		expect(await director.play()).toBe('powerSurge');
	});

	it('restores the lights, vignette and camera roll it found', async () => {
		const powerSurge = await import('../src/effects/powerSurge');
		(powerSurge.play as Mock).mockImplementation(async () => {
			ctx.scene.keyLight.intensity = 0.1; // dimLights, mid-effect
			ctx.scene.cameraRoll = 0.4;
			ctx.machine.backdrop.visible = false;
			throw new Error('effect boom');
		});
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

		const director = new Director(ctx);
		director.forced = 'powerSurge';
		await director.play();

		expect(ctx.scene.keyLight.intensity).toBe(2);
		expect(ctx.scene.cameraRoll).toBe(0);
		expect(ctx.machine.backdrop.visible).toBe(true);
		expect(ctx.scene.setVignetteBoost).toHaveBeenCalledWith(0);
		expect(ctx.scene.environmentName).toBe('lounge');
		consoleError.mockRestore();
	});
});
