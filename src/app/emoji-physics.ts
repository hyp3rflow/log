import { Bodies, Body, Bounds, Composite, Engine, Sleeping } from "matter-js";
import { createEmoji } from "./emoji-outline";

const glyphs = [
  ..."😀😎🤓🥳😋🤠🤩🙃😇😴🥹😜🤗🫠🤭😁😂😊😍😮🤔🤪🥸🤯😺",
  ..."🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐣🐙🐡🐥🦄🐲",
  ..."🙈🦝🦉🐧🐤🐔🐢🐝🐌🦀🐠🦔🐍🐞🦋🐳",
  ..."🍎🍊🍋🍉🍇🍓🫐🍑🥝🍒🥥🥑🍅🍏🍐🥭🍈🥦",
  ..."🍔🍩🍪🍙🍣🧁🥨🍥🥞🥯🍞🍜🍛🍰🍮🍬🧇🥟",
  ..."⚽🏀🏈⚾🎾🏐🎱🎯🎨🎲🧶🪩🛟🥁🧩🪀🏉🧸🎈",
  ..."🎃👻👾🤖👽📸📺⏰🧭🛸🔮📀",
  ..."🌞🌝🌚🌏🪐🌸🌻🌼🌺🍀🍄⭐💖💎🌷🌹🌵🌈🍁🌿🌕",
];

// Small, fixed steps keep fast throws and tall stacks stable at any refresh rate.
const step = 1000 / 120;
const random = (min: number, max: number) => min + Math.random() * (max - min);

type Emoji = {
  element: HTMLSpanElement;
  body: Body;
  size: number;
  scale: number;
};

function scaleEmoji(emoji: Emoji, factor: number) {
  const { body } = emoji;
  const inertia = body.inertia;
  Body.scale(body, factor, factor);
  Body.setInertia(body, inertia * factor ** 4);
  emoji.scale *= factor;
}

// A sudden change of aspect ratio can compress a pile until adjacent shapes
// overlap completely. Give each piece room to settle again, from the floor up.
function reflow(bodies: Body[], width: number, height: number) {
  const bottomFirst = (a: Body, b: Body) => b.bounds.max.y - a.bounds.max.y;
  const placed: Body[] = [];
  for (const body of bodies.sort(bottomFirst)) {
    const { min, max } = body.bounds;
    Body.translate(body, {
      x: Math.max(0, -min.x) - Math.max(0, max.x - width),
      y: Math.min(0, height - max.y),
    });
    for (const other of placed) {
      if (Bounds.overlaps(body.bounds, other.bounds)) {
        Body.translate(body, { x: 0, y: other.bounds.min.y - max.y });
      }
    }
    placed.push(body);
    placed.sort(bottomFirst);
  }
}

type Drag = {
  pointerId: number;
  body: Body;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
};

export function startRain(scene: HTMLDivElement) {
  const engine = Engine.create({ enableSleeping: true, positionIterations: 8 });
  const emojis = new Map<HTMLSpanElement, Emoji>();
  const remaining = [...glyphs];
  // Aim for a 50px average diameter on phones. Keep room for manual drops.
  const area = scene.clientWidth * scene.clientHeight;
  const capacity = Math.min(96, Math.max(36, Math.round(area / 5000)));
  const initialCount = Math.round((capacity * 5) / 8);
  const pending: number[] = [];
  let autoLeft = initialCount;
  let lane = Math.random();
  const foreground = [
    ...scene.parentElement!.querySelectorAll("section"),
    ...document.querySelectorAll("nav a"),
  ];
  let textBounds: DOMRect[] = [];
  let walls: Body[] = [];
  let width = 0;
  let height = 0;
  let radius = 0;
  let nextDrop = 0;
  let drag: Drag | undefined;
  let lastMouse: PointerEvent | undefined;
  let frame = 0;
  let lastTime = 0;
  let elapsed = 0;

  function newEmoji() {
    // At capacity, move the oldest emoji back to the top instead of growing the world.
    if (emojis.size >= capacity || !remaining.length) {
      for (const emoji of emojis.values()) {
        if (emoji.body === drag?.body) continue;
        emojis.delete(emoji.element);
        return emoji;
      }
      return;
    }
    const index = Math.floor(Math.random() * remaining.length);
    const image = createEmoji(remaining.splice(index, 1)[0]);
    if (!image) return;
    const emoji = { ...image, scale: 1 };
    const { body } = emoji;
    body.restitution = 0.34;
    body.friction = 0.24;
    body.frictionAir = 0.008;
    body.sleepThreshold = 35;
    scaleEmoji(emoji, (radius * 2 * random(0.7, 1.3)) / emoji.size);
    Composite.add(engine.world, body);
    return emoji;
  }

  function entryIsClear(x: number) {
    // Leave room for the next sprite to enter without overlapping one still
    // crossing the top edge, even after several clicks at the same point.
    const margin = 1.8 * radius;
    const center = Math.max(radius, Math.min(width - radius, x));
    for (const { body } of emojis.values()) {
      const { bounds } = body;
      if (bounds.min.y < 0 && bounds.min.x < center + margin && bounds.max.x > center - margin) {
        return false;
      }
    }
    return true;
  }

  function drop(x: number, automatic = false) {
    const emoji = newEmoji();
    if (!emoji) return;
    const { body, element } = emoji;
    Sleeping.set(body, false);
    Body.setAngle(body, random(-0.4, 0.4));
    const left = body.position.x - body.bounds.min.x;
    const right = body.bounds.max.x - body.position.x;
    Body.setPosition(body, {
      x: Math.max(left, Math.min(width - right, x)),
      y: body.position.y - body.bounds.max.y,
    });
    Body.setVelocity(body, { x: automatic ? random(-2, 2) : 0, y: random(3, 6) });
    Body.setAngularVelocity(body, random(-0.03, 0.03));
    emojis.set(element, emoji);
    scene.append(element);
  }

  function click(event: MouseEvent) {
    if (event.target !== scene || event.button !== 0 || drag || !width) return;
    if (pending.length >= capacity) return;
    pending.push(event.clientX / width);
    wake();
  }

  function render() {
    let moving = false;
    for (const [span, { body, size, scale }] of emojis) {
      moving ||= !body.isSleeping;
      const { x, y } = body.position;
      const r = (size * scale) / 2;
      span.style.transform =
        `translate3d(${x}px, ${y}px, 0) rotate(${body.angle}rad) scale(${scale})`;

      // Keep the original text and dots legible without an opaque panel.
      let distance = 3 * r;
      for (const rect of textBounds) {
        const gap = Math.max(rect.left - x, x - rect.right, rect.top - y, y - rect.bottom);
        distance = Math.min(distance, gap);
      }
      const fade = Math.max(0, (distance / r - 0.85) / 2.15);
      const faint = body === drag?.body ? 0.32 : 0.04 + Math.min(0.07, body.speed * 0.006);
      span.style.opacity = String(faint + (1 - faint) * fade);
      span.style.setProperty("--hit", fade > 0.1 ? "auto" : "none");
    }
    return moving;
  }

  function tick(time: number) {
    frame = 0;
    elapsed += Math.min(time - lastTime, 50);
    lastTime = time;
    while (elapsed >= step) {
      elapsed -= step;
      const now = engine.timing.timestamp;
      if (pending.length && entryIsClear(pending[0] * width)) {
        drop(pending.shift()! * width);
      } else if (autoLeft && now >= nextDrop) {
        // Advance by a golden-ratio stride so successive drops use different lanes.
        lane = (lane + 0.618 + random(-0.06, 0.06)) % 1;
        if (entryIsClear(lane * width)) {
          drop(lane * width, true);
          autoLeft--;
          nextDrop = now + random(1000, 2400) / initialCount;
        }
      }
      if (drag) {
        const { body, x, y } = drag;
        const dx = x - body.position.x;
        const dy = y - body.position.y;
        const pull = Math.min(0.32, radius / Math.hypot(dx, dy));
        Sleeping.set(body, false);
        Body.setVelocity(body, { x: dx * pull, y: dy * pull });
      }
      Engine.update(engine, step);
    }
    const moving = render();
    if (autoLeft || pending.length || drag || moving) {
      frame = requestAnimationFrame(tick);
    }
  }

  function wake() {
    for (const { body } of emojis.values()) Sleeping.set(body, false);
    if (!frame) {
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function measureText() {
    textBounds = foreground.map((element) => element.getBoundingClientRect());
    render();
  }

  function resize() {
    const w = scene.clientWidth;
    const h = scene.clientHeight;
    if (!w || !h || (w === width && h === height)) return;

    // At capacity the pile occupies roughly half of the viewport.
    const r = Math.sqrt((w * h * 0.39) / (Math.PI * capacity));
    const sx = width ? w / width : 1;
    const sy = height ? h / height : 1;
    for (const emoji of emojis.values()) {
      const { body } = emoji;
      scaleEmoji(emoji, r / radius);
      Body.setPosition(body, { x: body.position.x * sx, y: body.position.y * sy });
    }
    if (Math.max(sx, sy) > Math.min(sx, sy) * 1.2) {
      reflow(Array.from(emojis.values(), ({ body }) => body), w, h);
    }
    const ceiling = Math.min(-4 * r, ...Array.from(emojis.values(), ({ body }) => body.bounds.min.y));
    width = w;
    height = h;
    radius = r;
    // Excessive gravity prevents the bottom layers from going to sleep on tall displays.
    engine.gravity.y = Math.min(height / 550, 2.1);
    Composite.remove(engine.world, walls);
    walls = [
      Bodies.rectangle(w / 2, h + 100, w + 400, 200, { isStatic: true }),
      Bodies.rectangle(w / 2, ceiling - 100, w + 400, 200, { isStatic: true }),
      Bodies.rectangle(-100, 0, 200, 4 * h, { isStatic: true }),
      Bodies.rectangle(w + 100, 0, 200, 4 * h, { isStatic: true }),
    ];
    Composite.add(engine.world, walls);
    wake();
  }

  function grab(event: PointerEvent) {
    const span = event.target as HTMLSpanElement;
    const body = emojis.get(span)?.body;
    if (!body || drag || event.button !== 0) return;
    const { clientX: x, clientY: y, pointerId } = event;
    lastMouse = undefined;
    drag = { body, pointerId, startX: x, startY: y, x, y, moved: false };
    span.setPointerCapture(pointerId);
    wake();
  }

  function brush(event: PointerEvent) {
    if (event.pointerType !== "mouse" || event.buttons) return;
    const prev = lastMouse;
    lastMouse = event;
    if (!prev || event.timeStamp - prev.timeStamp > 80) return;

    // Measure CSS pixels per millisecond so only quick swipes stir the pile.
    const dx = event.clientX - prev.clientX;
    const distance = Math.hypot(dx, event.clientY - prev.clientY);
    const speed = distance / Math.max(8, event.timeStamp - prev.timeStamp);
    const body = emojis.get(event.target as HTMLSpanElement)?.body;
    if (!body || body.speed > 1 || speed < 0.35) return;
    const push = Math.min(5 * speed, 6);
    Body.setVelocity(body, { x: (dx / distance) * push, y: -push });
    wake();
  }

  function move(event: PointerEvent) {
    if (!drag) return brush(event);
    if (event.pointerId !== drag.pointerId) return;
    drag.x = Math.max(0, Math.min(width, event.clientX));
    drag.y = Math.max(0, Math.min(height, event.clientY));
    drag.moved ||= Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 5;
  }

  function bounce({ x, y }: Body["position"]) {
    for (const { body } of emojis.values()) {
      const dx = body.position.x - x;
      const dy = body.position.y - y;
      const power = 1 - Math.hypot(dx, dy) / (radius * 5);
      if (power <= 0) continue;
      Body.setVelocity(body, {
        x: (dx / radius + random(-1, 1)) * power * 5,
        y: -Math.sqrt(height * engine.gravity.y) * 0.53 * power,
      });
      Body.setAngularVelocity(body, random(-0.16, 0.16) * power);
    }
  }

  function release(event: PointerEvent | FocusEvent) {
    if (!drag || ("pointerId" in event && event.pointerId !== drag.pointerId)) return;
    if (event.type === "pointerup" && !drag.moved) bounce(drag.body.position);
    drag = undefined;
    wake();
  }

  const observer = new ResizeObserver(() => {
    resize();
    measureText();
  });
  observer.observe(scene);
  foreground.forEach((element) => observer.observe(element));
  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener("scroll", measureText, { signal });
  window.addEventListener("blur", release, { signal });
  scene.addEventListener("click", click, { signal });
  scene.addEventListener("pointerdown", grab, { signal });
  scene.addEventListener("pointermove", move, { signal });
  scene.addEventListener("pointerup", release, { signal });
  scene.addEventListener("pointercancel", release, { signal });
  scene.addEventListener("lostpointercapture", release, { signal });

  return () => {
    observer.disconnect();
    listeners.abort();
    cancelAnimationFrame(frame);
    Engine.clear(engine);
    scene.replaceChildren();
  };
}
