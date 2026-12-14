(() => {
  'use strict';
  const help = document.getElementById('help');
  const links = [...document.querySelectorAll('#worlds a')];
  document.getElementById('guide').onclick = () => help.showModal();
  help.addEventListener('click', event => {
    const r = help.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right ||
        event.clientY < r.top || event.clientY > r.bottom) help.close();
  });
  for (const link of links) {
    link.addEventListener('click', event => {
      event.preventDefault();
      location.replace(link.href);
    });
    link.addEventListener('auxclick', event => event.preventDefault());
  }
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || help.open) return;
    if (event.key === '1' || event.key === '2') links[Number(event.key) - 1].click();
  });
})();
