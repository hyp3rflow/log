"use client";

import { useEffect, useRef } from "react";
import { css } from "../../styled-system/css";

export default function EmojiRain() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scene.current!;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false;
    let stop: (() => void) | undefined;

    async function update() {
      if (reducedMotion.matches) {
        stop?.();
        stop = undefined;
        return;
      }

      const { startRain } = await import("./emoji-physics");
      if (!disposed && !reducedMotion.matches) stop ??= startRain(element);
    }

    update();
    reducedMotion.addEventListener("change", update);
    return () => {
      disposed = true;
      reducedMotion.removeEventListener("change", update);
      stop?.();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      ref={scene}
      className={css({
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        userSelect: "none",
        "&:not(:empty)": {
          pointerEvents: "auto",
          cursor: "crosshair",
          touchAction: "manipulation",
        },
        "& > span": {
          position: "absolute",
          pointerEvents: "none",
          touchAction: "none",
          cursor: "grab",
          _active: { cursor: "grabbing" },
          _after: {
            content: '""',
            position: "absolute",
            inset: 0,
            clipPath: "var(--outline)",
            pointerEvents: "var(--hit)",
          },
        },
      })}
    />
  );
}
