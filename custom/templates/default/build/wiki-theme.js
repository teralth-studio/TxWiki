try {
  const theme = localStorage.getItem("wiki-theme");
  document.documentElement.classList.toggle("dark", theme ? theme === "dark" : document.documentElement.dataset.defaultTheme ? document.documentElement.dataset.defaultTheme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
} catch {}
