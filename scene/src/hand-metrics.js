const FINGER_JOINTS = [
  [8, 6, 5],
  [12, 10, 9],
  [16, 14, 13],
  [20, 18, 17],
];

export function getFingerMetrics(hand, world) {
  const useWorld = Array.isArray(world) && world.length === 21;
  const pts = useWorld ? world : hand;
  if (!pts?.[0]) return null;
  const dist = (a, b) => (useWorld
    ? Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z)
    : Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y));
  const ratios = [];
  let curled = 0;
  let extended = 0;
  let backCurled = 0, backExtended = 0;
  let indexCurled = false, indexExtended = false;
  for (let i = 0; i < FINGER_JOINTS.length; i++) {
    const [tip, pip, mcp] = FINGER_JOINTS[i];
    const dTip = dist(tip, 0);
    const dPip = dist(pip, 0);
    const dMcp = dist(mcp, 0);
    if (!(dMcp > 1e-6)) {
      ratios.push(1.0);
      continue;
    }
    const r = dTip / dMcp;
    ratios.push(r);
    const isCurled = r <= 1.32 || dTip <= dPip * 1.10;
    const isExtended = r >= 1.44 && dTip > dPip * 1.12;
    if (isCurled) {
      curled++;
      if (i > 0) backCurled++;
    }
    if (isExtended) { extended++; if (i > 0) backExtended++; }
    if (i === 0) { indexCurled = isCurled; indexExtended = isExtended; }
  }
  return {
    tightFist: curled === 4 && extended === 0 && ratios.every(Number.isFinite),
    holdingFist: curled >= 3 && extended < 2,
    fist: curled === 4 || (backCurled === 3 && ratios[0] <= 1.38),
    openForRelease: extended >= 2,
    backCurled, backExtended, indexCurled, indexExtended,
    indexPointing: ratios[0] >= 1.46 && backCurled >= 2 && ratios[1] <= 1.40,
    indexOpenStop: extended >= 3 || ratios[0] <= 1.24,
  };
}
