// Walk test for the 镜湖 cabin stair: climb from the landing stone to the porch,
// then try to step sideways through a handrail. Usage: node scripts/lake-stair-walk.mjs [baseUrl]
import { chromium } from 'playwright';

const base = process.argv[2] || 'http://127.0.0.1:5174';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11'] });
const issues = [];
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => issues.push(e.message));
  await page.goto(base + '/lake.html?render=1080&w=1280&h=720');
  await page.waitForFunction(() => window.__ready, null, { timeout: 240000 });
  const setup = await page.evaluate(async () => {
    const { CABIN } = await import('/src/lake/layout.js');
    const c = Math.cos(CABIN.rotY), s = Math.sin(CABIN.rotY);
    window.__stairLocal = (x, z) => { const dx = x - CABIN.x, dz = z - CABIN.z; return [dx * c - dz * s, dx * s + dz * c]; };
    window.__stairWorld = (lx, lz) => [CABIN.x + lx * c + lz * s, CABIN.z - lx * s + lz * c];
    return { rotY: CABIN.rotY, floorY: __lake.props.floorY };
  });
  const walk = async (lx, lz, yawDeg, ms, key = 'w') => {
    await page.evaluate(([lx, lz, yaw]) => { const [x, z] = __stairWorld(lx, lz); const p = __ctx.playerObj; p.fly = false; p.vel.set(0, 0, 0); p.setPose(x, z, yaw, 0); }, [lx, lz, yawDeg]);
    await page.waitForTimeout(200);
    await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key);
    await page.waitForTimeout(300);
    return page.evaluate(() => { const p = __ctx.playerObj.pos; const [lx, lz] = __stairLocal(p.x, p.z); return { lx, lz, y: p.y }; });
  };
  const yawUp = setup.rotY * 180 / Math.PI;           // facing the cabin (local -z)
  const up = await walk(1.05, 7.2, yawUp, 4200);
  console.log('climb ->', JSON.stringify(up), 'porch floor', setup.floorY.toFixed(3));
  if (!(up.lz < 3.75 && Math.abs(up.y - setup.floorY) < 0.05)) { failed = true; console.log('FAIL: did not reach the porch'); }
  const down = await walk(1.05, 2.9, yawUp + 180, 4200);
  console.log('descend ->', JSON.stringify(down));
  if (!(down.lz > 6.2)) { failed = true; console.log('FAIL: did not come back down'); }
  // Halfway up, strafe toward each rail: the walker should stop inside it.
  for (const [key, sign] of [['d', 1], ['a', -1]]) {
    const side = await walk(1.05, 5.0, yawUp, 1500, key);
    console.log('strafe', key, '->', JSON.stringify(side));
    if (Math.abs(side.lx - 1.05) > 0.5) { failed = true; console.log('FAIL: walked through the', sign > 0 ? '+x' : '-x', 'rail'); }
  }
} finally {
  await browser.close();
}
if (issues.length) { console.log('page issues:\n' + issues.join('\n')); failed = true; }
process.exitCode = failed ? 1 : 0;
