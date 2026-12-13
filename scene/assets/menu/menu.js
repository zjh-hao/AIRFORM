(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const root = document.documentElement;
  const fileMode = location.protocol === 'file:';
  const base = fileMode ? 'http://127.0.0.1:4297' : location.origin;
  const links = [...byId('worlds').querySelectorAll('a')];
  const status = byId('status'), startup = byId('startup'), help = byId('help');
  const fullscreen = byId('fullscreen');
  const initialHint = byId('hint').textContent;
  let online = false, pending = null, generation = 0;

  byId('guide').onclick = () => help.showModal();
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await root.requestFullscreen();
  };
  document.addEventListener('fullscreenchange', () => {
    fullscreen.title = document.fullscreenElement ? '退出全屏' : '全屏';
    fullscreen.setAttribute('aria-label', fullscreen.title);
  });
  for (const modal of [help, startup]) {
    modal.addEventListener('click', e => {
      const r = modal.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
    });
  }

  function ready() {
    return new Promise(resolve => {
      const marker = new Image();
      const timer = setTimeout(() => resolve(false), 1200);
      marker.onload = marker.onerror = () => {
        clearTimeout(timer);
        resolve(marker.naturalWidth === 7 && marker.naturalHeight === 3);
      };
      marker.src = base + '/scene/assets/airform-v11-ready.svg?t=' + Date.now();
    });
  }
  function connected() {
    online = true;
    status.disabled = true;
    status.textContent = '服务已连接';
    status.classList.add('online');
    const target = pending;
    if (startup.open) startup.close();
    if (target) location.replace(target);
  }
  async function connect(launching = false) {
    const current = ++generation;
    status.disabled = false;
    status.classList.remove('online');
    status.textContent = launching ? '正在启动' : '连接中';
    byId('hint').textContent = launching ? '请在浏览器中允许打开 AIRFORM，正在等待本地服务…' : initialHint;
    const deadline = Date.now() + (launching ? 30000 : 1800);
    do {
      const ok = await ready();
      if (current !== generation) return;
      if (ok) return connected();
      if (Date.now() >= deadline) break;
      await new Promise(resolve => setTimeout(resolve, 650));
    } while (current === generation);
    if (current !== generation) return;
    status.textContent = '启动服务';
    byId('hint').textContent = initialHint;
  }
  startup.onclose = () => { pending = null; };
  byId('launch').onclick = () => void connect(true);
  byId('reconnect').onclick = () => void connect();
  status.onclick = () => { if (!online) startup.showModal(); };
  for (const link of links) {
    link.href = base + link.pathname + link.search;
    link.addEventListener('click', async event => {
      event.preventDefault();
      if (online && await ready()) {
        if (!document.querySelector('dialog[open]')) location.replace(link.href);
        return;
      }
      online = false;
      pending = link.href;
      if (!startup.open) startup.showModal();
      void connect();
    });
    link.addEventListener('auxclick', e => e.preventDefault());
  }
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    if (event.key === '1' || event.key === '2') links[Number(event.key)-1].click();
  });
  // A local file can be opened before the service starts. HTTP pages already came from AIRFORM.
  if (!fileMode || location.hash === '#running') {
    if (location.hash === '#running') {
      try { history.replaceState(null, '', location.href.split('#')[0]); } catch {}
    }
    connected();
  } else void connect();
})();
