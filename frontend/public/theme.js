// Applies the visitor's settings. A plain script in <head>, so that a dark page
// is never white first. src/settings.js calls it again when a setting changes.
window.applySettings = () => {
  let settings = {};
  try {
    settings = JSON.parse(localStorage.getItem("physika.settings")) ?? {};
  } catch {
    // Storage is turned off, or holds something else.
  }
  const theme = ["dark", "system"].includes(settings.theme)
    ? settings.theme
    : "light";
  const size = Number.isInteger(settings.size) ? settings.size : null;
  const wrap = settings.wrap !== false;
  const root = document.documentElement;
  const dark =
    theme === "dark" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  if (size) root.style.setProperty("--code-size", size + "px");
  else root.style.removeProperty("--code-size"); // the stylesheet's default
  return { theme, size, wrap };
};
window.applySettings();
