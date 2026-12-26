(() => {
  const rows = Array.from(document.querySelectorAll('article'));
  const tools = document.querySelector('.tools');
  const search = tools.querySelector('input');
  const select = tools.querySelector('select');
  const groups = Array.from(tools.querySelectorAll('button'));
  const status = document.getElementById('announce');
  const empty = document.getElementById('empty');
  const fold = text => text.toLowerCase().normalize('NFKC').replace(/[’']/g, '').replace(/\s+/g, ' ');
  const index = rows.map(row => fold([row.textContent, row.dataset.edition,
    ...Array.from(row.querySelectorAll('img'), img => img.alt)].join(' ')));
  const apply = () => {
    const words = fold(search.value).trim().split(' ').filter(Boolean);
    const group = select.value;
    groups.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === group)));
    let count = 0;
    rows.forEach((row, i) => {
      row.hidden = (group !== 'all' && row.dataset.kind !== group) || !words.every(w => index[i].includes(w));
      if (!row.hidden) count++;
    });
    empty.hidden = count !== 0;
    status.textContent = count === 1 ? '1 update' : count + ' updates';
    const first = rows.find(row => !row.hidden);
    rows.forEach(row => row.toggleAttribute('data-first', row === first));
  };
  function reset() {
    select.value = 'all';
    search.value = '';
    apply();
  }
  groups.forEach(b => b.addEventListener('click', () => {
    select.value = b.dataset.filter;
    apply();
    // The desktop topic list stays in view while reading long histories.
    if (document.querySelector('main').getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }));
  select.addEventListener('change', apply);
  search.addEventListener('input', apply);
  document.getElementById('clear').addEventListener('click', () => { reset(); search.focus(); });
  tools.hidden = false;
  window.addEventListener('pageshow', apply);
  apply();

  // Only the date and slug of a public entry live on this device. A direct
  // visit never signs anyone up, and a stale cached page cannot roll time back.
  try {
    const key = 'guide:updates:last-seen';
    const last = localStorage.getItem(key);
    const current = rows[0].dataset.edition;
    const end = rows.findIndex(row => row.dataset.edition === last);
    if (end > 0) rows.slice(0, end).forEach(row => row.setAttribute('data-fresh', ''));
    if (!last || end >= 0 || last.slice(0,10) < current.slice(0,10)) localStorage.setItem(key,current);
  } catch {}

  function reveal() {
    const target = rows.find(row => '#' + row.id === location.hash);
    if (!target) return;
    if (target.hidden) reset();
    target.scrollIntoView({block:'start'});
  }
  if (location.hash) requestAnimationFrame(reveal);
  window.addEventListener('hashchange', reveal);
  let copied, timer;
  for (const link of document.querySelectorAll('.copy')) {
    link.addEventListener('click', async event => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      const url = new URL(link.hash, document.querySelector('link[rel="canonical"]').href).href;
      try {
        await navigator.clipboard.writeText(url);
        copied?.removeAttribute('data-copied');
        copied = link;
        link.setAttribute('data-copied','');
        status.textContent = 'Link copied';
        clearTimeout(timer);
        timer = setTimeout(() => link.removeAttribute('data-copied'), 2000);
      } catch {
        window.prompt('Copy this update link',url);
      }
    });
  }
  // Back from the log returns to the reader's exact scroll position, including
  // a detour from the middle of a chapter. A shared URL has a normal home link.
  const back = document.getElementById('back');
  if (document.referrer && history.length > 1) {
    const from = new URL(document.referrer);
    if (from.origin === location.origin && from.pathname === '/') {
      back.addEventListener('click', event => {
        if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        history.back();
      });
    }
  }
})();
