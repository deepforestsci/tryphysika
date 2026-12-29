// Adds the site's navigation to Physika Simulator's game library.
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
