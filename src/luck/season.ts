// The time of year the machine dresses for. December only, in the visitor's
// own time zone: snow in the lounge, fairy lights, a hat on the machine, and
// two seasonal effects in the bag. `?season=winter` previews it any day and
// `?season=off` takes it away, for testing and screenshots.

export type Season = 'winter' | null;

/** The effects that only join the bag in December. They stay registered all
 *  year so a collected card can still be replayed in January. */
export const SEASONAL_EFFECTS: Record<Exclude<Season, null>, readonly string[]> = {
	winter: ['christmasCracker', 'snowGlobe']
};

export function currentSeason(now: Date = new Date(), search: string = typeof location === 'undefined' ? '' : location.search): Season {
	const override = new URLSearchParams(search).get('season');
	if (override === 'winter') return 'winter';
	if (override === 'off') return null;
	return now.getMonth() === 11 ? 'winter' : null;
}

/** Seasonal effects that belong in the bag right now. */
export function seasonalEffects(season: Season): readonly string[] {
	return season ? SEASONAL_EFFECTS[season] : [];
}

/** Every seasonal effect, whatever the date. */
export const ALL_SEASONAL: readonly string[] = Object.values(SEASONAL_EFFECTS).flat();
