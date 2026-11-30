try {
  const theme = localStorage.getItem('wiki-theme') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  if (theme === 'light') document.documentElement.classList.add('theme-light');
} catch {}
