import assert from "node:assert/strict";
import test from "node:test";
import Matter from "matter-js";
import { compoundBody, traceOutline } from "../src/app/emoji-outline.ts";

const { Bodies, Body, Query, Vertices } = Matter;

function mask(alpha) {
  const width = 64;
  const height = 48;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data[(y * width + x) * 4 + 3] = alpha(x, y);
    }
  }
  return traceOutline({ data, width, height });
}

test("transparent pixels and soft shadows do not create collision surfaces", () => {
  assert.deepEqual(mask(() => 32), { parts: [], path: "" });
  const { parts } = mask((x, y) => x >= 8 && x < 32 && y >= 8 && y < 40 ? 255 : 32);
  assert.equal(parts.length, 1);
  const body = compoundBody(parts);
  assert.equal(Query.point([body], { x: 12, y: 23 }).length, 1);
  assert.equal(Query.point([body], { x: 34, y: 23 }).length, 0);
});

test("a concave notch stays open to other bodies", () => {
  const { parts } = mask((x, y) => {
    const inside = x >= 4 && x < 60 && y >= 4 && y < 44;
    const notch = x >= 16 && x < 48 && y < 32;
    return inside && !notch ? 255 : 0;
  });
  assert.ok(parts.every((p) => Vertices.isConvex(p) && Vertices.area(p, true) > 0));
  const body = compoundBody(parts);
  const probe = Bodies.circle(32, 20, 5);
  assert.equal(Query.collides(probe, [body]).length, 0);
  Body.setPosition(probe, { x: 32, y: 29 });
  assert.equal(Query.collides(probe, [body]).length, 1);
});

test("holes and detached details stay aligned when scaled, rotated and moved", () => {
  const { parts, path } = mask((x, y) => {
    const r = Math.hypot(x - 24, y - 24);
    const dot = Math.hypot(x - 56, y - 12) < 5;
    return (r >= 9 && r < 20) || dot ? 255 : 0;
  });
  assert.equal(path.split("M").length - 1, 3);
  const body = compoundBody(parts);
  const origin = { ...body.position };
  Body.scale(body, 0.65, 0.65);
  Body.setAngle(body, Math.PI / 2);
  Body.setPosition(body, { x: 90, y: 70 });
  const hit = (x, y) => Query.point([body], {
    x: 90 - (y - origin.y) * 0.65,
    y: 70 + (x - origin.x) * 0.65,
  }).length;
  assert.equal(hit(24, 24), 0);
  assert.equal(hit(38, 24), 1);
  assert.equal(hit(48, 15), 0);
  assert.equal(hit(56, 12), 1);
});
