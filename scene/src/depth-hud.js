const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const BENCHMARK_CARD = Object.freeze([
  { label: 'Astra 深度配准 (100% 有效)', baseline: '67.61 ms', current: '21.80 ms (3.1× 提速)' },
  { label: '图案识别 (含抖动/±10°斜写)', baseline: '77.3% (17/22)', current: '100.0% (24/24)' },
  { label: '手写字母与数字 (33类)', baseline: '76.0% (19/25)', current: '97.0% (32/33)' },
  { label: 'ONNX CPU 端侧推理', baseline: '44 线程 / 283 MB', current: '3.63 / 28.61 ms · 110 MB' },
]);

function drawSkeletonOverlay(ctx, hands, offsetX, drawW, drawH) {
  if (!Array.isArray(hands) || !hands.length) return;
  ctx.save();
  ctx.lineWidth = 2;
  for (const pts of hands) {
    if (!Array.isArray(pts) || pts.length < 21) continue;
    ctx.strokeStyle = '#63f59b';
    ctx.fillStyle = '#63f59b';
    for (const [a, b] of HAND_CONNECTIONS) {
      const p1 = pts[a], p2 = pts[b];
      ctx.beginPath();
      ctx.moveTo(offsetX + (1 - p1.x) * drawW, p1.y * drawH);
      ctx.lineTo(offsetX + (1 - p2.x) * drawW, p2.y * drawH);
      ctx.stroke();
    }
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(offsetX + (1 - p.x) * drawW, p.y * drawH, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    const tip = pts[8];
    ctx.strokeStyle = '#40e8ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(offsetX + (1 - tip.x) * drawW, tip.y * drawH, 7.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawHeadOverlay(ctx, pose, offsetX, width, height) {
  if (pose?.status !== 'tracked' || !pose.bounds?.every(Number.isFinite)) return;
  const [left, top, right, bottom] = pose.bounds;
  if (!(right > left && bottom > top)) return;
  const x = offsetX + (1 - (left + right) / 2) * width;
  const y = (top + bottom) / 2 * height;
  const rx = (right - left) * width / 2, ry = (bottom - top) * height / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(offsetX, 0, width, height);
  ctx.clip();
  ctx.strokeStyle = ctx.fillStyle = '#ffbd63';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
  ctx.stroke();
  const rad = Math.PI / 180;
  const tipX = x - rx * Math.sin(pose.yaw * rad);
  const tipY = y - ry * Math.sin(pose.pitch * rad);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(tipX, tipY, 2.5, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
}

export function createDepthHud({
  hudRoot,
  onDepthModeChange,
  onResetView,
  getSessionToken,
  isAstraRunning,
}) {
  const panel = document.createElement('aside');
  panel.id = 'depth-hud';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'RGB-D 空间深度与性能监控');

  panel.innerHTML = `
    <div class="dh-head">
      <div class="dh-title">
        <span class="dh-dot" aria-hidden="true"></span>
        <strong>RGB-D 深度监控</strong>
      </div>
      <div class="dh-tabs" role="group" aria-label="视图切换">
        <button type="button" data-view="color" aria-pressed="true">实景</button>
        <button type="button" data-view="depth" aria-pressed="false">深度</button>
        <button type="button" data-view="split" aria-pressed="false">双图</button>
      </div>
      <button type="button" id="dh-close" title="收起监控（V）" aria-label="收起监控">×</button>
    </div>
    <div class="dh-canvas-wrap">
      <canvas id="dh-canvas" width="320" height="240"></canvas>
      <span id="dh-gesture-badge">待机</span>
    </div>
    <div class="dh-mode-row" role="group" aria-label="深度模式对比">
      <button type="button" data-depth-mode="rgbd" aria-pressed="true">Astra RGB-D 真深度</button>
      <button type="button" data-depth-mode="2d-plane" aria-pressed="false">2D 平面基线</button>
    </div>
    <div class="dh-bar-wrap">
      <div class="dh-bar-labels"><span>近景 3.2m</span><span id="dh-depth-src">等待输入</span><span>高空 32m</span></div>
      <div class="dh-bar"><i id="dh-bar-fill"></i></div>
    </div>
    <dl class="dh-stats">
      <div><dt>指尖深度 Z</dt><dd id="dh-val-z">-- mm</dd></div>
      <div><dt>场景映射 D</dt><dd id="dh-val-d">9.0 m</dd></div>
      <div><dt>跟踪帧率</dt><dd id="dh-val-fps">-- FPS</dd></div>
      <div><dt>推理 / 配对</dt><dd id="dh-val-lat">-- ms</dd></div>
    </dl>
    <div class="dh-recog" id="dh-recog">最近识别：等待绘制（支持 56 类图形/字母）</div>
    <details class="dh-bench">
      <summary>工程优化基准对照（v1–v11 实测）</summary>
      <ul>
        ${BENCHMARK_CARD.map((b) => `<li><span>${b.label}</span><b>${b.current}</b></li>`).join('')}
      </ul>
      <div class="dh-actions">
        <button type="button" id="dh-export">导出会话数据 JSON</button>
      </div>
    </details>
  `;
  hudRoot.append(panel);

  const canvas = panel.querySelector('#dh-canvas');
  const ctx = canvas.getContext('2d');

  let viewMode = 'color'; // 'color' | 'depth' | 'split'
  let lastSnapshot = null;
  let previewBitmap = null;
  let previewInFlight = false;
  let lastPreviewAt = 0;

  const badgeEl = panel.querySelector('#dh-gesture-badge');
  const depthSrcEl = panel.querySelector('#dh-depth-src');
  const barFillEl = panel.querySelector('#dh-bar-fill');
  const valZ = panel.querySelector('#dh-val-z');
  const valD = panel.querySelector('#dh-val-d');
  const valFps = panel.querySelector('#dh-val-fps');
  const valLat = panel.querySelector('#dh-val-lat');
  const recogEl = panel.querySelector('#dh-recog');
  const dotEl = panel.querySelector('.dh-dot');

  function setViewMode(next) {
    if (next !== viewMode) {
      previewBitmap?.close();
      previewBitmap = null;
    }
    viewMode = next;
    canvas.width = next === 'split' ? 480 : 320;
    canvas.height = next === 'split' ? 180 : 240;
    for (const btn of panel.querySelectorAll('[data-view]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.view === next));
    }
    if (!isAstraRunning?.()) drawIdleScreen();
    else void pullPreview(true);
  }

  function drawIdleScreen() {
    ctx.fillStyle = '#141d29';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(124, 247, 255, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 32; x < canvas.width; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (let y = 32; y < canvas.height; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }
    ctx.fillStyle = '#cbd9e8';
    ctx.font = '600 13px "Segoe UI","Microsoft YaHei UI",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Astra 未连接 · 可点「Astra 隔空」或「鼠标手绘」', canvas.width / 2, canvas.height / 2 - 6);
    ctx.fillStyle = '#89a7c2';
    ctx.font = '12px "Segoe UI","Microsoft YaHei UI",sans-serif';
    ctx.fillText('支持实时 21 点骨架 + 毫米级伪彩深度同屏对照', canvas.width / 2, canvas.height / 2 + 16);
  }

  async function pullPreview(force = false) {
    if (panel.hidden || !isAstraRunning?.() || previewInFlight) return;
    const now = performance.now();
    if (!force && now - lastPreviewAt < 105) return;
    const token = getSessionToken?.();
    if (!token) return;

    previewInFlight = true;
    const requestedView = viewMode;
    lastPreviewAt = now;
    try {
      const resp = await fetch(
        `/api/astra/preview?session=${encodeURIComponent(token)}&mode=${encodeURIComponent(viewMode)}`,
        { cache: 'no-store' }
      );
      if (!resp.ok || resp.status === 204) return;
      const blob = await resp.blob();
      const bmp = await createImageBitmap(blob);
      if (panel.hidden || !isAstraRunning?.() || requestedView !== viewMode || token !== getSessionToken?.()) {
        bmp.close();
        return;
      }
      previewBitmap?.close();
      previewBitmap = bmp;
      renderCanvas(lastSnapshot?.landmarks ?? []);
    } catch {
      // Ignore transient preview errors while tracking runs smoothly
    } finally {
      previewInFlight = false;
    }
  }

  function renderCanvas(landmarks) {
    if (panel.hidden) return;
    const W = canvas.width;
    const H = canvas.height;
    if (!isAstraRunning?.() || !previewBitmap) {
      drawIdleScreen();
      return;
    }
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(previewBitmap, 0, 0, W, H);
    const paneWidth = viewMode === 'split' ? W / 2 : W;
    for (let x = 0; x < W; x += paneWidth) {
      drawSkeletonOverlay(ctx, landmarks, x, paneWidth, H);
      drawHeadOverlay(ctx, lastSnapshot?.headPose, x, paneWidth, H);
    }
  }

  function update(data) {
    if (!data) return;
    lastSnapshot = data;

    dotEl.dataset.live = String(Boolean(data.astraRunning));
    for (const btn of panel.querySelectorAll('[data-depth-mode]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.depthMode === data.depthMode));
    }

    const styleSuffix = { 'two-hand':'双手绘', index:'单指绘', pinch:'捏合绘', off:'绘画关' }[data.gestureStyle];
    const badgeMap = {
      Idle: `就绪 · ${styleSuffix}`,
      Pinching: `绘画中 · ${styleSuffix}`,
      Grabbing: '握拳抓取中',
      TrackingLost: '等待手部',
    };
    badgeEl.textContent = data.astraRunning || data.drawMode
      ? (badgeMap[data.gestureState] || data.gestureState)
      : '待机';
    badgeEl.dataset.state = data.gestureState || 'Idle';

    depthSrcEl.textContent = data.depthMode === '2d-plane' ? '2D 平面锁定 (10m)' : (data.depthSource || '待机');
    valZ.textContent = data.tipDepthMm ? `${data.tipDepthMm} mm` : '-- mm';
    valD.textContent = Number.isFinite(data.sceneDistanceM) ? `${data.sceneDistanceM.toFixed(1)} m` : '-- m';
    valFps.textContent = data.fps > 0 ? `${data.fps.toFixed(1)} FPS` : '-- FPS';
    const inf = Number.isFinite(data.inferenceMs) ? data.inferenceMs.toFixed(1) : '--';
    const gap = Number.isFinite(data.hostPairGapMs) ? data.hostPairGapMs.toFixed(1) : '--';
    valLat.textContent = `${inf} / ${gap} ms`;

    const pct = Math.max(0, Math.min(100, ((Number(data.sceneDistanceM ?? 9) - 3.2) / (32 - 3.2)) * 100));
    barFillEl.style.width = `${pct.toFixed(1)}%`;

    if (data.lastRecognition) {
      const r = data.lastRecognition;
      const conf = Math.round((r.confidence || 0) * 100);
      recogEl.textContent = `最近识别：${r.displayName}（${conf}% · ${r.recognizeMs.toFixed(1)} ms）`;
    }

    if (!data.astraRunning && previewBitmap) {
      previewBitmap.close();
      previewBitmap = null;
    }
    if (!panel.hidden) {
      renderCanvas(data.landmarks ?? []);
      if (data.astraRunning) void pullPreview(false);
    }
  }

  for (const btn of panel.querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => setViewMode(btn.dataset.view));
  }
  for (const btn of panel.querySelectorAll('[data-depth-mode]')) {
    btn.addEventListener('click', () => onDepthModeChange?.(btn.dataset.depthMode));
  }
  panel.querySelector('#dh-close').addEventListener('click', () => setVisible(false));
  panel.querySelector('#dh-export').addEventListener('click', () => {
    const cleanSnapshot = lastSnapshot ? { ...lastSnapshot, landmarks: undefined } : {};
    const payload = {
      exportedAt: new Date().toISOString(),
      project: 'AIRFORM-Sakuramachi-v11',
      benchmarks: BENCHMARK_CARD,
      sessionTelemetry: cleanSnapshot,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'airform-sakuramachi-metrics.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  function setVisible(visible) {
    panel.hidden = !visible;
    onResetView?.(visible);
    if (visible) {
      if (isAstraRunning?.()) void pullPreview(true);
      else drawIdleScreen();
    } else if (previewBitmap) {
      previewBitmap.close();
      previewBitmap = null;
    }
  }

  drawIdleScreen();

  return {
    update,
    setVisible,
    toggle: () => setVisible(panel.hidden),
    isVisible: () => !panel.hidden,
    setViewMode,
  };
}
