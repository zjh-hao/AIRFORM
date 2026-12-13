// Coordinates are in a 1000 × 430 sketchbook. Keep the wobble of each stroke
// fixed across frames, including those drawn before a resize.
export const ink = '#293b43';
export const paper = '#fcf8ed';
export const clamp = n => Math.max(0, Math.min(1, n));

export function sketchbook() {
  let seed = 4321;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const range = (a, b) => a + (b - a) * random();
  const layers = [];
  let current;

  function layer(start, end) {
    current = { start, end, paths: [], length: 0 };
    layers.push(current);
  }

  function trace(points, fill, width, color, closed) {
    const path = new Path2D();
    const coords = [points[0], points[1], 0];
    let x = points[0], y = points[1], length = 0;
    path.moveTo(x, y);
    function segment(a, b) {
      length += Math.hypot(a - x, b - y);
      coords.push(a, b, length);
      path.lineTo(a, b);
      x = a;
      y = b;
    }
    for (let i = 2; i < points.length + (closed ? 2 : 0); i += 2) {
      const a = points[i % points.length], b = points[(i + 1) % points.length];
      const x0 = x, y0 = y, dx = a - x, dy = b - y;
      const count = Math.floor(Math.hypot(dx, dy) / 5);
      const bow = range(-1, 1) * Math.min(2, count * .09);
      for (let j = 1; j < count; j++) {
        const t = j / count;
        segment(x0 + dx * t + range(-.48, .48), y0 + dy * t + Math.sin(t * Math.PI) * bow + range(-.6, .6));
      }
      segment(a, b);
    }
    if (closed) path.closePath();
    // Spend more drawing time on silhouettes than on the small hatch marks.
    const weight = Math.min(850, length) * (width ? 1 : .5);
    current.paths.push({ path, coords, length, width: width * range(.85, 1.14), color, fill, at: current.length, weight });
    current.length += weight;
  }

  const line = (points, width = 2, color = ink) => trace(points, null, width, color, false);
  const shape = (points, fill, width = 2, color = ink) => trace(points, fill, width, color, true);
  const box = (x, y, w, h, fill, width, color) => shape([x,y,x+w,y,x+w,y+h,x,y+h], fill, width, color);
  function oval(x, y, rx, ry, fill, width = 2, color = ink, angle = 0) {
    const points = [];
    const n = Math.max(12, Math.round((rx + ry) * 1.1));
    const c = Math.cos(angle), s = Math.sin(angle);
    for (let i = 0; i < n; i++) {
      const r = range(.974, 1.026);
      const u = Math.cos(i / n * Math.PI * 2) * r * rx;
      const v = Math.sin(i / n * Math.PI * 2) * r * ry;
      points.push(x + u * c - v * s, y + u * s + v * c);
    }
    shape(points, fill, width, color);
  }

  function star(x, y, r, fill) {
    shape([x-r,y,x-2,y-2,x,y-r*1.4,x+2,y-2,x+r,y,x+2,y+2,x,y+r*1.4,x-2,y+2], fill, 1.2);
  }

  function cloud(x, y, s) {
    const edge = [-83,1,-59,-2,-56,-8,-48,-11,-40,-10,-37,-18,-30,-24,-21,-25,-15,-23,
      -12,-32,-3,-40,7,-43,18,-41,27,-34,31,-25,30,-19,38,-23,48,-21,54,-15,55,-10,64,-10,70,-4,94,-3];
    const points = edge.map((v,i) => (i % 2 ? y : x) + v*s);
    shape(points, '#fffdf6', 0);
    line(points, 1.7, '#506978');
    line([x-63*s,y+6,x+37*s,y+4], 2, '#83bac9');
    line([x-24*s,y+11,x+8*s,y+10], 1.3, '#6c96aa');
    line([x-10*s,y-15*s,x-5*s,y-20*s,x+3*s,y-22*s], 1.3, '#80afbb');
  }

  return { layer, layers, line, shape, oval, box, random, range, cloud, star };
}

function stroke(ctx, item, amount) {
  const { fill, color, path, width, coords, length } = item;
  if (fill && amount > .48) {
    ctx.globalAlpha = clamp((amount - .48) / .52);
    ctx.fillStyle = fill;
    ctx.fill(path);
    ctx.globalAlpha = 1;
  }
  if (!width) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (amount === 1) {
    ctx.stroke(path);
    return;
  }
  const target = length * amount;
  ctx.beginPath();
  ctx.moveTo(coords[0], coords[1]);
  for (let i = 3; i < coords.length; i += 3) {
    if (coords[i + 2] > target) {
      const t = (target - coords[i - 1]) / (coords[i + 2] - coords[i - 1]);
      const x = coords[i - 3] + t * (coords[i] - coords[i - 3]);
      const y = coords[i - 2] + t * (coords[i + 1] - coords[i - 2]);
      ctx.lineTo(x, y);
      ctx.stroke();
      if (length > 180) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    ctx.lineTo(coords[i], coords[i + 1]);
  }
  ctx.stroke();
}

// Cache finished layers once. Only the currently advancing lines and moving
// details need to be redrawn while the renderer is busy.
export function makePage(canvas, layers) {
  const cache = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(canvas.width, canvas.height) : document.createElement('canvas');
  cache.width = canvas.width;
  cache.height = canvas.height;
  const base = cache.getContext('2d');
  const ctx = canvas.getContext('2d');
  for (const target of [ctx, base]) {
    target.scale(canvas.width / 1000, canvas.height / 430);
    target.lineJoin = target.lineCap = 'round';
  }
  let complete = 0;
  return function draw(time) {
    while (complete < layers.length && time >= layers[complete].end) {
      for (const item of layers[complete++].paths) stroke(base, item, 1);
    }
    ctx.clearRect(0, 0, 1000, 430);
    ctx.drawImage(cache, 0, 0, 1000, 430);
    for (let i = complete; i < layers.length && layers[i].start < time; i++) {
      const { start, end, paths, length } = layers[i];
      const cursor = (time - start) / (end - start) * length * 1.12;
      for (const item of paths) {
        if (item.at >= cursor) break;
        stroke(ctx, item, clamp((cursor - item.at) / (item.weight + length * .12)));
      }
    }
    return ctx;
  };
}
