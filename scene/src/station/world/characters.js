// Animate the station cats and sparrows. The exhibition street has no pedestrian cast.
import { makeAnimals } from './characters/animals.js';

export function build(ctx) {
  const actors = makeAnimals(ctx);
  const cam = ctx.camera;
  let frame = 0;
  ctx.onUpdate((dt, t) => {
    frame++;
    for (const a of actors) {
      // far-away figures update at a lower rate (poses are functions of t, so this is seamless)
      if (a.h && cam && dt > 0) {
        const p = a.h.group.position;
        const d2 = (p.x - cam.position.x) ** 2 + (p.z - cam.position.z) ** 2;
        if (d2 > 90 * 90 && (frame + (a.slot ?? 0)) % 4) continue;
      }
      a.update(t, dt);
    }
  });
}
