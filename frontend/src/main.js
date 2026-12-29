import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import {
  BookOpen,
  CodeXml,
  createElement,
  ExternalLink,
  LayoutGrid,
  Link,
  PencilLine,
  Play,
  RotateCcw,
  Search,
  X,
} from "lucide";
import { createEditor, symbols } from "./editor.js";
import { showIdle, showResult, showRunning } from "./output.js";
import "./style.css";

const icons = {
  book: BookOpen,
  close: X,
  code: CodeXml,
  external: ExternalLink,
  library: LayoutGrid,
  link: Link,
  pencil: PencilLine,
  play: Play,
  reset: RotateCcw,
  search: Search,
};
for (const slot of document.querySelectorAll("[data-icon]")) {
  const svg = createElement(icons[slot.dataset.icon]);
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add(...slot.classList);
  slot.replaceWith(svg);
}

const $ = (id) => document.getElementById(id);
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
$("run-key").textContent = mac ? "⌘↵" : "Ctrl ↵";
$("own-key").textContent = mac ? "⇧⌘↵" : "Ctrl⇧↵";

// ---- What is open ----------------------------------------------------------

const SAVED = "physika.playground";
const FALLBACK = `# kinetic energy of a 3 kg mass at speeds 1, 2 and 3 m/s
m : ℝ = 3.0
v : ℝ[3] = [1.0, 2.0, 3.0]
E : ℝ[3] = 0.5 * m * v * v
E
`;
let samples = [];
let current = null; // the sample being edited, or null for the visitor's own code
let mine = ""; // the visitor's own code, kept while they look at samples

const editor = createEditor($("editor"), {
  onChange: () => {
    save();
    updateTitle();
  },
  onRun: run,
});

function save() {
  if (!current) mine = editor.code;
  try {
    localStorage.setItem(
      SAVED,
      JSON.stringify({ code: editor.code, sample: current?.id, mine }),
    );
  } catch {
    // Private browsing: the code just is not remembered.
  }
}

function saved() {
  try {
    return JSON.parse(localStorage.getItem(SAVED));
  } catch {
    return null;
  }
}

const edited = () => !!current && editor.code !== current.code;

function updateTitle() {
  $("title").textContent = current?.title ?? "Your code";
  $("title").classList.toggle("edited", edited());
  $("docs").hidden = !current;
  $("own-hint").textContent = mine.trim()
    ? "Open your program"
    : "Start from a blank page";
  if (current) $("docs").href = current.docs;
  $("reset").hidden = !edited();
}

function open(sample, code = sample?.code ?? "") {
  current = sample;
  editor.code = code;
  save();
  updateTitle();
  for (const button of $("sample-list").querySelectorAll("button")) {
    if (button.dataset.id === sample?.id)
      button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  for (const button of ownButtons) {
    if (sample) button.removeAttribute("aria-current");
    else button.setAttribute("aria-current", "true");
  }
}

// Switch to a sample, or to the visitor's own code.
function choose(sample) {
  const before = { sample: current, code: editor.code };
  const losing = edited() && sample !== current;
  open(sample, sample ? sample.code : mine);
  history.replaceState(null, "", sample ? "?example=" + sample.id : "/");
  showIdle(sample);
  $("status").textContent = "";
  toggleSamples(false);
  if (losing)
    toast("Your changes to the example were dropped.", () => {
      open(before.sample, before.code);
      history.replaceState(null, "", "?example=" + before.sample.id);
    });
}

const ownButtons = document.querySelectorAll(".own");
function openOwn() {
  if (current) choose(null);
  else toggleSamples(false);
  editor.focus();
}
for (const button of ownButtons) {
  button.onclick = openOwn;
  button.title = `Write your own code (${mac ? "⇧⌘↵" : "Ctrl+Shift+Enter"})`;
  button.setAttribute(
    "aria-keyshortcuts",
    mac ? "Meta+Shift+Enter" : "Control+Shift+Enter",
  );
}
// Next to the Run shortcut, and not used by browsers or the editor.
addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.shiftKey || !(e.metaKey || e.ctrlKey)) return;
  if (e.repeat || e.isComposing || $("zoom").open) return;
  e.preventDefault();
  openOwn();
});

// ---- Examples --------------------------------------------------------------

function listSamples() {
  const query = $("search").value.trim().toLowerCase();
  const list = $("sample-list");
  list.replaceChildren();
  for (const group of samples) {
    const matches = group.samples.filter((s) =>
      `${s.title} ${s.description} ${group.title}`
        .toLowerCase()
        .includes(query),
    );
    if (!matches.length) continue;
    const heading = document.createElement("h3");
    heading.textContent = group.title;
    const section = document.createElement("section");
    section.append(heading);
    list.append(section);
    for (const sample of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.id = sample.id;
      const title = document.createElement("b");
      title.textContent = sample.title;
      const description = document.createElement("span");
      description.textContent = sample.description;
      button.append(title, description);
      if (sample.id === current?.id)
        button.setAttribute("aria-current", "true");
      button.onclick = () => choose(sample);
      section.append(button);
    }
  }
  if (!list.children.length) {
    const none = document.createElement("p");
    none.textContent = samples.length
      ? "No examples match."
      : "Examples could not be loaded. You can still write and run code.";
    list.append(none);
  }
}

function toggleSamples(show) {
  document.body.classList.toggle("show-samples", show);
  if (show) $("search").focus({ preventScroll: true });
}

$("search").oninput = listSamples;
$("open-samples").onclick = () => toggleSamples(true);
$("close-samples").onclick = $("scrim").onclick = () => toggleSamples(false);
addEventListener("keydown", (e) => {
  if (e.key === "Escape") toggleSamples(false);
});

// ---- Sharing ---------------------------------------------------------------

const encode = (text) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const decode = (text) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
      c.charCodeAt(0),
    ),
  );

$("share").onclick = async () => {
  const link =
    location.origin +
    (current && !edited()
      ? "/?example=" + current.id
      : "/#code=" + encode(editor.code));
  try {
    await navigator.clipboard.writeText(link);
    toast("Link copied.");
  } catch {
    prompt("Copy this link:", link);
  }
};
$("reset").onclick = () => {
  const code = editor.code;
  const sample = current;
  open(sample);
  toast("Example restored.", () => open(sample, code));
};

let toastTimer;
function toast(message, undo) {
  const box = $("toast");
  box.firstElementChild.textContent = message;
  const button = box.lastElementChild;
  button.hidden = !undo;
  button.onclick = () => {
    undo();
    box.hidden = true;
  };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), undo ? 9000 : 3000);
}

// ---- Scrollbars ------------------------------------------------------------

// style.css shows a scrollbar while its area is hovered or has this class.
const scrolling = new WeakMap();
addEventListener(
  "scroll",
  ({ target }) => {
    const area = target === document ? document.documentElement : target;
    area.classList.add("scrolling");
    clearTimeout(scrolling.get(area));
    scrolling.set(
      area,
      setTimeout(() => area.classList.remove("scrolling"), 900),
    );
  },
  { capture: true, passive: true },
);

// ---- Symbols ---------------------------------------------------------------

for (const [symbol, name, meaning] of symbols) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = symbol;
  button.title = `${meaning} (or type \\${name})`;
  button.setAttribute("aria-label", "Insert " + meaning);
  // Keep the cursor where it is in the editor.
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => editor.insert(symbol);
  $("symbols").append(button);
}

// ---- Running ---------------------------------------------------------------

let running = false;
async function run() {
  if (running) return;
  if (!editor.code.trim()) {
    toast("Write some code first, or pick an example.");
    editor.focus();
    return;
  }
  running = true;
  $("run").disabled = true;
  const started = performance.now();
  const seconds = () => ((performance.now() - started) / 1000).toFixed(1);
  const tick = () => ($("status").textContent = `Running ${seconds()} s`);
  tick();
  const timer = setInterval(tick, 100);
  showRunning();
  if (matchMedia("(max-width: 860px)").matches)
    $("output").parentElement.scrollIntoView({ behavior: "smooth" });
  let result;
  try {
    const response = await fetch("/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: editor.code }),
    });
    result = await response.json();
    result.refused = !response.ok;
  } catch {
    result = {
      stdout: "",
      stderr:
        "Could not reach the server. Check your connection and try again.",
      refused: true,
    };
  }
  clearInterval(timer);
  $("status").textContent = result.refused ? "" : `Finished in ${seconds()} s`;
  showResult(result);
  $("run").disabled = false;
  running = false;
}
$("run").onclick = run;

// ---- Start -----------------------------------------------------------------

async function start() {
  try {
    const response = await fetch("/samples");
    if (response.ok) samples = await response.json();
  } catch {
    // listSamples explains.
  }
  const all = samples.flatMap((g) => g.samples);
  const find = (id) => all.find((s) => s.id === id) ?? null;

  const shared = /^#code=([\w-]+)$/.exec(location.hash)?.[1];
  const wanted = find(new URLSearchParams(location.search).get("example"));
  const last = saved();
  mine = last?.mine ?? (last && !last.sample ? last.code : "");
  let code;
  try {
    code = shared && decode(shared);
  } catch {
    // A damaged link: fall through to the normal start page.
  }
  if (code) {
    const before = mine;
    open(null, code);
    history.replaceState(null, "", "/");
    if (before.trim() && before !== code)
      toast("Shared code opened in place of yours.", () => open(null, before));
  } else if (wanted && last?.sample !== wanted.id) open(wanted);
  else if (last && !find(last.sample)) open(null, mine || last.code);
  else if (last?.code.trim()) open(find(last.sample), last.code);
  else if (all.length) open(all[0]);
  else open(null, FALLBACK);
  showIdle(current);
  listSamples();
}
start();
