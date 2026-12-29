// Adds the site's navigation to Physika Simulator's game library, and removes
// the loading screen (loading.html) once the library is on the page.
// deploy/caddy/Dockerfile loads this into the simulator's page.
const links = [
  ["Playground", "/"],
  ["Simulator", "/simulator/"],
  ["Docs", "https://physika.readthedocs.io/en/latest/"],
];

const nav = document.createElement("nav");
nav.className = "site-nav";
nav.setAttribute("aria-label", "Main");
for (const [name, href] of links) {
  const link = document.createElement("a");
  link.textContent = name;
  link.href = href;
  if (href === "/simulator/") link.setAttribute("aria-current", "page");
  if (href.startsWith("https:")) {
    link.target = "_blank";
    link.rel = "noopener";
  }
  nav.append(link);
}

// The library is redrawn every time it opens.
const menu = document.getElementById("menu");
const place = () => {
  const bar = menu.querySelector(".m-bar");
  if (bar && !bar.contains(nav)) bar.children[0].after(nav);
};
new MutationObserver(place).observe(menu, { childList: true });
place();

// Modules run in order, so the simulator has started by now, or it has failed.
const loading = document.getElementById("loading");
if (menu.querySelector(".m-bar")) {
  await Promise.race([
    document.fonts.ready,
    new Promise((done) => setTimeout(done, 1000)),
  ]);
  loading.classList.add("done");
  setTimeout(() => loading.remove(), 400);
} else {
  loading.classList.add("failed");
  loading.querySelector("small").textContent =
    "The simulator could not start. Check your connection, and that WebGL is turned on in your browser.";
  const retry = document.createElement("button");
  retry.textContent = "Try again";
  retry.onclick = () => location.reload();
  loading.append(retry);
}
