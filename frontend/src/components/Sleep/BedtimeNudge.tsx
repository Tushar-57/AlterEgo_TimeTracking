import { Link } from 'react-router-dom';
import { Moon } from 'lucide-react';
import { MINUTE, at, hm } from './sleepModel';
import { useSleep } from './useSleep';

/**
 * A quiet line in a page header once the evening starts: how long until
 * lights-out, or what sleeping now would get you. Nothing during the day.
 */
export const BedtimeNudge = () => {
  const { tonight: plan, now, snooze } = useSleep(10);
  if (plan.phase !== 'evening' && plan.phase !== 'late') return null;

  let text: string;
  if (snooze) text = `Signing off at ${at(new Date(snooze.at))}`;
  else if (plan.phase === 'evening') text = `Lights out in ${hm((plan.lightsOut.getTime() - now.getTime()) / MINUTE)} for ${hm(plan.target)}`;
  else if (plan.ifNow > 0) text = `Sleep now: ${hm(plan.ifNow)} before ${at(plan.wake)}`;
  else return null;

  return (
    <Link
      to="/sleep"
      className="inline-flex items-center gap-1.5 rounded-full border border-[#e9c98a]/30 bg-[#1d2147]/60 px-3 py-1 text-xs font-medium text-[#f3e3bd] transition-colors hover:bg-[#1d2147]"
    >
      <Moon className="h-3.5 w-3.5" />
      <span className="tabular-nums">{text}</span>
    </Link>
  );
};
