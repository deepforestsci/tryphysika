// The settings window. Every change applies at once and is kept in this browser.
const KEY = "physika.settings";
const MIN = 11;
const MAX = 24;
const $ = (id) => document.getElementById(id);
const dialog = $("settings");
const { applySettings } = window; // public/theme.js

export function setUpSettings(onChange) {
  let settings = applySettings();
  onChange(settings);

  // The size on screen: the chosen one, or the default for this screen.
  const size = () =>
    Math.round(
      parseFloat(
        getComputedStyle(document.querySelector(".cm-editor")).fontSize,
      ),
    );

  function show() {
    dialog.querySelector(`[value="${settings.theme}"]`).checked = true;
    $("size").textContent = `${size()} px`;
    $("smaller").disabled = size() <= MIN;
    $("larger").disabled = size() >= MAX;
    $("wrap").checked = settings.wrap;
    $("defaults").disabled =
      settings.theme === "light" && !settings.size && settings.wrap;
  }

  function change(changes) {
    settings = { ...settings, ...changes };
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Cannot be kept, and so cannot be applied either.
    }
    const pressed = document.activeElement;
    refresh();
    // A button that has just been disabled would drop the keyboard focus.
    if (pressed.disabled)
      (
        ({ smaller: $("larger"), larger: $("smaller") })[pressed.id] ??
        dialog.querySelector(":checked")
      ).focus();
  }

  function refresh() {
    settings = applySettings();
    onChange(settings);
    show();
  }

  $("open-settings").onclick = () => {
    show();
    dialog.showModal();
    dialog.querySelector(":checked").focus();
  };
  $("close-settings").onclick = $("done").onclick = () => dialog.close();
  // Only the backdrop belongs to the dialog itself.
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  dialog.onchange = ({ target }) =>
    change(
      target.id === "wrap" ? { wrap: target.checked } : { theme: target.value },
    );
  $("smaller").onclick = () => change({ size: Math.max(MIN, size() - 1) });
  $("larger").onclick = () => change({ size: Math.min(MAX, size() + 1) });
  $("defaults").onclick = () =>
    change({ theme: "light", size: null, wrap: true });

  matchMedia("(prefers-color-scheme: dark)").onchange = refresh;
  addEventListener("storage", (e) => {
    if (!e.key || e.key === KEY) refresh(); // changed in another tab
  });
}
