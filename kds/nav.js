// Prototype switcher in the thin bar above the navigation. Shared by every page.
(function protoSwitch() {
  const btn = document.querySelector('[data-proto-toggle]'), menu = document.querySelector('#proto-menu');
  if (!btn || !menu) return;
  const items = () => [...menu.querySelectorAll('a')];
  const setOpen = (open, focusFirst) => {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) (menu.querySelector('[aria-current]') || items()[0]).focus();
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(menu.hidden, e.detail === 0); });
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true, true); } });
  menu.addEventListener('keydown', (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.focus(); }
    if (e.key === 'Tab') setOpen(false);
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.proto-switch')) setOpen(false); });
})();
