/*
 * When "today" turns into "tomorrow" for habits, to-dos and the daily plan.
 *
 * A day that runs past midnight is still the same day for the person living
 * it: ticking a habit at 1am should count for the day you are still in, not
 * the one you have not slept into yet. So the day starts at a chosen hour
 * (4am unless changed) instead of at midnight. Time entries are not moved;
 * this is only about which day a tick, a plan or a "done today" belongs to.
 */

const KEY = 'alterego_day_start_hour';
export const DAY_START_EVENT = 'alterego:day-start-changed';
export const DEFAULT_DAY_START_HOUR = 4;
export const DAY_START_CHOICES = [0, 1, 2, 3, 4, 5, 6];

export const getDayStartHour = (): number => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw == null) return DEFAULT_DAY_START_HOUR;
    const hour = Number(raw);
    return Number.isInteger(hour) && hour >= 0 && hour <= 6 ? hour : DEFAULT_DAY_START_HOUR;
  } catch {
    return DEFAULT_DAY_START_HOUR;
  }
};

export const setDayStartHour = (hour: number) => {
  localStorage.setItem(KEY, String(hour));
  window.dispatchEvent(new Event(DAY_START_EVENT));
};

/**
 * A moment moved back by the day-start hour, so its calendar date is the day
 * it belongs to: with a 4am start, 01:30 on Wednesday reads as Tuesday.
 * Only its date parts are meaningful.
 */
export const dayOf = (moment: Date = new Date()) => new Date(moment.getTime() - getDayStartHour() * 3_600_000);

/** True while the clock is past midnight but the day has not turned over yet. */
export const inLateNight = (moment: Date = new Date()) => moment.getHours() < getDayStartHour();

/** "1am", "Midnight": how the hour reads in a sentence. */
export const hourLabel = (hour: number) => (hour === 0 ? 'Midnight' : `${hour}am`);
