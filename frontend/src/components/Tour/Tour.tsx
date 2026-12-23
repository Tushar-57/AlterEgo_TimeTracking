import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass, List, X } from 'lucide-react';
import { useToast } from '../../hooks/use-toast';
import { cn } from '../../lib/utils';
import { TOUR_STOPS } from './tourStops';
import { endTour, FINISH, goToStop, startTour, useTour, WELCOME } from './tourStore';

const GAP = 14;
const EDGE = 12;
const PHONE = 768;
const TOP_BAR = 72;
/** How long a page gets to draw the thing we point at before the card stops waiting for it. */
const PATIENCE_MS = 1500;

type Box = { top: number; left: number; width: number; height: number };
type Layout = { light: Box | null; card: { top: number; left: number } };

const isPhone = () => window.innerWidth < PHONE;

/** The same thing can exist twice (sidebar and bottom bar); take the one on screen. */
const findTarget = (name: string): HTMLElement | null =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].find((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.right > 0 && box.left < window.innerWidth;
  }) ?? null;

const bringIntoView = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();
  const top = isPhone() ? TOP_BAR : EDGE;
  if (box.top >= top && box.bottom <= window.innerHeight * 0.6) return;
  // Something fixed to the window does not move when the page scrolls, though
  // the menu it is in may be scrolled itself.
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (getComputedStyle(node).position === 'fixed') {
      element.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  window.scrollBy({ top: box.top - top - GAP });
};

const litArea = (element: HTMLElement): Box | null => {
  const box = element.getBoundingClientRect();
  const top = Math.max(box.top - 6, 4);
  const left = Math.max(box.left - 6, 4);
  const bottom = Math.min(box.bottom + 6, window.innerHeight - 4);
  const right = Math.min(box.right + 6, window.innerWidth - 4);
  return bottom - top > 8 && right - left > 8 ? { top, left, width: right - left, height: bottom - top } : null;
};

const placeCard = (light: Box | null, width: number, height: number): Layout['card'] => {
  const maxLeft = window.innerWidth - width - EDGE;
  const maxTop = window.innerHeight - height - EDGE;
  const clamp = (value: number, max: number) => Math.max(EDGE, Math.min(value, max));
  if (!light) return { top: clamp((window.innerHeight - height) / 2, maxTop), left: clamp((window.innerWidth - width) / 2, maxLeft) };

  const below = light.top + light.height + GAP;
  const above = light.top - height - GAP;
  if (below <= maxTop) return { top: below, left: clamp(light.left, maxLeft) };
  if (above >= EDGE) return { top: above, left: clamp(light.left + light.width - width, maxLeft) };
  const right = light.left + light.width + GAP;
  if (right <= maxLeft) return { top: clamp(light.top, maxTop), left: right };
  const left = light.left - width - GAP;
  if (left >= EDGE) return { top: clamp(light.top, maxTop), left };
  // Nothing beside it is big enough: sit over its far corner.
  return { top: maxTop, left: maxLeft };
};

const sameLayout = (a: Layout | null, b: Layout) => JSON.stringify(a) === JSON.stringify(b);

/** Walks someone new round every page. Runs over the app, so it sees the real thing. */
export const Tour = () => {
  const at = useTour((state) => state.at);
  return at === null ? null : <RunningTour at={at} />;
};

const RunningTour = ({ at }: { at: number }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { toast } = useToast();
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const stop = TOUR_STOPS[at];
  const path = stop?.path ?? '/dashboard';

  // Go to the stop's page. If the page then changes by some other hand, such as
  // the Back button, they have left the tour.
  const arrivedAt = useRef<number | null>(null);
  useEffect(() => {
    if (pathname === path) {
      arrivedAt.current = at;
    } else if (arrivedAt.current === at) {
      endTour();
    } else {
      navigate(path, { replace: true });
    }
  }, [at, path, pathname, navigate]);

  // Follow the target every frame: pages load, grow and scroll under the tour.
  useLayoutEffect(() => {
    const started = performance.now();
    let seen: HTMLElement | null = null;
    let frame = 0;
    const follow = () => {
      const phone = isPhone();
      const name = stop && ((phone && stop.phone?.target) || stop.target);
      const onPage = window.location.pathname === path;
      const target = name && onPage ? findTarget(name) : null;
      if (target && target !== seen) {
        seen = target;
        bringIntoView(target);
      }
      const card = cardRef.current;
      if (card && (target || !name || performance.now() - started > PATIENCE_MS)) {
        const light = target ? litArea(target) : null;
        const next: Layout = { light, card: placeCard(light, card.offsetWidth, card.offsetHeight) };
        setLayout((now) => (sameLayout(now, next) ? now : next));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [stop, path]);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [at, listOpen]);

  const move = (next: number) => {
    setListOpen(false);
    goToStop(next);
  };

  const openPages = (to: string) => {
    endTour();
    navigate(to);
  };

  const leave = () => {
    endTour();
    toast({ title: 'Tour closed', description: 'Pick “Show me around” in the menu to see it again.' });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    // The page behind has one-key shortcuts of its own.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (listOpen) setListOpen(false);
      else leave();
    } else if (event.key === 'ArrowRight' && stop && !listOpen) {
      move(at + 1);
    } else if (event.key === 'ArrowLeft' && !listOpen && at > 0) {
      move(at - 1);
    } else if (event.key === 'Tab') {
      const stops = cardRef.current?.querySelectorAll<HTMLElement>('button');
      if (!stops?.length) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const inside = document.activeElement;
      if (event.shiftKey ? inside === first || inside === titleRef.current : inside === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  };

  const light = layout?.light ?? null;
  // See-through rather than hidden until it has a place: a hidden card cannot take the focus.
  const cardStyle: CSSProperties = layout ? { top: layout.card.top, left: layout.card.left } : { opacity: 0, top: 0, left: 0 };

  return (
    // Holding the mouse down on the dimmed page must not take the focus out of the card.
    <div className="fixed inset-0 z-[80]" onMouseDown={(event) => !cardRef.current?.contains(event.target as Node) && event.preventDefault()}>
      {light ? (
        <div
          aria-hidden="true"
          className="fixed rounded-2xl ring-2 ring-primary transition-all duration-200 motion-reduce:transition-none"
          style={{ ...light, boxShadow: '0 0 0 100vmax rgb(8 8 20 / 0.62)' }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-[rgb(8_8_20_/_0.62)]" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        onKeyDown={onKeyDown}
        style={cardStyle}
        className="fixed flex max-h-[calc(100dvh-1.5rem)] w-[min(23rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-border bg-card p-5 text-foreground shadow-2xl"
      >
        {at === WELCOME ? (
          <>
            <span className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-primary/15 text-primary" aria-hidden="true">
              <Compass className="h-5 w-5" />
            </span>
            <Title innerRef={titleRef}>You’re in. Want a look around?</Title>
            <p className="mt-2 text-sm text-muted-foreground">
              A few minutes, every page, and you can stop at any point. It’s in the menu as “Show me around” if you’d rather do it later.
            </p>
            <div className="mt-5 flex gap-2">
              <TourButton onClick={endTour}>Not now</TourButton>
              <TourButton primary onClick={startTour}>Show me around</TourButton>
            </div>
          </>
        ) : at === FINISH ? (
          <>
            <Title innerRef={titleRef}>That’s everything</Title>
            <p className="mt-2 text-sm text-muted-foreground">
              Best way to begin: start a timer for the next thing you do. The rest fills in from there.
            </p>
            <div className="mt-5 flex gap-2">
              <TourButton onClick={endTour}>Close</TourButton>
              <TourButton
                primary
                onClick={() => {
                  endTour();
                  navigate('/timer');
                }}
              >
                Start a timer
              </TourButton>
            </div>
          </>
        ) : listOpen ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-3">
              <Title innerRef={titleRef}>Jump to</Title>
              <IconButton label="Back to the tour" onClick={() => setListOpen(false)}><X className="h-4 w-4" /></IconButton>
            </div>
            <StopList at={at} onPick={move} />
          </>
        ) : (
          <>
            <div className="-mr-2 -mt-2 mb-1 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {stop.group} · {at + 1} of {TOUR_STOPS.length}
              </span>
              <span className="flex">
                <IconButton label="All stops" onClick={() => setListOpen(true)}><List className="h-4 w-4" /></IconButton>
                <IconButton label="Close the tour" onClick={leave}><X className="h-4 w-4" /></IconButton>
              </span>
            </div>
            <div aria-live="polite" className="min-h-0 overflow-y-auto">
              <Title innerRef={titleRef}>{stop.title}</Title>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{(isPhone() && stop.phone?.body) || stop.body}</p>
              {stop.points && (
                <dl className="mt-3 space-y-1.5 text-sm">
                  {stop.points.map((point) => (
                    <div key={point.name} className="flex gap-3">
                      <dt className="w-16 shrink-0 font-medium text-foreground">{point.name}</dt>
                      <dd className="text-muted-foreground">{point.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            <div className="mt-5 flex gap-2">
              {at > 0 && (
                <TourButton onClick={() => move(at - 1)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                </TourButton>
              )}
              {stop.opens && <TourButton onClick={() => move(at + 1)}>Skip</TourButton>}
              <TourButton primary onClick={() => (stop.opens ? openPages(stop.opens.path) : move(at + 1))}>
                {stop.opens?.label ?? (at + 1 < TOUR_STOPS.length ? `Next: ${TOUR_STOPS[at + 1].name}` : 'Finish')}
              </TourButton>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const StopList = ({ at, onPick }: { at: number; onPick: (at: number) => void }) => {
  const groups = [...new Set(TOUR_STOPS.map((stop) => stop.group))];
  return (
    <div className="-mx-2 min-h-0 overflow-y-auto">
      {groups.map((group) => (
        <div key={group} className="mb-2">
          <p className="px-2 pb-1 pt-2 text-xs text-muted-foreground">{group}</p>
          {TOUR_STOPS.map((stop, index) =>
            stop.group === group ? (
              <button
                key={stop.name}
                type="button"
                aria-current={index === at ? 'step' : undefined}
                onClick={() => onPick(index)}
                className={cn(
                  'flex min-h-10 w-full items-center rounded-lg px-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  index === at ? 'font-semibold text-primary' : 'text-foreground',
                )}
              >
                {stop.name}
              </button>
            ) : null,
          )}
        </div>
      ))}
    </div>
  );
};

const Title = ({ children, innerRef }: { children: ReactNode; innerRef: React.Ref<HTMLHeadingElement> }) => (
  <h2 id="tour-title" ref={innerRef} tabIndex={-1} className="text-balance text-lg font-semibold leading-snug focus:outline-none">
    {children}
  </h2>
);

const TourButton = ({ primary = false, onClick, children }: { primary?: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
      primary ? 'flex-1 bg-primary text-primary-foreground hover:bg-primary/90' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
    )}
  >
    {children}
  </button>
);

const IconButton = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    {children}
  </button>
);
