/**
 * A short burst of confetti from a point on screen, for finishing something.
 * Small rewards right away make the next start easier. Skipped entirely when
 * the person has asked for reduced motion.
 */

const COLORS = ['hsl(var(--primary))', 'hsl(var(--success))', 'hsl(var(--warning))', '#f472b6', '#38bdf8'];

export const celebrate = (origin?: { x: number; y: number } | Element | null) => {
  if (typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  let x = window.innerWidth / 2;
  let y = window.innerHeight / 3;
  if (origin instanceof Element) {
    const rect = origin.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  } else if (origin) {
    ({ x, y } = origin);
  }

  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:80;overflow:hidden';
  document.body.appendChild(layer);

  const pieces = 28;
  let finished = 0;
  for (let index = 0; index < pieces; index += 1) {
    const piece = document.createElement('span');
    const size = 5 + Math.random() * 5;
    piece.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size * 0.6}px;border-radius:2px;background:${
      COLORS[index % COLORS.length]
    }`;
    layer.appendChild(piece);

    const angle = (Math.PI * 2 * index) / pieces + Math.random() * 0.4;
    const distance = 70 + Math.random() * 90;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 40;
    const animation = piece.animate(
      [
        { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${dx * 1.1}px, ${dy + 90}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 400, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
    );
    animation.onfinish = () => {
      finished += 1;
      if (finished === pieces) layer.remove();
    };
  }
  // In case animations never finish (hidden tab), clean up anyway.
  window.setTimeout(() => layer.remove(), 2500);
};

/** A soft two-note chime, for when a focus block ends. Silent if audio is blocked. */
export const chime = () => {
  try {
    const AudioContextClass =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    [523.25, 783.99].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      const start = context.currentTime + index * 0.22;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.95);
    });
    window.setTimeout(() => void context.close(), 1500);
  } catch {
    // No sound is fine.
  }
};
