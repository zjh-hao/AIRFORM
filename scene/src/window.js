// All three views share the same desktop window, even across navigations.
(() => {
  const button = document.getElementById('fullscreen');
  const desktop = () => window.pywebview?.api?.desktop_fullscreen;
  function update(active) {
    if (!button) return;
    button.hidden = !desktop() && !document.fullscreenEnabled;
    button.title = active ? '退出全屏 (F11)' : '全屏 (F11)';
    button.setAttribute('aria-label', button.title);
  }
  async function toggle() {
    if (desktop()) update(await desktop()('toggle'));
    else if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.fullscreenEnabled) await document.documentElement.requestFullscreen();
  }
  if (button) button.onclick = toggle;
  window.addEventListener('pywebviewready', async () => {
    if (button && desktop()) update(await desktop()('status'));
  });
  document.addEventListener('fullscreenchange', () => update(!!document.fullscreenElement));
  document.addEventListener('keydown', async event => {
    if (event.repeat) return;
    if (event.key === 'F11') {
      event.preventDefault();
      await toggle();
    } else if (event.key === 'Escape' && desktop() && !document.querySelector('dialog[open]')) {
      update(await desktop()('exit'));
    }
  });
  if (location.protocol === 'file:') {
    const fatal = document.getElementById('fatal');
    if (fatal) {
      document.getElementById('loadlabel').hidden = true;
      fatal.textContent = '请从 AIRFORM.exe 或源码目录的 AIRFORM.cmd 进入场景。';
      fatal.hidden = false;
    }
  }
  update(false);
})();
