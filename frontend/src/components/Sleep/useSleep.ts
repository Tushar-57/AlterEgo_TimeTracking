import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { useActiveTimer } from '../../store/activeTimer';
import { addDays, fetchEntries, fetchTags, isMarker, startOfDay, type Entry } from '../TimeTracker/timerData';
import {
  SLEEP_EVENT,
  buildNights,
  cachedProfile,
  fetchSleepProfile,
  isSleepEntry,
  loadSleepPrefs,
  loadSnooze,
  planTonight,
  targetMinutes,
  usualWake,
  type SleepPrefs,
  type SleepProfile,
  type Snooze,
} from './sleepModel';

let profilePromise: Promise<SleepProfile> | null = null;
let tagNamesPromise: Promise<Map<number, string>> | null = null;
/** Tag names, once per page load: a #sleep or #nap tag marks an entry as sleep. */
const loadTagNames = () =>
  (tagNamesPromise ??= fetchTags()
    .then((tags) => new Map(tags.map((tag) => [tag.id, tag.name])))
    .catch(() => {
      tagNamesPromise = null;
      return new Map<number, string>();
    }));

/**
 * Everything the sleep views need: the last few weeks of markers turned into
 * nights, the plan for tonight, the snooze, and the settings. Reloads when a
 * marker is logged anywhere in the app.
 */
export const useSleep = (days = 21) => {
  const [markers, setMarkers] = useState<Entry[]>([]);
  const [sleeps, setSleeps] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [prefs, setPrefs] = useState<SleepPrefs>(loadSleepPrefs);
  const [profile, setProfile] = useState<SleepProfile>(cachedProfile);
  const [snooze, setSnooze] = useState<Snooze | null>(loadSnooze);
  const [version, setVersion] = useState(0);
  const externalVersion = useActiveTimer((state) => state.externalVersion);
  const now = useNow(true, 30_000);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    const today = startOfDay(new Date());
    Promise.all([fetchEntries(addDays(today, -days), addDays(today, 2)), loadTagNames()])
      .then(([entries, tagNames]) => {
        if (cancelled) return;
        setMarkers(entries.filter(isMarker));
        setSleeps(entries.filter((entry) => isSleepEntry(entry, tagNames)));
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [days, version, externalVersion]);

  useEffect(() => {
    profilePromise ??= fetchSleepProfile().catch(() => cachedProfile());
    void profilePromise.then(setProfile);
  }, []);

  useEffect(() => {
    const sync = () => {
      setPrefs(loadSleepPrefs());
      setSnooze(loadSnooze());
      reload();
    };
    window.addEventListener(SLEEP_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SLEEP_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [reload]);

  // A nap timer still running keeps counting, so the nights follow the clock too.
  const napRunning = sleeps.some((entry) => entry.running);
  const nights = useMemo(
    () => buildNights(markers, prefs.latency, sleeps, napRunning ? now : Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markers, prefs.latency, sleeps, napRunning && now],
  );
  // The tick can lag a just-logged marker by up to 30s; never plan from a clock behind it.
  const tonight = useMemo(() => planTonight(nights, prefs, profile, new Date(Math.max(now, Date.now()))), [nights, prefs, profile, now]);
  const wake = useMemo(() => usualWake(nights, prefs, profile), [nights, prefs, profile]);

  return {
    loaded,
    failed,
    markers,
    sleeps,
    nights,
    tonight,
    wake,
    target: targetMinutes(prefs, profile),
    prefs,
    profile,
    snooze,
    now: new Date(now),
    reload,
  };
};

export type SleepState = ReturnType<typeof useSleep>;
