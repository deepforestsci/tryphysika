import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import {
  BookOpen,
  CodeXml,
  createElement,
  ExternalLink,
  Gamepad2,
  LayoutGrid,
  Link,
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
  gamepad: Gamepad2,
  library: LayoutGrid,
  link: Link,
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

// ---- What is open ----------------------------------------------------------

const SAVED = "physika.playground";
const FALLBACK = `# kinetic energy of a 3 kg mass at speeds 1, 2 and 3 m/s
m : ℝ = 3.0
v : ℝ[3] = [1.0, 2.0, 3.0]
E : ℝ[3] = 0.5 * m * v * v
E
`;
let samples = [];
let current = null; // the sample being edited, if any

const editor = createEditor($("editor"), {
  onChange: () => {
    save();
    updateTitle();
  },
  onRun: run,
});

function save() {
  try {
    localStorage.setItem(
      SAVED,
      JSON.stringify({ code: editor.code, sample: current?.id }),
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
  $("title").textContent = current?.title ?? "Your program";
  $("title").classList.toggle("edited", edited());
  $("docs").hidden = !current;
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
}

function choose(sample) {
  const before = { sample: current, code: editor.code };
  // Only offer to undo when something the visitor wrote was replaced.
  const losing = before.code.trim() && (!current || edited());
  open(sample);
  history.replaceState(null, "", "?example=" + sample.id);
  showIdle(sample);
  $("status").textContent = "";
  toggleSamples(false);
  if (losing)
    toast("Your code was replaced.", () => {
      open(before.sample, before.code);
      history.replaceState(null, "", "/");
    });
}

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
    list.append(heading);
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
      list.append(button);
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
  let code;
  try {
    code = shared && decode(shared);
  } catch {
    // A damaged link: fall through to the normal start page.
  }
  if (code) {
    open(null, code);
    history.replaceState(null, "", "/");
  } else if (wanted && last?.sample !== wanted.id) open(wanted);
  else if (last?.code?.trim()) open(find(last.sample), last.code);
  else if (all.length) open(all[0]);
  else open(null, FALLBACK);
  showIdle(current);
  listSamples();
}
start();
