import { getFingerMetrics } from './hand-metrics.js';
import { GripMotion, palmSample } from './grip-motion.js';
import { isMoonStroke } from './moon-stroke.js';
import * as T from 'three';

import { leftPenDown, sceneHandRoles, SKETCH_SETTLE_MS } from './two-hand-pen.js';
const MAX_PENDING_STROKES = 12;
const ASTRA_DRAW_GAIN = 0.5;

const DISPLAY_LABELS = Object.freeze({
  sun: '太阳',
  moon: '月亮',
  star: '星星',
  cloud: '云朵',
  lightning: '闪电',
  snowflake: '雪花',
  snow: '雪花',
  umbrella: '雨伞',
  flower: '花朵',
  butterfly: '蝴蝶',
  crown: '皇冠',
  sphere: '游鱼',
  cube: '提灯',
  pyramid: '飞鸟',
  diamond: '菱钻',
  hexagon: '六边形',
  house: '小屋',
  tree: '小树',
  smiley: '笑脸',
  hourglass: '沙漏',
});

function detectPinchRatio(hand, world) {
  if (Array.isArray(world) && world.length === 21) {
    const palm = Math.hypot(world[9].x - world[0].x, world[9].y - world[0].y, world[9].z - world[0].z);
    if (palm > 0.015 && palm < 0.25) {
      const d = Math.hypot(world[8].x - world[4].x, world[8].y - world[4].y, world[8].z - world[4].z);
      return d / palm;
    }
  }
  if (Array.isArray(hand) && hand.length === 21) {
    const palm = Math.hypot(hand[9].x - hand[0].x, hand[9].y - hand[0].y);
    if (palm > 0.02) {
      return Math.hypot(hand[8].x - hand[4].x, hand[8].y - hand[4].y) / palm;
    }
  }
  return Infinity;
}

function mapComfortX(mirroredX) {
  return T.MathUtils.clamp(0.04 + ((mirroredX - 0.16) / 0.68) * 0.92, 0.02, 0.98);
}

function mapComfortY(rawY) {
  return T.MathUtils.clamp(0.04 + ((rawY - 0.14) / 0.72) * 0.92, 0.02, 0.98);
}

function mapDepthMmToSceneDist(mm) {
  const z = T.MathUtils.clamp(mm, 340, 1250);
  if (z <= 680) {
    const t = (z - 340) / (680 - 340);
    return 3.2 + t * 8.8;
  }
  const t = (z - 680) / (1250 - 680);
  return 12.0 + t * 20.0;
}

function downsampleStroke(points, maxCount = 64) {
  if (!Array.isArray(points) || points.length <= maxCount) return points;
  const out = [];
  const step = (points.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) out.push(points[Math.round(i * step)]);
  return out;
}

function screenStrokesToModel(screenStrokes, viewW, viewH) {
  const aspect = viewW > 0 && viewH > 0 ? viewW / viewH : 1.0;
  return screenStrokes
    .map((pts) => downsampleStroke(pts, 64).map(([px, py]) => [
      Math.round(((px / viewW) * 2 - 1) * aspect * 1000) / 1000,
      Math.round((1 - (py / viewH) * 2) * 1000) / 1000,
    ]))
    .filter((s) => s.length >= 2);
}

function isClusterClosed(strokes2d) {
  if (!Array.isArray(strokes2d) || !strokes2d.length) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes2d) {
    for (const [x, y] of s) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 1e-4) return false;
  const first = strokes2d[0][0];
  const last = strokes2d.at(-1).at(-1);
  return Math.hypot(last[0] - first[0], last[1] - first[1]) <= diag * 0.25;
}

export function createAstraBridge({
  scene,
  camera,
  canvas,
  inkCanvas,
  effects,
  feedback,
  onTelemetry,
  onHeadPose,
  onWalkPalm,
  onStateChange,
}) {
  const root = new T.Group();
  root.name = 'AstraHandOverlay';
  root.visible = false;
  scene.add(root);

  const cursorOrb = new T.Mesh(
    new T.SphereGeometry(0.08, 12, 8),
    new T.MeshBasicMaterial({ color: '#6ff6ff', transparent: true, opacity: 0.72, depthTest: false, toneMapped: false, fog: false })
  );
  cursorOrb.renderOrder = 10;
  cursorOrb.layers.set(1);
  root.add(cursorOrb);

  const inkCtx = inkCanvas?.getContext?.('2d') ?? null;
  let viewW = Math.max(1, window.innerWidth || 1280);
  let viewH = Math.max(1, window.innerHeight || 720);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeOverlay(w, h) {
    viewW = Math.max(1, w || window.innerWidth || 1280);
    viewH = Math.max(1, h || window.innerHeight || 720);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (inkCanvas) {
      const targetW = Math.round(viewW * dpr);
      const targetH = Math.round(viewH * dpr);
      if (inkCanvas.width !== targetW || inkCanvas.height !== targetH) {
        inkCanvas.width = targetW;
        inkCanvas.height = targetH;
      }
    }
  }
  resizeOverlay(viewW, viewH);

  const ndcVec = new T.Vector3();
  const rayDirVec = new T.Vector3();
  const grip = new GripMotion();
  const grabStart = new T.Vector3(), gripDelta = new T.Vector3();
  const grabAxes = new T.Quaternion(), contactOffset = new T.Vector3();
  let grabSpan = 0, grabAspect = 1, depthGain = 0;
  let hovered = null, lastHit = null, lastHitAt = -Infinity;
  let touchTarget = null, touchSince = 0, touchFired = false;
  let rightVisible = false;
  const hoverBlue = new T.Color('#42abff'), grabYellow = new T.Color('#ffe04c');
  const cursorColor = new T.Color();
  const lastCursorWorld = new T.Vector3();
  const lastCursorRay = new T.Vector3(0, 0, -1);

  let depthMode = 'rgbd'; // 'rgbd' | '2d-plane'
  let gestureStyle = 'two-hand';
  let drawMode = false;
  let astraRunning = false;
  let astraStarting = false;
  let sessionToken = null;
  let abortController = null;
  let generation = 0;

  let smoothDepthMm = 620;
  let lastDepthValidAt = 0;
  let lastDepthSource = '等待手部';
  let lastTipMm = null;
  let sceneDistance = 9.0;
  let mouseDistance = 8.5;
  let lockedDepthM = null;

  let hasCursor = false;
  let targetNormX = 0.5;
  let targetNormY = 0.5;
  let dispNormX = 0.5;
  let dispNormY = 0.5;

  let drawingActive = false;
  let pinchLostAt = 0;

  let handLostAt = 0;

  let activeScreenStroke = null;
  let astraDrawOrigin = null;
  let pendingScreenStrokes = [];
  let settleTimer = null;
  let settleDeadlineAt = 0;
  let recognizing = false;
  let fadeClearAt = 0;

  let frames = 0;
  let startClock = 0;
  let lastFrameAt = 0;
  const frameIntervals = [];
  const recogHistory = [];
  let lastRecognition = null;
  let gestureState = 'Idle';
  let latestLandmarks = [];
  let latestHeadPose = null;
  let latestInferenceMs = 0;
  let latestHostGapMs = 0;
  let latestPinchRatio = Infinity;

  function telemetrySnapshot() {
    const now = performance.now();
    const avgFps = frames > 1 && startClock > 0 ? (frames - 1) * 1000 / Math.max(1, now - startClock) : 0;
    const sorted = [...frameIntervals].sort((a, b) => a - b);
    const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const avgRecMs = recogHistory.length
      ? recogHistory.reduce((s, r) => s + r.recognizeMs, 0) / recogHistory.length
      : 0;
    return {
      astraRunning,
      astraStarting,
      drawMode,
      depthMode,
      gestureStyle,
      gestureState,
      tipDepthMm: lastTipMm,
      smoothDepthMm: Math.round(smoothDepthMm),
      sceneDistanceM: lockedDepthM ?? sceneDistance,
      depthSource: lastDepthSource,
      fps: avgFps,
      p95GapMs: p95Ms,
      frames,
      landmarks: latestLandmarks,
      headPose: latestHeadPose,
      inferenceMs: latestInferenceMs,
      hostPairGapMs: latestHostGapMs,
      pinchRatio: latestPinchRatio,
      lastRecognition,
      recognitionCount: recogHistory.length,
      avgRecognizeMs: avgRecMs,
      pendingStrokeCount: pendingScreenStrokes.length,
    };
  }

  function emitState() {
    onStateChange?.({ astraRunning, astraStarting, drawMode, depthMode, gestureStyle });
  }

  function worldPointFromNorm(normX, normY, distM) {
    ndcVec.set(normX * 2 - 1, -(normY * 2 - 1), 0.5).unproject(camera);
    rayDirVec.copy(ndcVec).sub(camera.position).normalize();
    lastCursorRay.copy(rayDirVec);
    lastCursorWorld.copy(camera.position).addScaledVector(rayDirVec, distM);
    return lastCursorWorld;
  }

  function appendScreenPoint(stroke, px, py, minSpacing = 4) {
    const last = stroke.at(-1);
    if (last && Math.hypot(px - last[0], py - last[1]) < minSpacing) return;
    if (stroke.length < 512) stroke.push([px, py]);
  }

  function clearGrip() {
    effects.holdMovable(grip.held,false);
    grip.reset();
    hovered = lastHit = null;
    touchTarget = null;
    rightVisible = false;
    lastHitAt = -Infinity;
  }

  function stepOverlay(dt = 0.016) {
    const now = performance.now();
    if (hasCursor) {
      if (grip.held) {
        const screen = gripDelta.copy(grip.held.position).add(contactOffset).project(camera);
        targetNormX = (1+screen.x)/2;
        targetNormY = (1-screen.y)/2;
      }
      const smooth = 1 - Math.exp(-Math.max(0.001, dt) * 28);
      dispNormX += (targetNormX - dispNormX) * smooth;
      dispNormY += (targetNormY - dispNormY) * smooth;

      const distFor3D = (drawingActive || pendingScreenStrokes.length) && lockedDepthM !== null
        ? lockedDepthM
        : sceneDistance;
      const worldPos = worldPointFromNorm(dispNormX, dispNormY, distFor3D);
      root.visible = true;
      root.position.copy(worldPos);
      const s = T.MathUtils.clamp(camera.position.distanceTo(worldPos) * 0.036, 0.07, 0.55);
      root.scale.setScalar(s);
      const canTouch = rightVisible && !drawMode && !grip.held && !drawingActive &&
        !pendingScreenStrokes.length && !recognizing && now-lastFrameAt<320;
      hovered = canTouch
        ? effects.pickMovable(camera.position,lastCursorRay) : null;
      // Compare the object, not the freshly allocated ray hit. A brief gap
      // between moving wings or noisy depth frames must not retrigger contact.
      if (hovered) {
        lastHit = hovered;
        lastHitAt = now;
        if (touchTarget!==hovered.target) {
          touchTarget=hovered.target;
          touchSince=now;
          touchFired=false;
        } else if (!touchFired && now-touchSince>=100) {
          effects.touchMovable(hovered);
          touchFired=true;
        }
      } else if (!canTouch || now-lastHitAt>160) {
        touchTarget=null;
      }
      if (grip.held) cursorColor.copy(grabYellow);
      else if (hovered || grip.pending) cursorColor.copy(hoverBlue).lerp(grabYellow,(1-Math.cos(now*.008))*.5);
      else cursorColor.set(gestureState === 'Pinching' ? '#ff8ad4' : '#66f6ff');
      cursorOrb.material.color.copy(cursorColor);

    } else {
      root.visible = false;
    }

    if (!inkCtx) return;
    if (fadeClearAt && now >= fadeClearAt) {
      fadeClearAt = 0;
      if (!drawingActive && !pendingScreenStrokes.length) activeScreenStroke = null;
    }

    inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    inkCtx.clearRect(0, 0, viewW, viewH);

    const hasStrokes = pendingScreenStrokes.length > 0 || (activeScreenStroke && activeScreenStroke.length > 1);
    if (hasStrokes) {
      inkCtx.save();
      inkCtx.lineCap = 'round';
      inkCtx.lineJoin = 'round';
      const all = activeScreenStroke ? [...pendingScreenStrokes, activeScreenStroke] : pendingScreenStrokes;

      for (const pts of all) {
        if (pts.length < 2) continue;
        inkCtx.beginPath();
        inkCtx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) inkCtx.lineTo(pts[i][0], pts[i][1]);

        inkCtx.shadowColor = '#ff72c6';
        inkCtx.shadowBlur = 14;
        inkCtx.strokeStyle = 'rgba(255, 138, 210, 0.72)';
        inkCtx.lineWidth = 7;
        inkCtx.stroke();

        inkCtx.shadowBlur = 0;
        inkCtx.strokeStyle = '#ffffff';
        inkCtx.lineWidth = 3;
        inkCtx.stroke();
      }
      inkCtx.restore();
    }

    // Draw cursor and settle countdown ring
    if (hasCursor) {
      const cx = dispNormX * viewW;
      const cy = dispNormY * viewH;
      const col = cursorColor.getStyle();

      inkCtx.save();
      inkCtx.strokeStyle = col;
      inkCtx.fillStyle = '#ffffff';
      inkCtx.shadowColor = col;
      inkCtx.shadowBlur = 12;
      inkCtx.lineWidth = 2.6;
      inkCtx.beginPath();
      inkCtx.arc(cx, cy, gestureState === 'Pinching' ? 11 : 14, 0, Math.PI * 2);
      inkCtx.stroke();

      inkCtx.beginPath();
      inkCtx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      inkCtx.fill();

      if (settleDeadlineAt > now && pendingScreenStrokes.length > 0 && !drawingActive) {
        const frac = T.MathUtils.clamp((settleDeadlineAt - now) / SKETCH_SETTLE_MS, 0, 1);
        inkCtx.shadowBlur = 0;
        inkCtx.strokeStyle = '#ffe58f';
        inkCtx.lineWidth = 3;
        inkCtx.beginPath();
        inkCtx.arc(cx, cy, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - frac));
        inkCtx.stroke();
      }
      inkCtx.restore();
    }
  }

  async function postRecognize(strokes, closedHint, fallbackStrokes, fallbackClosedHint) {
    if (location.protocol === 'file:') return null;
    const t0 = performance.now();
    // Reserve the upright C gesture for night in both worlds. Only test the
    // complete drawing, never a smile or canopy extracted from a larger sketch.
    if (isMoonStroke(strokes)) {
      const data = {recognized:true,kind:'pattern',type:'moon',label:'moon',displayName:'月亮',
        model:'geometric-moon',confidence:0.9,usedFallback:false};
      return {data,recognizeMs:performance.now()-t0};
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2200) : null;
    try {
      const payload = {
        strokes,
        closedHint: Boolean(closedHint),
        sceneHint: 'sakuramachi',
      };
      if (fallbackStrokes?.length) {
        payload.fallbackStrokes = fallbackStrokes;
        payload.fallbackClosedHint = Boolean(fallbackClosedHint);
      }
      const res = await fetch('/api/sketch/recognize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KineGlow-Client': '1',
        },
        body: JSON.stringify(payload),
        signal: ctrl?.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return { data, recognizeMs: performance.now() - t0 };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function applyRecognizedResult(data, recognizeMs, centerWorld, endpointWorld) {
    const direction = centerWorld.clone().sub(camera.position).normalize();
    const kind = data.kind === 'letter' ? 'sign' : data.type;
    const pos = kind === 'lightning' ? endpointWorld : centerWorld;
    const cmd = {
      kind,
      position: pos,
      direction,
      scale: kind === 'cloud' || kind === 'umbrella' ? 1.05 : 1.0,
      fromSketch: true,
    };
    if (kind === 'sign') cmd.text = data.char || data.label;
    if (kind !== 'sign' && !Object.hasOwn(DISPLAY_LABELS, kind)) {
      return { ok: false, reason: 'unknown-shape' };
    }

    const applied = effects.apply(cmd);
    const displayName = applied?.displayName || data.displayName || DISPLAY_LABELS[data.type] || data.label || data.type;
    lastRecognition = {
      type: data.type,
      kind: applied?.kind || cmd.kind,
      label: data.label,
      displayName,
      confidence: Number(data.confidence ?? 0),
      recognizeMs,
      ok: Boolean(applied?.ok),
    };
    recogHistory.push(lastRecognition);
    if (recogHistory.length > 64) recogHistory.shift();
    onTelemetry?.(telemetrySnapshot());
    return { ...applied, recognition: lastRecognition };
  }

  async function flushPendingStrokes() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    settleDeadlineAt = 0;
    if (drawingActive || recognizing || !pendingScreenStrokes.length) return null;

    const batch = pendingScreenStrokes;
    const placeDepthM = lockedDepthM ?? sceneDistance;
    pendingScreenStrokes = [];
    lockedDepthM = null;
    astraDrawOrigin = null;

    const strokes2d = screenStrokesToModel(batch, viewW, viewH);
    if (!strokes2d.length) return null;
    const lastOnly = [strokes2d.at(-1)];
    const clusterClosed = isClusterClosed(strokes2d);
    const singleClosed = isClusterClosed(lastOnly);
    const hasMulti = strokes2d.length > 1;

    recognizing = true;
    try {
      const resp = await postRecognize(
        strokes2d,
        clusterClosed,
        hasMulti ? lastOnly : null,
        hasMulti ? singleClosed : false
      );
      if (!resp || !resp.data?.recognized) {
        const candLabel = resp?.data?.topPatterns?.[0]?.label;
        const candCn = DISPLAY_LABELS[candLabel] || candLabel;
        feedback(candCn ? `轮廓偏小或过细（最接近：${candCn}），请画大一点重试` : '未识别到预设图形/字母，请画大一点重试');
        onTelemetry?.(telemetrySnapshot());
        return { ok: false, reason: 'unrecognized', topPatterns: resp?.data?.topPatterns };
      }

      const usedBatch = resp.data.usedFallback && batch.length > 1 ? [batch.at(-1)] : batch;
      const flat = usedBatch.flat();
      let sumX = 0, sumY = 0;
      for (const [px, py] of flat) { sumX += px; sumY += py; }
      const centerWorld = worldPointFromNorm(sumX / flat.length / viewW, sumY / flat.length / viewH, placeDepthM).clone();
      const [endX, endY] = usedBatch.at(-1).at(-1);
      const endpointWorld = worldPointFromNorm(endX / viewW, endY / viewH, placeDepthM).clone();

      return applyRecognizedResult(resp.data, resp.recognizeMs, centerWorld, endpointWorld);
    } finally {
      recognizing = false;
      if (!drawingActive && !settleTimer && pendingScreenStrokes.length) void flushPendingStrokes();
      fadeClearAt = performance.now() + 180;
    }
  }

  function scheduleSettle() {
    if (settleTimer) clearTimeout(settleTimer);
    settleDeadlineAt = performance.now() + SKETCH_SETTLE_MS;
    settleTimer = setTimeout(() => { void flushPendingStrokes(); }, SKETCH_SETTLE_MS);
  }

  function cancelPendingStrokes() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    settleDeadlineAt = 0;
    pendingScreenStrokes = [];
    lockedDepthM = null;
    activeScreenStroke = null;
    astraDrawOrigin = null;
  }

  function finishCurrentStroke() {
    if (!activeScreenStroke) return;
    const pts = activeScreenStroke;
    activeScreenStroke = null;
    // A ray, eye or stem can arrive in just two or three camera frames.
    const shortLine = pts.length >= 2 && Math.hypot(pts.at(-1)[0]-pts[0][0],pts.at(-1)[1]-pts[0][1]) >= 0.012*viewH;
    if (pts.length < 4 && !shortLine) {
      if (pendingScreenStrokes.length) scheduleSettle();
      else cancelPendingStrokes();
      return;
    }

    if (pendingScreenStrokes.length >= MAX_PENDING_STROKES) pendingScreenStrokes.shift();
    pendingScreenStrokes.push(pts);
    scheduleSettle();
  }

  function handleTrackingPacket(packet) {
    const now = performance.now();
    latestHeadPose = packet.headPose ?? null;
    onHeadPose?.(latestHeadPose, now);
    if (!startClock) startClock = now;
    if (lastFrameAt > 0) {
      frameIntervals.push(now - lastFrameAt);
      if (frameIntervals.length > 90) frameIntervals.shift();
    }
    lastFrameAt = now;
    frames++;

    const tracking = packet.tracking;
    latestLandmarks = tracking?.landmarks ?? [];
    latestInferenceMs = tracking?.inferenceMs ?? 0;
    latestHostGapMs = packet.host_pair_gap_ms ?? 0;

    const { right: handIdx, walk } = sceneHandRoles(tracking);
    const left = walk && !drawMode ? latestLandmarks[0] : null;
    onWalkPalm?.(left, now, left ? tracking.worldLandmarks?.[0] : null);
    const hand = handIdx !== null ? tracking?.landmarks?.[handIdx] : null;
    const world = handIdx !== null ? tracking?.worldLandmarks?.[handIdx] : null;
    const depthEntry = handIdx !== null ? packet.handDepths?.[handIdx] : null;

    rightVisible = Boolean(hand);
    if (drawMode) { onTelemetry?.(telemetrySnapshot()); return; }
    if (!hand) {
      const previous = grip.held;
      grip.update(now,null,false,false,null);
      if (previous && !grip.held) effects.holdMovable(previous,false);
      hovered = lastHit = null;
      if (!drawMode && drawingActive) {
        drawingActive = false;
        finishCurrentStroke();
      }
      if (!handLostAt) handLostAt = now;
      if (now - handLostAt > 320) {
        hasCursor = false;
        gestureState = 'TrackingLost';
        if (drawingActive) {
          drawingActive = false;
          finishCurrentStroke();
        }
        clearGrip();
      }
      onTelemetry?.(telemetrySnapshot());
      return;
    }

    handLostAt = 0;
    const tip = hand[8];
    const normX = mapComfortX(1 - tip.x);
    const normY = mapComfortY(tip.y);

    if (depthEntry && Number.isFinite(depthEntry.tipMm)) {
      lastTipMm = Math.round(depthEntry.tipMm);
      lastDepthValidAt = now;
      lastDepthSource = depthEntry.source || '指尖实测';
      smoothDepthMm = smoothDepthMm * 0.55 + depthEntry.tipMm * 0.45;
    } else if (now - lastDepthValidAt <= 400) {
      lastDepthSource = '短时深度保持';
    } else {
      lastDepthSource = '深度待恢复';
    }

    sceneDistance = depthMode === 'rgbd' ? mapDepthMmToSceneDist(smoothDepthMm) : 10.0;
    const ratio = detectPinchRatio(hand, world);
    latestPinchRatio = ratio;
    const metrics = getFingerMetrics(hand, world);
    const previous = grip.held;
    const palm = palmSample(hand, depthEntry);
    const candidate = drawingActive || pendingScreenStrokes.length || recognizing ? null :
      hovered ?? (now-lastHitAt <= 120 ? lastHit : null);
    const displacement = grip.update(now,candidate,metrics?.tightFist,metrics?.openForRelease,palm,metrics?.holdingFist);
    if (grip.held && grip.held !== previous) {
      if (drawingActive) { drawingActive = false; finishCurrentStroke(); }
      const target = grip.held;
      effects.holdMovable(target,true);
      grabStart.copy(target.position);
      camera.getWorldQuaternion(grabAxes);
      const depth = -gripDelta.copy(grabStart).applyMatrix4(camera.matrixWorldInverse).z;
      grabSpan = 2*Math.max(.5,depth)*Math.tan(T.MathUtils.degToRad(camera.fov/2))/camera.zoom;
      grabAspect = camera.aspect;
      depthGain = depthMode==='rgbd' ? (palm.z!=null && palm.z>680 ? 20/570 : 8.8/340) : 0;
      contactOffset.copy(target.contact).sub(grabStart);
      feedback(`已抓住 ${target.label} · 移动手掌搬运，张手释放`);
    } else if (previous && !grip.held) {
      effects.holdMovable(previous,false);
      touchTarget=previous.target;
      touchFired=true;
      feedback(`已释放 ${previous.label}`);
    }
    if (grip.held && displacement) {
      const pos = gripDelta.set(displacement.x*grabSpan*grabAspect, -displacement.y*grabSpan,
        -displacement.z*depthGain).multiplyScalar(1.12).applyQuaternion(grabAxes).add(grabStart);
      if (!effects.moveMovable(grip.held,pos)) clearGrip();
    }
    if (!grip.held) {
      const wantDraw = gestureStyle === 'off' || metrics?.fist ? false : gestureStyle === 'two-hand'
        ? leftPenDown(tracking, handIdx, drawingActive, getFingerMetrics)
        : gestureStyle === 'index'
        ? (drawingActive ? !metrics?.indexOpenStop : Boolean(metrics?.indexPointing))
        : (drawingActive ? ratio < 0.60 : ratio <= 0.42);

      if (wantDraw && !drawingActive) {
        pinchLostAt = 0;
        drawingActive = true;
        effects.audio?.arm?.();
        effects.chimes?.arm?.();
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
        settleDeadlineAt = 0;
        if (lockedDepthM === null) lockedDepthM = sceneDistance;
        // All strokes in one sketch share a start point for the movement gain.
        astraDrawOrigin ??= { x: normX, y: normY };
        activeScreenStroke = [];
      } else if (!wantDraw && drawingActive) {
        if (!pinchLostAt) pinchLostAt = now;
        if (gestureStyle === 'two-hand' || now - pinchLostAt >= (gestureStyle === 'index' ? 140 : 240)) {
          drawingActive = false;
          pinchLostAt = 0;
          finishCurrentStroke();
        }
      } else if (wantDraw && drawingActive) {
        pinchLostAt = 0;
      }
    }

    const origin = grip.held ? null : astraDrawOrigin;
    if (!grip.pending && !grip.held) {
      targetNormX = origin ? T.MathUtils.lerp(origin.x, normX, ASTRA_DRAW_GAIN) : normX;
      targetNormY = origin ? T.MathUtils.lerp(origin.y, normY, ASTRA_DRAW_GAIN) : normY;
    }
    if (!hasCursor) {
      dispNormX = targetNormX;
      dispNormY = targetNormY;
    }
    hasCursor = true;
    if (drawingActive && activeScreenStroke) {
      // Preserve camera samples even if several packets arrive between
      // renders. Mouse strokes already have their own pointer events.
      if (!activeScreenStroke.length) {
        dispNormX = targetNormX;
        dispNormY = targetNormY;
      }
      appendScreenPoint(activeScreenStroke,targetNormX*viewW,targetNormY*viewH,4*ASTRA_DRAW_GAIN);
    }

    gestureState = grip.held ? 'Grabbing' : drawingActive ? 'Pinching' : 'Idle';
    onTelemetry?.(telemetrySnapshot());
  }

  async function startAstra() {
    if (astraRunning || astraStarting) return false;
    if (location.protocol === 'file:') {
      feedback('请通过 Python 后端打开以启用 Astra RGB-D');
      return false;
    }
    const gen = ++generation;
    astraStarting = true;
    emitState();
    try {
      const res = await fetch('/api/astra/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-KineGlow-Client': '1' },
        body: JSON.stringify({ inference: 'VIDEO', delegate: 'GPU', lite: true, headPose: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Astra 启动失败');
      if (gen !== generation) {
        await fetch('/api/astra/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-KineGlow-Client': '1' },
          body: JSON.stringify({ session: body.session }),
          keepalive: true,
        }).catch(() => {});
        return false;
      }

      sessionToken = body.session;
      astraRunning = true;
      astraStarting = false;
      frames = 0;
      startClock = 0;
      lastFrameAt = 0;
      frameIntervals.length = 0;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      emitState();
      feedback(gestureStyle === 'off' ? '手势绘画已关闭，右手仍可抓取。' : gestureStyle === 'two-hand' ? '右手食指定位，左手握拳落笔，张开收笔。停笔 3 秒识别。' : gestureStyle === 'index'
        ? 'Astra 已连接（单指直绘）：伸食指作画，五指张开识别，握拳抓取'
        : 'Astra 已连接（宽松捏合）：轻捏拇指食指作画，张开识别，握拳抓取');

      abortController = new AbortController();
      let sequence = 0;
      const loop = async () => {
        try {
          while (gen === generation) {
            const resp = await fetch(
              `/api/astra/tracking?session=${encodeURIComponent(sessionToken)}&after=${sequence}`,
              { cache: 'no-store', signal: abortController.signal }
            );
            if (gen !== generation) break;
            if (resp.status === 204) continue;
            if (!resp.ok) {
              const err = await resp.json().catch(() => ({}));
              throw new Error(err.error || 'Astra 追踪流中断');
            }
            const packet = await resp.json();
            if (gen !== generation || packet.sequence <= sequence) continue;
            sequence = packet.sequence;
            handleTrackingPacket(packet);
          }
        } catch (err) {
          if (gen === generation && err?.name !== 'AbortError') {
            feedback(`Astra 已断开：${err.message}`);
            await stopAstra(true);
          }
        }
      };
      void loop();
      return true;
    } catch (err) {
      astraStarting = false;
      if (gen === generation) {
        emitState();
        feedback(`Astra 启动失败：${err.message}`);
      }
      return false;
    }
  }

  async function stopAstra(quiet = false) {
    generation++;
    const token = sessionToken;
    sessionToken = null;
    astraRunning = false;
    astraStarting = false;
    abortController?.abort();
    abortController = null;
    drawingActive = false;
    clearGrip();
    hasCursor = drawMode;
    latestLandmarks = [];
    latestHeadPose = null;
    cancelPendingStrokes();
    emitState();
    onTelemetry?.(telemetrySnapshot());
    if (token && location.protocol !== 'file:') {
      await fetch('/api/astra/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-KineGlow-Client': '1' },
        body: JSON.stringify({ session: token }),
        keepalive: true,
      }).catch(() => {});
    }
    if (!quiet) feedback('Astra 已停止，场景效果已保留');
  }

  function setDrawMode(enabled) {
    if (Boolean(enabled) === drawMode) return;
    if (drawingActive) {
      drawingActive = false;
      finishCurrentStroke();
    }
    clearGrip();
    drawMode = Boolean(enabled);
    if (drawMode) {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      effects.audio?.arm?.();
      effects.chimes?.arm?.();
      hasCursor = true;
      feedback('已开启手绘模式：左键拖拽绘图形/字母 · 滚轮调深度');
    } else {
      hasCursor = astraRunning;
      drawingActive = false;
      activeScreenStroke = null;
      feedback('已退出手绘模式，恢复鼠标环视');
    }
    emitState();
    onTelemetry?.(telemetrySnapshot());
  }

  function setDepthMode(mode) {
    depthMode = mode === '2d-plane' ? '2d-plane' : 'rgbd';
    sceneDistance = depthMode === 'rgbd' ? mapDepthMmToSceneDist(smoothDepthMm) : 10.0;
    onTelemetry?.(telemetrySnapshot());
    feedback(depthMode === 'rgbd' ? '已切到 Astra RGB-D 真实纵深' : '已切到 2D 平面对比基线（固定深度 10 m）');
  }

  function setGestureStyle(style) {
    if (!drawMode && drawingActive) {
      drawingActive = false;
      finishCurrentStroke();
    }
    gestureStyle = ['index', 'pinch', 'off'].includes(style) ? style : 'two-hand';
    pinchLostAt = 0;
    emitState();
    onTelemetry?.(telemetrySnapshot());
    feedback(gestureStyle === 'off' ? '手势绘画已关闭，右手仍可抓取。' : gestureStyle === 'two-hand' ? '右手食指定位，左手握拳落笔，张开收笔。停笔 3 秒识别。' : gestureStyle === 'index'
      ? '已切为「单指直绘」：仅伸出食指即可隔空作画，张开五指结束'
      : '已切为「宽松捏合」：拇指与食指轻靠作画，松开结束');
  }

  canvas.addEventListener('mousedown', (e) => {
    if (!drawMode || e.button !== 0) return;
    e.stopImmediatePropagation();
    astraDrawOrigin = null;
    drawingActive = true;
    effects.audio?.arm?.();
    effects.chimes?.arm?.();
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
    settleDeadlineAt = 0;
    sceneDistance = depthMode === 'rgbd' ? mouseDistance : 10.0;
    if (lockedDepthM === null) lockedDepthM = sceneDistance;
    hasCursor = true;
    targetNormX = dispNormX = e.clientX / viewW;
    targetNormY = dispNormY = e.clientY / viewH;
    gestureState = 'Pinching';
    activeScreenStroke = [[e.clientX, e.clientY]];
  }, true);

  window.addEventListener('mousemove', (e) => {
    if (!drawMode) return;
    sceneDistance = depthMode === 'rgbd' ? mouseDistance : 10.0;
    hasCursor = true;
    targetNormX = e.clientX / viewW;
    targetNormY = e.clientY / viewH;
    if (drawingActive && activeScreenStroke) {
      appendScreenPoint(activeScreenStroke, e.clientX, e.clientY);
      gestureState = 'Pinching';
    } else if (!astraRunning) {
      gestureState = 'Idle';
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (!drawMode || !drawingActive) return;
    if (activeScreenStroke) appendScreenPoint(activeScreenStroke,e.clientX,e.clientY);
    drawingActive = false;
    gestureState = 'Idle';
    finishCurrentStroke();
  });

  window.addEventListener('wheel', (e) => {
    if (!drawMode || e.deltaY === 0) return;
    e.preventDefault();
    mouseDistance = T.MathUtils.clamp(mouseDistance * Math.pow(1.11, Math.sign(e.deltaY)), 3.2, 34);
    sceneDistance = depthMode === 'rgbd' ? mouseDistance : 10.0;
    onTelemetry?.(telemetrySnapshot());
  }, { passive: false });

  /** Automated test helper using the same scene shortcuts and HTTP recognizer. */
  async function recognizeStrokes(strokes2d, options = {}) {
    const pos = options.position instanceof T.Vector3
      ? options.position.clone()
      : Array.isArray(options.position)
        ? new T.Vector3(...options.position)
        : camera.position.clone().addScaledVector(camera.getWorldDirection(new T.Vector3()), options.distance ?? 10);
    const closed = options.closedHint ?? isClusterClosed(strokes2d);
    const resp = await postRecognize(strokes2d, closed, null, false);
    if (!resp || !resp.data?.recognized) return { ok: false, reason: 'unrecognized', raw: resp?.data ?? null };
    return applyRecognizedResult(resp.data, resp.recognizeMs, pos, pos);
  }

  return {
    startAstra,
    stopAstra,
    setDrawMode,
    setDepthMode,
    setGestureStyle,
    stepOverlay,
    resizeOverlay,
    recognizeStrokes,
    resetStrokes: () => { clearGrip(); cancelPendingStrokes(); },
    getTelemetry: telemetrySnapshot,
    getSessionToken: () => sessionToken,
    isDrawMode: () => drawMode,
    isAstraRunning: () => astraRunning,
  };
}
