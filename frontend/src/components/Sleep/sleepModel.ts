import { authHeaders } from '../../lib/http';
import { getStoredAuthToken } from '../../utils/auth';
import { addDays, createEntry, fetchEntries, isMarker, startOfDay, updateEntry, type Entry, type EntryDraft } from '../TimeTracker/timerData';

/*
 * Sleep is read from the two day markers the Timer page already logs:
 * "Sign-off" (going to bed) and "Wake-up". A night is a sign-off and the
 * first wake-up after it. Naps and early sleeps come from ordinary time
 * entries named or tagged as sleep ("Nap", "Slept - Nap", #sleep) and are
 * added to the night they lead into. Nothing new is stored on the server;
 * the few preferences that are only about this device live in localStorage.
 */

export type MarkerKind = 'Wake-up' | 'Sign-off';

export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A sign-off before this hour belongs to the evening before. */
const NIGHT_ROLLOVER_HOUR = 5;

// ---------- preferences ----------

export type SleepPrefs = {
  /** Minutes it usually takes to fall asleep. */
  latency: number;
  /** "07:30", or null to learn it from recent wake-ups. */
  wakeOverride: string | null;
  /** Minutes, or null to use the goal from the profile. */
  targetOverride: number | null;
};

const PREFS_KEY = 'alterego_sleep_prefs';
export const DEFAULT_SLEEP_PREFS: SleepPrefs = { latency: 15, wakeOverride: null, targetOverride: null };

export const loadSleepPrefs = (): SleepPrefs => {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_SLEEP_PREFS;
    return {
      latency: clamp(Number(raw.latency) || DEFAULT_SLEEP_PREFS.latency, 0, 90),
      wakeOverride: typeof raw.wakeOverride === 'string' && /^\d{2}:\d{2}$/.test(raw.wakeOverride) ? raw.wakeOverride : null,
      targetOverride: Number(raw.targetOverride) > 0 ? clamp(Number(raw.targetOverride), 180, 720) : null,
    };
  } catch {
    return DEFAULT_SLEEP_PREFS;
  }
};

export const saveSleepPrefs = (prefs: SleepPrefs) => {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  announce();
};

// ---------- what the profile says ----------

export type SleepProfile = { targetMinutes: number | null; wakeTime: string | null };

const PROFILE_KEY = 'alterego_sleep_profile';

export const cachedProfile = (): SleepProfile => {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    return { targetMinutes: Number(raw?.targetMinutes) || null, wakeTime: typeof raw?.wakeTime === 'string' ? raw.wakeTime : null };
  } catch {
    return { targetMinutes: null, wakeTime: null };
  }
};

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The sleep goal and the end of quiet hours (a fair first guess at wake time) from onboarding. */
export const fetchSleepProfile = async (): Promise<SleepProfile> => {
  const response = await fetch('/api/onboarding/getOnboardingData', {
    credentials: 'include',
    headers: authHeaders(getStoredAuthToken()),
  });
  if (!response.ok) return cachedProfile();
  const body = object(await response.json().catch(() => null));
  const source = object(body.data && typeof body.data === 'object' ? body.data : body);
  const planner = object(source.planner);
  const availability = Object.keys(object(planner.availability)).length ? object(planner.availability) : object(source.schedule);
  const dnd = object(availability.dndHours);
  const health = object(object(source.domainPreferences).health);
  const hours = Number(health.sleepTargetHours);
  const wake = typeof dnd.end === 'string' && /^\d{1,2}:\d{2}/.test(dnd.end) ? dnd.end.slice(0, 5).padStart(5, '0') : null;
  const profile = { targetMinutes: hours > 0 ? Math.round(hours * 60) : null, wakeTime: wake };
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  return profile;
};

// ---------- snooze ----------

/** "Sign me off in 15 minutes." */
export type Snooze = { at: string; minutes: number; setAt: string };

const SNOOZE_KEY = 'alterego_sleep_snooze';

export const loadSnooze = (): Snooze | null => {
  try {
    const raw = JSON.parse(localStorage.getItem(SNOOZE_KEY) || 'null');
    return raw && typeof raw.at === 'string' && !Number.isNaN(new Date(raw.at).getTime()) ? raw : null;
  } catch {
    return null;
  }
};

export const saveSnooze = (snooze: Snooze | null) => {
  if (snooze) localStorage.setItem(SNOOZE_KEY, JSON.stringify(snooze));
  else localStorage.removeItem(SNOOZE_KEY);
  announce();
};

export const snoozeFor = (minutes: number, from = new Date()) =>
  saveSnooze({ at: new Date(from.getTime() + minutes * MINUTE).toISOString(), minutes, setAt: new Date().toISOString() });

// ---------- change signal ----------

export const SLEEP_EVENT = 'alterego:sleep-changed';
export const announce = () => window.dispatchEvent(new Event(SLEEP_EVENT));

// ---------- nights ----------

export type Night = {
  /** The evening the night starts on, at midnight. */
  evening: Date;
  signOff: Entry | null;
  wake: Entry | null;
  /** Minutes between sign-off and wake-up, less the time it takes to drift off. */
  main: number | null;
  /** Sleep logged as time entries in the day leading into this night: naps, an early few hours. */
  naps: Entry[];
  /** Minutes of those naps, leaving out any part already inside sign-off → wake-up. */
  napMinutes: number;
  /**
   * Minutes asleep in all: the main sleep plus the naps. Known when both ends
   * of the night are logged, or when the sleep entries alone make a night's
   * worth (someone who logged "Sleep 23:00–07:00" as an entry).
   */
  slept: number | null;
};

/** The words a sleep entry's name is made of. One of SLEEP_WORDS has to be there. */
const SLEEP_WORDS = new Set(['nap', 'naps', 'napping', 'napped', 'sleep', 'sleeping', 'slept', 'siesta', 'snooze', 'snoozed']);
const SLEEP_FILLER = new Set([
  'a', 'an', 'and', 'quick', 'short', 'long', 'power', 'cat', 'afternoon', 'evening', 'morning', 'night', 'early', 'late',
  'lunch', 'midday', 'mid', 'day', 'extra', 'catch', 'up', 'catchup', 'in', 'again', 'time', 'break', 'more', 'some',
]);
const SLEEP_LABEL = /^(?:sleep|sleeping|nap|naps|napping|rest)$/;

/** Lower case, letters only; separators like " - ", "/" and ":", hyphens and any times or numbers drop out. */
const words = (text: string | null | undefined) =>
  (text ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

/** "Slept - Nap", "Power nap", "Slept early", "Sleep 9-11": only sleep words, and at least one of them. */
const isSleepName = (text: string | null | undefined) => {
  const list = words(text);
  return list.some((word) => SLEEP_WORDS.has(word)) && list.every((word) => SLEEP_WORDS.has(word) || SLEEP_FILLER.has(word));
};

/**
 * A time entry that is sleep rather than work. Named for it ("Nap",
 * "Slept early"), or filed under a project or tag called Sleep or Nap.
 * "Sleep page redesign" is work, so a name has to be about sleep alone.
 */
export const isSleepEntry = (entry: Entry, tagNames: Map<number, string> = new Map()) => {
  if (isMarker(entry)) return false;
  if (isSleepName(entry.description)) return true;
  if (entry.projectName && SLEEP_LABEL.test(words(entry.projectName).join(' '))) return true;
  return entry.tagIds.some((id) => SLEEP_LABEL.test(words(tagNames.get(id)).join(' ')));
};

/** Minutes of `entry` (a running one counts up to now), less any part inside [from, to]. */
const minutesOutside = (entry: Entry, from: Date | null, to: Date | null, now: number) => {
  const start = entry.start.getTime();
  const end = entry.end?.getTime() ?? now;
  let ms = Math.max(0, end - start);
  if (from && to) ms -= Math.max(0, Math.min(end, to.getTime()) - Math.max(start, from.getTime()));
  return Math.max(0, Math.round(ms / MINUTE));
};

/** Sleep entries alone count as a night once they add up to this. Less is a nap, not a night. */
const NIGHT_FROM_ENTRIES = 3 * 60;

/** The evening a sign-off belongs to: 00:40 on Tuesday is Monday night. */
export const eveningOf = (date: Date) => startOfDay(new Date(date.getTime() - NIGHT_ROLLOVER_HOUR * HOUR));

/**
 * Sign-off has long meant "done for the day" too. Only one between 7pm and
 * 5am reads as going to bed; a 6pm sign-off from work is not a 13-hour night.
 */
export const isBedtime = (date: Date) => date.getHours() >= 19 || date.getHours() < NIGHT_ROLLOVER_HOUR;

export const buildNights = (markers: Entry[], latency: number, sleeps: Entry[] = [], now = Date.now()): Night[] => {
  const offs = markers
    .filter((entry) => entry.description === 'Sign-off' && isBedtime(entry.start))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const wakes = markers.filter((entry) => entry.description === 'Wake-up').sort((a, b) => a.start.getTime() - b.start.getTime());
  const byEvening = new Map<number, Night>();
  const blank = (evening: Date): Night => ({ evening, signOff: null, wake: null, main: null, naps: [], napMinutes: 0, slept: null });

  for (const off of offs) {
    const evening = eveningOf(off.start);
    // The latest sign-off of an evening wins: it is the one that stuck.
    byEvening.set(evening.getTime(), { ...blank(evening), signOff: off });
  }
  for (const wake of wakes) {
    const evening = addDays(startOfDay(wake.start), -1);
    const night = byEvening.get(evening.getTime());
    if (night && !night.wake && night.signOff && wake.start > night.signOff.start && wake.start.getTime() - night.signOff.start.getTime() < 20 * HOUR) {
      night.wake = wake;
    } else if (!night) {
      byEvening.set(evening.getTime(), { ...blank(evening), wake });
    }
  }
  // A nap belongs to the night it leads into: 3pm Tuesday and 9pm Tuesday both count toward Tuesday night.
  for (const nap of [...sleeps].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const evening = eveningOf(nap.start);
    let night = byEvening.get(evening.getTime());
    if (!night) {
      night = blank(evening);
      byEvening.set(evening.getTime(), night);
    }
    night.naps.push(nap);
  }
  for (const night of byEvening.values()) {
    if (night.signOff && night.wake) {
      night.main = Math.max(0, Math.round((night.wake.start.getTime() - night.signOff.start.getTime()) / MINUTE - latency));
    }
    night.napMinutes = night.naps.reduce(
      (sum, nap) => sum + minutesOutside(nap, night.signOff?.start ?? null, night.wake?.start ?? null, now),
      0,
    );
    night.slept =
      night.main != null ? night.main + night.napMinutes : night.napMinutes >= NIGHT_FROM_ENTRIES ? night.napMinutes : null;
  }
  return [...byEvening.values()].sort((a, b) => a.evening.getTime() - b.evening.getTime());
};

// ---------- the clock ----------

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export const fromMinutes = (minutes: number) => {
  const safe = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export type WakeSource = 'set' | 'learned' | 'profile' | 'default';

/** When you get up: what you set, else what your last wake-ups say, else your quiet-hours end. */
export const usualWake = (nights: Night[], prefs: SleepPrefs, profile: SleepProfile): { time: string; source: WakeSource } => {
  if (prefs.wakeOverride) return { time: prefs.wakeOverride, source: 'set' };
  const recent = nights
    .filter((night) => night.wake)
    .slice(-14)
    .map((night) => night.wake!.start.getHours() * 60 + night.wake!.start.getMinutes())
    .filter((minutes) => minutes >= 180 && minutes <= 780);
  if (recent.length >= 3) return { time: fromMinutes(Math.round(median(recent) / 5) * 5), source: 'learned' };
  if (profile.wakeTime) return { time: profile.wakeTime, source: 'profile' };
  return { time: '08:00', source: 'default' };
};

export const targetMinutes = (prefs: SleepPrefs, profile: SleepProfile) => prefs.targetOverride ?? profile.targetMinutes ?? 450;

/** The next time the clock reads `hhmm`. */
export const nextAt = (hhmm: string, now: Date) => {
  const minutes = toMinutes(hhmm);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(minutes / 60), minutes % 60);
  return at <= now ? addDays(at, 1) : at;
};

// ---------- tonight ----------

export type Phase =
  /** Hours to go before bed. */
  | 'day'
  /** Within three hours of lights-out. */
  | 'evening'
  /** Past lights-out for the full goal, still before the alarm. */
  | 'late'
  /** Signed off and (presumably) asleep. */
  | 'asleep'
  /** Up again after a night. */
  | 'morning';

export type Tonight = {
  phase: Phase;
  wake: Date;
  /** Lights out at this time to get the whole goal. */
  lightsOut: Date;
  target: number;
  latency: number;
  /** Minutes of sleep if you went to bed right now. */
  ifNow: number;
  /** Minutes short of the goal if you went to bed now (0 if none). */
  shortBy: number;
  /** Lights-out times that end on a whole 90-minute cycle, still ahead. */
  cycleTimes: { at: Date; cycles: number }[];
  signOff: Entry | null;
  /** Minutes you'll get from the sign-off you logged, naps today included. */
  projected: number | null;
  /** Minutes napped since this morning; they count toward tonight. */
  napped: number;
  lastNight: Night | null;
};

export const planTonight = (nights: Night[], prefs: SleepPrefs, profile: SleepProfile, now = new Date()): Tonight => {
  const target = targetMinutes(prefs, profile);
  const { time } = usualWake(nights, prefs, profile);
  const latency = prefs.latency;
  const tonightEvening = eveningOf(now).getTime();
  const current = nights.find((night) => night.evening.getTime() === tonightEvening) ?? null;
  const lastEvening = addDays(new Date(tonightEvening), -1).getTime();
  const previous = nights.find((night) => night.evening.getTime() === lastEvening && night.slept != null) ?? null;

  let wake = nextAt(time, now);
  // Signed off and not up yet: the alarm is the one after the sign-off.
  const signOff = current?.signOff && !current.wake ? current.signOff : null;
  if (signOff) wake = nextAt(time, signOff.start);

  const lightsOut = new Date(wake.getTime() - (target + latency) * MINUTE);
  const ifNow = Math.max(0, Math.round((wake.getTime() - now.getTime()) / MINUTE - latency));
  const cycleTimes = [6, 5, 4]
    .map((cycles) => ({ cycles, at: new Date(wake.getTime() - (cycles * 90 + latency) * MINUTE) }))
    .filter((option) => option.at > now);

  const lastWake = nights.filter((night) => night.wake).pop()?.wake ?? null;
  const sinceWake = lastWake ? (now.getTime() - lastWake.start.getTime()) / HOUR : Infinity;

  let phase: Phase;
  if (signOff && now.getTime() - signOff.start.getTime() < 16 * HOUR) phase = 'asleep';
  else if (now >= lightsOut) phase = 'late';
  else if (sinceWake >= 0 && sinceWake < 4) phase = 'morning';
  else if (lightsOut.getTime() - now.getTime() <= 3 * HOUR) phase = 'evening';
  else phase = 'day';

  return {
    phase,
    wake,
    lightsOut,
    target,
    latency,
    ifNow,
    // Today's naps are already in the bank: only the rest has to come from tonight.
    shortBy: Math.max(0, target - ifNow - (current?.napMinutes ?? 0)),
    cycleTimes,
    signOff,
    projected: signOff
      ? Math.max(0, Math.round((wake.getTime() - signOff.start.getTime()) / MINUTE - latency)) + (current?.napMinutes ?? 0)
      : null,
    napped: current?.napMinutes ?? 0,
    lastNight: previous,
  };
};

// ---------- writing markers ----------

const markerDraft = (kind: MarkerKind, at: Date, note: string): EntryDraft => ({
  description: kind,
  start: at,
  end: new Date(at.getTime() + 1000),
  projectId: null,
  tagIds: [],
  billable: false,
  notes: note,
});

/**
 * Log or move a marker. A sign-off replaces the one already logged for the
 * same evening (so 00:40 updates last night, not tonight); a wake-up replaces
 * the one for the same morning.
 */
export const logMarker = async (kind: MarkerKind, at: Date, markers: Entry[], note?: string) => {
  const sameSlot = (entry: Entry) =>
    entry.description === kind &&
    (kind === 'Sign-off'
      ? eveningOf(entry.start).getTime() === eveningOf(at).getTime() && isBedtime(entry.start) === isBedtime(at)
      : startOfDay(entry.start).getTime() === startOfDay(at).getTime());
  const existing = markers.find(sameSlot);
  const draft = markerDraft(kind, at, note ?? (kind === 'Wake-up' ? 'Wake-up logged.' : 'Sign-off logged.'));
  if (existing) await updateEntry(existing, draft);
  else await createEntry(draft);
  announce();
};

/** A nap (or an early few hours) as an ordinary time entry, so it shows on the calendar too. */
export const logNap = async (start: Date, end: Date, title = 'Nap') => {
  await createEntry({
    description: title,
    start,
    end,
    projectId: null,
    tagIds: [],
    billable: false,
    notes: 'Logged from the Sleep page.',
  });
  announce();
};

// ---------- words ----------

export const hm = (minutes: number) => {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
};

export const at = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Log a marker from somewhere that has no markers loaded (the command palette). */
export const logMarkerNow = async (kind: MarkerKind, when = new Date(), note?: string) => {
  const day = startOfDay(when);
  const markers = (await fetchEntries(addDays(day, -1), addDays(day, 2))).filter(isMarker);
  await logMarker(kind, when, markers, note);
};
