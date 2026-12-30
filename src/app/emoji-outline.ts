import { contours } from "d3-contour";
import earcut from "earcut";
import Matter, { type Vector } from "matter-js";
import simplify from "simplify-js";

const { Body, Vertices } = Matter;

// Matter only collides convex polygons. Join adjacent triangles where doing
// so keeps the boundary convex, avoiding a separate body for every triangle.
function convexParts(rings: Vector[][]) {
  if (rings.length === 1 && Vertices.isConvex(rings[0])) {
    return [Vertices.clockwiseSort(rings[0])];
  }

  const points: Vector[] = [];
  const holes: number[] = [];
  for (const ring of rings) {
    if (points.length) holes.push(points.length);
    points.push(...ring);
  }

  const indices = earcut(points.flatMap(({ x, y }) => [x, y]), holes);
  const triangles: Vector[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = indices.slice(i, i + 3).map((index) => points[index]);
    if (Vertices.area(triangle, false) > 0.001) triangles.push(triangle);
  }

  const parts: Vector[][] = [];
  while (triangles.length) {
    const polygon = triangles.pop()!;
    for (let i = triangles.length - 1; i >= 0; i--) {
      const triangle = triangles[i];
      const edge = polygon.findIndex((v, j) =>
        triangle.includes(v) && triangle.includes(polygon[(j + 1) % polygon.length])
      );
      if (edge < 0) continue;
      const tip = triangle.find((point) => !polygon.includes(point));
      if (!tip) continue;
      polygon.splice(edge + 1, 0, tip);
      if (!Vertices.isConvex(polygon)) {
        polygon.splice(edge + 1, 1);
        continue;
      }
      triangles.splice(i, 1);
      i = triangles.length;
    }
    parts.push(polygon);
  }
  return parts;
}

export function traceOutline({ data, width, height }: ImageData) {
  const alpha = new Array<number>(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];

  // Marching squares returns an outer ring and any holes for each island.
  const mask = contours().size([width, height]).contour(alpha, 128);
  const parts: Vector[][] = [];
  const paths: string[] = [];
  for (const polygon of mask.coordinates) {
    const rings = polygon.map((ring) => {
      const points = ring.map(([x, y]) => ({ x, y }));
      return simplify(points, 0.5, true).slice(0, -1);
    });
    if (rings[0].length < 3) continue;
    const valid = rings.filter((ring) => ring.length >= 3);
    parts.push(...convexParts(valid));
    for (const ring of valid) {
      paths.push("M" + ring.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + "Z");
    }
  }
  return { parts, path: paths.join("") };
}

export function compoundBody(parts: Vector[][]) {
  // Keep the parts in the original image coordinates, including disconnected details.
  const pieces = parts.map((vertices) =>
    Body.create({ vertices, position: Vertices.centre(vertices) })
  );
  if (pieces.length === 1) return pieces[0];

  const body = Body.create({ parts: pieces });
  // Account for the distance of each piece from the common centre of mass.
  // Matter scales polygon moments of inertia by four.
  let inertia = 0;
  for (const piece of pieces) {
    const dx = piece.position.x - body.position.x;
    const dy = piece.position.y - body.position.y;
    inertia += piece.inertia + 4 * piece.mass * (dx * dx + dy * dy);
  }
  Body.setInertia(body, inertia);
  return body;
}

export function createEmoji(glyph: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  canvas.textContent = glyph;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  // Render only once. This same bitmap is displayed and sampled on every platform.
  ctx.font = '128px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  const metrics = ctx.measureText(glyph);
  const left = (canvas.width + metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2;
  const baseline = (canvas.height + metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
  ctx.shadowColor = "rgba(30, 20, 15, 0.16)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.fillText(glyph, left, baseline);
  const { parts, path } = traceOutline(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (!parts.length) return;

  const body = compoundBody(parts);
  const { x, y } = body.position;
  const { min, max } = body.bounds;
  const size = Math.max(max.x - min.x, max.y - min.y);
  const element = document.createElement("span");
  element.append(canvas);
  element.style.width = `${canvas.width}px`;
  element.style.height = `${canvas.height}px`;
  element.style.left = `${-x}px`;
  element.style.top = `${-y}px`;
  element.style.transformOrigin = `${x}px ${y}px`;
  element.style.setProperty("--outline", `path(evenodd, "${path}")`);
  return { body, element, size };
}
