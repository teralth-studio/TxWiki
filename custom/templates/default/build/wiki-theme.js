try {
  const root = document.documentElement;
  const saved = localStorage.getItem("txwiki.theme");
  const selected = saved || root.dataset.defaultTheme ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.classList.toggle("dark", selected === "dark");
} catch {}
