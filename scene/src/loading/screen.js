// Start before the larger Three.js module graph is ready.
const screen = document.getElementById('loadlabel');
const hud = document.getElementById('hud');
const lake = document.body.classList.contains('world-lake');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('shot');
const other = screen.querySelector('.sketch-switch');
const menu = screen.querySelector('.sketch-menu');
const worldSwitch = document.getElementById('world-switch');
const status = screen.querySelector('[role="status"]');
let canvas = screen.querySelector('canvas');
let worker, painter, percent = 0;

hud.inert = true;
menu.hidden = !location.pathname.startsWith('/scene/');
other.textContent = worldSwitch.textContent;
worldSwitch.href = new URL(worldSwitch.href).pathname + location.search;
other.href = worldSwitch.href;
for (const link of [menu, other]) {
  link.addEventListener('click', e => {
    e.preventDefault();
    // Reuse the scene's switch handler so it can release GPU resources first.
    if (link === other) worldSwitch.click();
    else location.replace(link.href);
  });
  link.addEventListener('auxclick', e => e.preventDefault());
}

const settings = { lake, still, width: Math.min(2200, Math.max(1100, Math.round(canvas.clientWidth * devicePixelRatio))) };

async function drawLocally() {
  worker?.terminate();
  worker = null;
  // A transferred canvas cannot be reused on the main thread.
  const replacement = canvas.cloneNode();
  canvas.replaceWith(replacement);
  canvas = replacement;
  const { paint } = await import('./painter.js');
  if (!screen.hidden) {
    painter = paint(canvas, settings);
    painter?.progress(percent);
  }
}

function start() {
  if (window.Worker && canvas.transferControlToOffscreen) {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onerror = event => {
        event.preventDefault();
        if (!screen.hidden) drawLocally();
      };
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ surface, settings }, [surface]);
      return;
    } catch { /* Fall through if this browser only supports classic workers. */ }
  }
  drawLocally();
}

function progress(value, message) {
  percent = value;
  worker?.postMessage(percent);
  painter?.progress(percent);
  status.textContent = message;
  screen.querySelector('b').textContent = percent + '%';
  screen.querySelector('i').style.transform = 'scaleX(' + percent / 100 + ')';
}

function close() {
  screen.hidden = true;
  hud.inert = false;
  worker?.terminate();
  worker = null;
  painter?.stop();
  canvas.remove();
}

async function finish() {
  if (screen.hidden) return;
  progress(100, lake ? '镜湖已就绪' : '樱町已就绪');
  if (!still) {
    const fade = screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, easing: 'ease-in', fill: 'forwards' });
    await fade.finished.catch(() => {});
  }
  close();
}

export const loading = { progress, finish, close };
addEventListener('pagehide', close, { once: true });
start();
