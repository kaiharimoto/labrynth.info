/* Guide updates · begin */
(function installGuideUpdates() {
  // This is an opt-in, public link from a guide. A local preview, different domain
  // or untrusted link must never be promoted into the site's navigation.
  const head = document.querySelector('.running-head');
  const button = head?.querySelector('#nav-button');
  const link = Array.from(document.querySelectorAll('.cg-reader .cg-block .cg-links a')).find(a => {
    const label = a.cloneNode(true);
    label.querySelectorAll('[aria-hidden]').forEach(el => el.remove());
    return label.textContent.trim() === 'Guide updates' &&
      a.protocol === 'https:' && a.origin === window.location.origin &&
      a.pathname === '/updates/' && !a.search && !a.hash && !a.username && !a.password;
  });
  if (!link || !button || head.querySelector('.guide-updates')) return;
  const nav = document.createElement('a');
  nav.className = 'guide-updates';
  nav.href = '/updates/';
  nav.textContent = 'Updates';
  head.insertBefore(nav, button);
  const end = document.querySelector('.reader-end');
  if (end) {
    const other = nav.cloneNode(true);
    other.textContent = 'Guide updates';
    end.prepend(other);
  }
  // The edition is supplied by sites with a dated log. Mark only return visits.
  const edition = document.querySelector('meta[name="guide-edition"]')?.content;
  if (!edition) return;
  const key = 'guide:updates:last-seen';
  function refresh() {
    try {
      const seen = localStorage.getItem(key);
      if (!seen) localStorage.setItem(key, edition);
      const fresh = seen && seen !== edition && seen.slice(0,10) <= edition.slice(0,10);
      nav.toggleAttribute('data-new', !!fresh);
      nav.setAttribute('aria-label', fresh ? 'Updates, new entries' : 'Updates');
    } catch {} // Storage can be disabled. The link still works.
  }
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', e => { if (e.key === key) refresh(); });
})();
/* Guide updates · end */
