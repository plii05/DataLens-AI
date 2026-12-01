// Apply saved preferences before the stylesheet paints.
(() => {
  const root = document.documentElement;
  let language = 'zh-CN';
  let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try {
    if (localStorage.getItem('datalens.appearance.language') === 'en') language = 'en';
    const saved = localStorage.getItem('datalens.appearance.theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch { /* Use defaults when browser storage is unavailable. */ }
  root.lang = language;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#070a10' : '#f9fbfe';
})();
