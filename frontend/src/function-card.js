// What a built-in function does: shown on hover, and next to the suggestions.
// The text comes from the code behind it: see samples/functions.py.
function element(name, className, ...children) {
  const node = document.createElement(name);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

// Text in which `this` is code.
const prose = (text) =>
  text
    .split("`")
    .map((part, i) => (i % 2 ? element("code", "", part) : part))
    .filter(Boolean);

function link(text, href) {
  const a = element("a", "", text, element("span", "", " ↗"));
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.lastChild.setAttribute("aria-hidden", "true");
  return a;
}

export function functionCard(info) {
  const { name, text, path, library, example, docs, source } = info;
  const args = info.arguments ?? "";
  const card = element("div", "function-card");
  const title = element("div", "function-title", element("b", "", name));
  // The arguments of torch.cat are not quite those of concat.
  if (!library) title.append(`(${args})`);
  card.append(title);
  if (text) card.append(element("p", "", ...prose(text)));
  if (library)
    card.append(
      element(
        "p",
        "",
        `From ${library}: `,
        element("code", "", `${path}(${args})`),
      ),
    );
  if (info.parameters?.length) {
    const list = element("dl");
    for (const { name, text } of info.parameters)
      list.append(element("dt", "", name), element("dd", "", ...prose(text)));
    card.append(list);
  }
  if (example)
    card.append(
      element("small", "", "Used in Physika"),
      element("pre", "", example),
    );
  const links = element("div", "function-links");
  if (docs) links.append(link(`${library} docs`, docs));
  if (source)
    links.append(link(library ? "View in Physika" : "View definition", source));
  if (links.childNodes.length) card.append(links);
  // A click must not take the cursor out of the code, which closes the card.
  card.onmousedown = (e) => e.preventDefault();
  return card;
}
