// Hintergrund-Animation hinter dem Chatverlauf:
//
// - ein paar blasse Eintagsfliegen steigen langsam auf, schaukeln leicht und verblassen
// - ab und zu fliegt eine einzelne Fliege quer durch und zieht eine Punktspur hinter
//   sich her, die langsam verblasst (wie die Nachrichten hier)
//
// Dezent gehalten: niedrige Deckkraft, max. 30 Bilder/s, pausiert automatisch in
// Hintergrund-Tabs (requestAnimationFrame), und bei "Bewegung reduzieren" im System
// gibt es nur ein ruhiges Standbild. Farben kommen aus dem CSS (--fly-rgb, --fly-strength),
// damit hell/dunkel automatisch passt.

// Gleiche Zeichnung wie das Logo (24er-Raster): Körper, Schwanzfäden, Flügel; Kopf separat
const FLY = new Path2D(
  'M6.4 15c3.6.6 7.6 0 10.6-2.5M17 12.5c2-2.1 3.4-4.7 4.3-7.7M17 12.5c2.4-.9 4.4-2.1 5.8-3.7' +
    'M8.2 14.8c.4-4.8 2.4-8.4 5.2-10-.2 3.8-1.1 7.2-2.6 10.1',
);
const WING = new Path2D('M8.2 14.8c.4-4.8 2.4-8.4 5.2-10-.2 3.8-1.1 7.2-2.6 10.1');
/** In welche Richtung der Kopf in der Zeichnung zeigt (vom Hinterleib zum Kopf). */
const HEAD = Math.atan2(15 - 12.5, 6.4 - 17);
/** Mittelpunkt der Zeichnung, um den gedreht wird. */
const CENTER_X = 13.6;
const CENTER_Y = 11;
const UP = -Math.PI / 2;
const FRAME_MS = 1000 / 30;

interface Riser {
  x: number;
  y: number;
  speed: number;
  scale: number;
  phase: number;
  /** gespiegelt = Kopf zeigt nach rechts oben statt links oben */
  mirror: boolean;
}

interface Flyer {
  t: number; // Fortschritt 0..1
  duration: number; // Sekunden
  y0: number;
  amp: number;
  dir: 1 | -1;
  emit: number;
}

interface Dot {
  x: number;
  y: number;
  life: number; // 1 -> 0
}

const clamp = (v: number, min = 0, max = 1): number => Math.min(max, Math.max(min, v));

export function startBackground(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const ctx = context;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let w = 0;
  let h = 0;
  let color = '93 202 165';
  let strength = 1;
  let risers: Riser[] = [];
  let flyer: Flyer | null = null;
  let nextFlyer = 5 + Math.random() * 6;
  let dots: Dot[] = [];
  let time = 0;
  let last = performance.now();
  let raf = 0;

  function readColors(): void {
    const style = getComputedStyle(canvas);
    color = style.getPropertyValue('--fly-rgb').trim() || color;
    strength = parseFloat(style.getPropertyValue('--fly-strength')) || 1;
  }

  function newRiser(anywhere: boolean): Riser {
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : h + 20 + Math.random() * 60,
      speed: 7 + Math.random() * 7,
      scale: 0.9 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      mirror: Math.random() < 0.5,
    };
  }

  /** Zeichnet eine Fliege so, dass ihr Kopf in Richtung headAngle zeigt. */
  function drawFly(x: number, y: number, scale: number, alpha: number, headAngle: number, mirror: boolean): void {
    if (alpha <= 0.005) return;
    ctx.save();
    ctx.translate(x, y);
    // gespiegelt zeigt der Kopf in der Zeichnung nach rechts (π − HEAD)
    ctx.rotate(headAngle - (mirror ? Math.PI - HEAD : HEAD));
    ctx.scale(mirror ? -scale : scale, scale);
    ctx.translate(-CENTER_X, -CENTER_Y);
    ctx.strokeStyle = ctx.fillStyle = `rgb(${color})`;
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;
    ctx.stroke(FLY);
    ctx.beginPath();
    ctx.arc(4.8, 15, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha * 0.18;
    ctx.fill(WING);
    ctx.restore();
  }

  function flyerPosition(f: Flyer): { x: number; y: number; head: number } {
    const span = w + 80;
    const x = f.dir > 0 ? -40 + f.t * span : w + 40 - f.t * span;
    const y = f.y0 + Math.sin(f.t * Math.PI * 2) * f.amp;
    // Kopf folgt der Flugbahn (Ableitung), leicht nach oben geneigt
    const vx = f.dir * span;
    const vy = Math.cos(f.t * Math.PI * 2) * Math.PI * 2 * f.amp;
    const head = Math.atan2(vy, vx) + (f.dir > 0 ? -0.2 : 0.2);
    return { x, y, head };
  }

  function update(dt: number): void {
    time += dt;

    for (let i = 0; i < risers.length; i++) {
      const r = risers[i]!;
      r.y -= r.speed * dt;
      if (r.y < -30) risers[i] = newRiser(false);
    }

    if (!flyer) {
      nextFlyer -= dt;
      if (nextFlyer <= 0) {
        flyer = {
          t: 0,
          duration: (w + 80) / 75,
          y0: h * (0.25 + Math.random() * 0.5),
          amp: 15 + Math.random() * 30,
          dir: Math.random() < 0.5 ? 1 : -1,
          emit: 0,
        };
      }
    } else {
      flyer.t += dt / flyer.duration;
      flyer.emit += dt;
      if (flyer.emit > 0.07) {
        flyer.emit = 0;
        const p = flyerPosition(flyer);
        dots.push({ x: p.x, y: p.y + 3, life: 1 });
      }
      if (flyer.t >= 1) {
        flyer = null;
        nextFlyer = 12 + Math.random() * 18; // selten: alle 12–30 Sekunden
      }
    }

    dots = dots.filter((d) => (d.life -= dt / 3.5) > 0);
  }

  function draw(): void {
    ctx.clearRect(0, 0, w, h);

    // Aufsteigende Fliegen: Kopf zeigt nach oben, leicht zur Seite geneigt
    for (const r of risers) {
      const life = r.y / h; // 1 = unten, 0 = oben
      const fade = clamp((1 - life) * 4) * clamp(life * 3.3);
      const sway = Math.sin(time * 0.8 + r.phase);
      const head = UP + (r.mirror ? 0.3 : -0.3) + sway * 0.12;
      drawFly(r.x + sway * 10, r.y, r.scale, fade * 0.16 * strength, head, r.mirror);
    }

    // Flugspur
    for (const d of dots) {
      ctx.globalAlpha = d.life * 0.28 * strength;
      ctx.fillStyle = `rgb(${color})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (flyer) {
      const p = flyerPosition(flyer);
      drawFly(p.x, p.y, 1.15, 0.34 * strength, p.head, flyer.dir > 0);
    }
  }

  function loop(now: number): void {
    raf = requestAnimationFrame(loop);
    if (now - last < FRAME_MS) return;
    const dt = Math.min(0.1, (now - last) / 1000); // nach Tab-Wechsel nicht springen
    last = now;
    update(dt);
    draw();
  }

  function start(): void {
    cancelAnimationFrame(raf);
    if (reduceMotion.matches) {
      // Standbild: ein paar ruhende Fliegen, keine Bewegung
      flyer = null;
      dots = [];
      draw();
      return;
    }
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = rect.width;
    h = rect.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.max(3, Math.min(10, Math.round((w * h) / 55000)));
    while (risers.length < count) risers.push(newRiser(true));
    risers.length = count;
    draw();
  }

  function onThemeChange(): void {
    readColors();
    draw();
  }

  readColors();
  new ResizeObserver(resize).observe(canvas);
  new MutationObserver(onThemeChange).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onThemeChange);
  reduceMotion.addEventListener('change', start);
  start();
}
