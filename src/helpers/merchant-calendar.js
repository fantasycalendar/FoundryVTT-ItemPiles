export const SIMPLE_TIMEKEEPING_MODULE = "simple-timekeeping";
export const SIMPLE_TIMEKEEPING_MIN_VERSION = "3.0.0";

export function getSimpleCalendarAPI() {
	if (game.modules.get("foundryvtt-simple-calendar")?.active) {
		return globalThis.SimpleCalendar?.api;
	}
}

export function usesSimpleTimekeeping() {
	const module = game.modules.get(SIMPLE_TIMEKEEPING_MODULE);
	return module?.active
		&& !getSimpleCalendarAPI()
		&& !foundry.utils.isNewerVersion(SIMPLE_TIMEKEEPING_MIN_VERSION, module.version);
}

export function hasMerchantCalendar() {
	return !!getSimpleCalendarAPI() || !!usesSimpleTimekeeping();
}

export function getMerchantCalendarTime() {
	const simpleCalendar = getSimpleCalendarAPI();
	if (simpleCalendar) {
		const { hour, minute } = simpleCalendar.timestampToDate(simpleCalendar.timestamp());
		return { hour, minute, weekday: simpleCalendar.getCurrentWeekday().name };
	}

	if (usesSimpleTimekeeping()) {
		// Simple Timekeeping installs its calendar on Foundry's world clock.
		const components = game.time?.components;
		if (!Number.isFinite(components?.hour) || !Number.isFinite(components.minute)) return null;
		const { hour, minute, dayOfWeek } = components;
		const weekday = game.time.calendar?.days?.values?.[dayOfWeek]?.name;
		return { hour, minute, weekday };
	}

	return null;
}

export function getMerchantCalendarWeekdays() {
	const simpleCalendar = getSimpleCalendarAPI();
	if (simpleCalendar) return simpleCalendar.getAllWeekdays();
	if (!usesSimpleTimekeeping()) return [];

	return game.time?.calendar?.days?.values?.map(({ name, abbreviation }, id) => ({ id, name, abbreviation })) ?? [];
}
