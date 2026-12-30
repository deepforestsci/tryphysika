import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import {
  BookOpen,
  Check,
  CodeXml,
  Copy,
  createElement,
  Download,
  ExternalLink,
  FileCode,
  FilePlus,
  Files,
  FolderInput,
  Link,
  Minus,
  Monitor,
  Moon,
  PencilLine,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sun,
  Superscript,
  Trash2,
  X,
} from "lucide";
import { createEditor, setSymbols } from "./editor.js";
import {
  baseName,
  EXTENSION,
  fileName,
  getDraft,
  getOpen,
  listFiles,
  MAX_SIZE,
  newId,
  putDraft,
  putFile,
  putOpen,
  removeFile,
  slug,
} from "./files.js";
import { showIdle, showResult, showRunning } from "./output.js";
import { setUpSettings } from "./settings.js";
import { setSuperscripts } from "./superscript.js";
import "./style.css";

const icons = {
  add: FilePlus,
  book: BookOpen,
  close: X,
  code: CodeXml,
  copy: Copy,
  done: Check,
  download: Download,
  external: ExternalLink,
  file: FileCode,
  files: Files,
  import: FolderInput,
  larger: Plus,
  link: Link,
  moon: Moon,
  play: Play,
  rename: PencilLine,
  reset: RotateCcw,
  save: Save,
  search: Search,
  settings: Settings,
  smaller: Minus,
  sun: Sun,
  superscript: Superscript,
  system: Monitor,
  trash: Trash2,
};
function icon(name) {
  const svg = createElement(icons[name]);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
for (const slot of document.querySelectorAll("[data-icon]")) {
  const svg = icon(slot.dataset.icon);
  svg.classList.add(...slot.classList);
  slot.replaceWith(svg);
}

const $ = (id) => document.getElementById(id);

// ---- Shortcuts -------------------------------------------------------------

// Chosen to stay clear of what browsers and the editor already use.
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const shortcuts = [
  { id: "new", key: "Enter", shift: true, run: newFile },
  { id: "save", key: "s", run: saveCurrent },
  { id: "copy", key: "x", shift: true, run: copyCode },
  { id: "search", key: "k", run: toggleSearch },
];
for (const { id, key, shift } of shortcuts) {
  const name = key === "Enter" ? key : key.toUpperCase();
  $(id).title += mac
    ? ` (${shift ? "⇧" : ""}⌘${key === "Enter" ? "↵" : name})`
    : ` (Ctrl+${shift ? "Shift+" : ""}${name})`;
  $(id).setAttribute(
    "aria-keyshortcuts",
    `${mac ? "Meta" : "Control"}+${shift ? "Shift+" : ""}${name}`,
  );
}
$("run-key").textContent = mac ? "⌘↵" : "Ctrl ↵";
$("run").title += mac ? " (⌘↵)" : " (Ctrl+Enter)";
$("search-key").textContent = mac ? "⌘K" : "Ctrl K";
$("new-key").textContent = mac ? "⇧⌘↵" : "Ctrl⇧↵";
// Works in the editor, which handles it: see superscript.js.
$("superscript").title += mac ? " (⌘.)" : " (Ctrl+.)";
$("superscript").setAttribute(
  "aria-keyshortcuts",
  mac ? "Meta+." : "Control+.",
);

addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    toggleFiles(false);
    toggleGreek(false);
  }
  if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.isComposing) return;
  // On a non-Latin keyboard, go by where the key is.
  const key =
    /^Key[A-Z]$/.test(e.code) && !/^[a-z]$/i.test(e.key)
      ? e.code.slice(3)
      : e.key;
  const shortcut = shortcuts.find(
    (s) =>
      s.key.toLowerCase() === key.toLowerCase() && !!s.shift === e.shiftKey,
  );
  if (!shortcut) return;
  e.preventDefault();
  if (e.repeat || document.querySelector("dialog[open]") || !current) return;
  document.querySelector("input.rename")?.blur(); // keeps the typed name
  shortcut.run();
});

// ---- What is open ----------------------------------------------------------

const WELCOME = {
  id: "welcome",
  title: "Your first program",
  code: `# kinetic energy of a 3 kg mass at speeds 1, 2 and 3 m/s
m : ℝ = 3.0
v : ℝ[3] = [1.0, 2.0, 3.0]
E : ℝ[3] = 0.5 * m * v * v
E
`,
};
let samples = []; // groups of examples
let files = listFiles();
// A file, an example or the code from a shared link. Its `code` is the saved
// version; edits are kept as a draft until they are saved.
let current = null;
let frontPage = null; // the example a first visit shows at /

// What search engines read, as index.html has it: see describe().
const siteTitle = document.title;
const description = document.querySelector('meta[name="description"]');
const siteDescription = description.content;
const canonical = document.createElement("link");
canonical.rel = "canonical";

const title = $("title");
const editor = createEditor($("editor"), {
  onChange: edit,
  onRun: run,
  onSuperscript: (on) => $("superscript").setAttribute("aria-pressed", on),
  onMissing: (c) => toast(`Physika has no superscript ${c}.`),
});
setUpSettings(editor.applySettings);

const edited = () => editor.code !== current.code;
const hasDraft = ({ id, code }) => (getDraft(id) ?? code) !== code;
const titleOf = (doc) => (doc.file ? doc.name : doc.title);

function edit() {
  if (!current) return;
  putDraft(current.id, edited() ? editor.code : null);
  update();
}

function open(doc, atRoot) {
  current = doc;
  frontPage = atRoot ? doc : null;
  editor.code = getDraft(doc.id) ?? doc.code;
  putOpen(doc.id);
  history.replaceState(null, "", (!atRoot && doc.url) || "/");
  showIdle(doc);
  $("status").textContent = "";
  update();
}

// Show the state of the open file in the title bar and the sidebar.
function update() {
  if (title.textContent !== titleOf(current))
    title.textContent = titleOf(current);
  title.classList.toggle("edited", edited());
  $("rename").hidden = !current.file;
  $("docs").hidden = !current.docs;
  if (current.docs) $("docs").href = current.docs;
  $("reset").hidden = !edited();
  $("save").disabled = !!current.file && !edited();
  describe();
  for (const row of $("list").querySelectorAll("[data-id]")) {
    const isOpen = row.dataset.id === current.id;
    row.classList.toggle("open", isOpen);
    if (isOpen) {
      row.classList.toggle("edited", edited());
      row.firstElementChild.setAttribute("aria-current", "true");
    } else row.firstElementChild.removeAttribute("aria-current");
  }
}

// Each example is a page of its own to a search engine. The front page, and
// anything of the visitor's own, count as the front page.
function describe() {
  const front = current === frontPage && !edited();
  const example = !front && examples().includes(current);
  document.title = front
    ? siteTitle
    : `${titleOf(current)} · Physika Playground`;
  description.content = example
    ? `${current.description}. Run and change this Physika example in your browser.`
    : siteDescription;
  // Not in the HTML: a search engine should see only one answer.
  canonical.href = "https://tryphysika.com" + (example ? current.url : "/");
  if (!canonical.isConnected) document.head.append(canonical);
}

// ---- Files -----------------------------------------------------------------

const names = (except) => files.filter((f) => f !== except).map((f) => f.name);

function store(file) {
  if (putFile(file)) return true;
  toast("Your browser could not store the file. Download it to keep it.");
  return false;
}

function addFile(name, code) {
  const file = {
    id: newId(),
    name: fileName(name, names()) || fileName("untitled", names()),
    code,
    file: true,
  };
  if (!store(file)) return null;
  files.push(file);
  return file;
}

function newFile() {
  // Use a blank file that is already there.
  const blank = files.find(
    (f) =>
      /^untitled(-\d+)?\.phyk$/.test(f.name) && !(getDraft(f.id) ?? f.code),
  );
  const file = blank ?? addFile("untitled", "");
  if (!file) return;
  if (file !== current) open(file);
  $("search").value = "";
  list();
  toggleFiles(false);
  editor.focus();
}

function saveCurrent() {
  if (current.file) {
    const file = { ...current, code: editor.code };
    if (!store(file)) return;
    current.code = file.code;
    putDraft(current.id, null);
    update();
    toast(`Saved ${current.name}`);
    return;
  }
  // An example or a shared link: the edits move into a new file.
  const file = addFile(slug(current.title), editor.code);
  if (!file) return;
  putDraft(current.id, null);
  current = file;
  putOpen(file.id);
  history.replaceState(null, "", "/");
  $("search").value = "";
  list();
  toast(`Saved as ${file.name}`);
  rename(file, title);
}

// Edit a file's name in place of `label`.
function rename(file, label) {
  const input = document.createElement("input");
  input.className = "rename";
  input.value = file.name;
  input.maxLength = 70;
  input.spellcheck = false;
  input.setAttribute("aria-label", "File name");
  let finished = false;
  const finish = (keep, back) => {
    if (finished) return;
    finished = true;
    const name = keep && fileName(input.value, names(file));
    if (name && name !== file.name && store({ ...file, name }))
      file.name = name;
    input.replaceWith(label);
    // Leave the rows alone after a click elsewhere: it may be on one of them.
    const shown = $("list").querySelector(`[data-id="${file.id}"] span`);
    if (shown) shown.textContent = file.name;
    if (!back) return update();
    list();
    editor.focus();
  };
  input.onblur = () => finish(true);
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.metaKey || e.ctrlKey || !["Enter", "Escape"].includes(e.key)) return;
    // The editor gets the focus next, but not this key.
    e.preventDefault();
    e.stopPropagation();
    finish(e.key === "Enter", true);
  };
  label.replaceWith(input);
  input.focus();
  input.setSelectionRange(0, baseName(file.name).length);
}

function download(file) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([getDraft(file.id) ?? file.code], { type: "text/plain" }),
  );
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function remove(file) {
  const draft = getDraft(file.id);
  const wasOpen = file === current;
  removeFile(file.id);
  putDraft(file.id, null);
  files = files.filter((f) => f !== file);
  if (wasOpen) open(files[0] ?? examples()[0] ?? WELCOME);
  list();
  toast(`Deleted ${file.name}`, () => {
    file.name = fileName(file.name, names());
    if (!store(file)) return;
    putDraft(file.id, draft);
    files.push(file);
    if (wasOpen) open(file);
    list();
  });
}

$("import").onclick = () => $("import-files").click();
// iPhones and iPads do not know the extension and would grey out every file.
if (!(mac && navigator.maxTouchPoints > 1))
  $("import-files").accept = EXTENSION;
$("import-files").onchange = async (e) => {
  const chosen = [...e.target.files];
  e.target.value = ""; // so that the same file can be chosen again
  const problems = [];
  let last;
  for (const item of chosen) {
    if (!item.name.toLowerCase().endsWith(EXTENSION)) {
      problems.push(`${item.name} is not a ${EXTENSION} file.`);
      continue;
    }
    let code;
    try {
      code = new TextDecoder("utf-8", { fatal: true })
        .decode(await item.arrayBuffer())
        .replace(/\r\n?/g, "\n");
    } catch {
      problems.push(`${item.name} could not be read as text.`);
      continue;
    }
    if (code.length > MAX_SIZE) {
      problems.push(`${item.name} is too long to run here.`);
      continue;
    }
    // Importing the same file twice opens the first copy.
    last =
      files.find((f) => f.name === item.name && f.code === code) ??
      addFile(item.name, code);
    if (!last) return; // no room, and addFile said so
  }
  if (last) {
    open(last);
    $("search").value = "";
    list();
    toggleFiles(false);
  }
  if (problems.length) toast(problems.join(" "));
  else if (last)
    toast(
      chosen.length > 1
        ? `Imported ${chosen.length} files`
        : `Imported ${last.name}`,
    );
};

// Another tab changed something.
addEventListener("storage", (e) => {
  if (e.key && !e.key.startsWith("physika.file.")) return;
  const stored = listFiles();
  const follow = current?.file && !edited();
  // Keep the objects we have: `current` may be one of them.
  files = stored.map((file) => {
    const known = files.find((f) => f.id === file.id);
    return known ? Object.assign(known, file) : file;
  });
  if (current?.file && !files.includes(current)) files.push(current);
  if (follow && edited()) editor.code = current.code;
  if (!document.querySelector("input.rename")) list();
});

// ---- Sidebar ---------------------------------------------------------------

const examples = () => samples.flatMap((group) => group.samples);

function row(doc) {
  const item = document.createElement("div");
  item.className = "file";
  item.dataset.id = doc.id;
  item.classList.toggle("edited", hasDraft(doc));
  const button = document.createElement("button");
  button.type = "button";
  const label = document.createElement("span");
  label.textContent = titleOf(doc);
  button.append(icon("file"), label);
  button.title = doc.description ?? titleOf(doc);
  button.onclick = () => {
    // Choosing the front page's example goes to its own page.
    if (doc !== current || doc === frontPage) open(doc);
    toggleFiles(false);
  };
  item.append(button);
  if (!doc.file) return item;

  const startRename = () => rename(doc, button);
  button.ondblclick = startRename;
  button.onkeydown = (e) => {
    if (e.key === "F2") startRename();
  };
  for (const [name, text, action] of [
    ["rename", "Rename", startRename],
    ["download", "Download", () => download(doc)],
    ["trash", "Delete", () => remove(doc)],
  ]) {
    const tool = document.createElement("button");
    tool.type = "button";
    tool.className = "tool";
    tool.title = text;
    tool.setAttribute("aria-label", `${text} ${doc.name}`);
    tool.append(icon(name));
    tool.onclick = action;
    item.append(tool);
  }
  return item;
}

function section(title, rows) {
  const heading = document.createElement("h3");
  heading.textContent = title;
  const node = document.createElement("section");
  node.append(heading, ...rows);
  $("list").append(node);
}

function note(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

function list() {
  const query = $("search").value.trim().toLowerCase();
  const matches = (...text) => text.join(" ").toLowerCase().includes(query);
  files.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  $("list").replaceChildren();
  const mine = files.filter((f) => matches(f.name));
  if (mine.length) section("Your files", mine.map(row));
  else if (!query)
    section("Your files", [
      note(
        `Press ${mac ? "⌘S" : "Ctrl+S"} to save what you are working on, or start a new file.`,
      ),
    ]);
  for (const group of samples) {
    const found = group.samples.filter((s) =>
      matches(s.title, s.description, group.title),
    );
    if (found.length) section(group.title, found.map(row));
  }
  if (!samples.length && !query)
    section("Examples", [
      note("Examples could not be loaded. You can still write and run code."),
    ]);
  if (!$("list").children.length) $("list").append(note("Nothing matches."));
  update();
}

function toggleFiles(show) {
  document.body.classList.toggle("show-files", show);
}

// Go to the search box, or from there back to the code.
function toggleSearch() {
  const leave = document.activeElement === $("search");
  toggleFiles(!leave);
  if (leave) return editor.focus();
  $("search").focus({ preventScroll: true });
  $("search").select();
}

$("search").oninput = list;
$("open-files").onclick = () => toggleFiles(true);
$("close-files").onclick = $("scrim").onclick = () => toggleFiles(false);
$("new").onclick = $("new-small").onclick = newFile;
$("save").onclick = saveCurrent;
$("rename").onclick = () => rename(current, title);

// ---- Copying and sharing ---------------------------------------------------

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

async function copyCode() {
  try {
    await navigator.clipboard.writeText(editor.code);
  } catch {
    toast("Your browser did not allow copying.");
    return;
  }
  toast("Code copied");
  $("copy").replaceChildren(icon("done"));
  setTimeout(() => $("copy").replaceChildren(icon("copy")), 1500);
}
$("copy").onclick = copyCode;

$("share").onclick = async () => {
  const link =
    location.origin +
    (current.url && !edited() ? current.url : "/#code=" + encode(editor.code));
  try {
    await navigator.clipboard.writeText(link);
    toast("Link copied");
  } catch {
    prompt("Copy this link:", link);
  }
};

$("reset").onclick = () => {
  const doc = current;
  const code = editor.code;
  putDraft(doc.id, null);
  editor.code = doc.code;
  update();
  toast("Your changes were undone", () => {
    putDraft(doc.id, code);
    open(doc);
  });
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

function symbolButton({ symbol, name, meaning }) {
  const button = document.createElement("button");
  button.type = "button";
  // A power on its own is hard to read.
  button.textContent = (/^[\p{Lm}\p{No}⁻]/u.test(symbol) ? "x" : "") + symbol;
  button.title = `${meaning} (or type \\${name})`;
  button.setAttribute("aria-label", "Insert " + meaning);
  button.onclick = () => {
    toggleGreek(false);
    editor.insert(symbol);
  };
  return button;
}

function toggleGreek(show) {
  $("greek").hidden = !show;
  $("greek-toggle").setAttribute("aria-expanded", show);
}

$("superscript").onclick = () => {
  toggleGreek(false);
  editor.toggleSuperscript();
};

// The list comes from Physika itself: see samples/symbols.py.
async function loadSymbols() {
  const response = await fetch("/symbols");
  if (!response.ok) return;
  const { buttons, greek, other, superscripts, words } = await response.json();
  setSuperscripts(superscripts);
  editor.setWords(words);
  setSymbols([...buttons, ...greek.small, ...greek.capital, ...other]);
  $("symbols").prepend(...buttons.map(symbolButton));
  for (const letters of [greek.small, greek.capital]) {
    const row = document.createElement("div");
    row.append(...letters.map(symbolButton));
    $("greek").append(row);
  }
  document.querySelector(".symbol-bar").hidden = false;
}
loadSymbols().catch(() => {}); // the bar stays hidden

$("greek-toggle").onclick = () => toggleGreek($("greek").hidden);
$("all-symbols").onclick = () => {
  toggleGreek(false);
  editor.suggestSymbols();
};
// Keep the cursor where it is in the editor.
for (const area of ["symbols", "greek"])
  $(area).onmousedown = (e) => e.preventDefault();
addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".symbol-bar")) toggleGreek(false);
});

// ---- Running ---------------------------------------------------------------

let running = false;
async function run() {
  if (running) return;
  if (!editor.code.trim()) {
    toast("Write some code first, or open an example.");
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

function fromLink() {
  const text = /^#code=([\w-]+)$/.exec(location.hash)?.[1];
  if (!text) return null;
  try {
    return {
      // Its own id for every link, so that drafts do not mix.
      id: "link-" + text.length + text.slice(0, 24) + text.slice(-24),
      title: "Shared code",
      code: decode(text),
      url: location.hash,
    };
  } catch {
    return null; // a damaged link
  }
}
addEventListener("hashchange", () => {
  const doc = fromLink();
  if (doc) open(doc);
});

async function start() {
  try {
    const response = await fetch("/samples");
    if (response.ok) samples = await response.json();
  } catch {
    // The sidebar explains.
  }
  for (const sample of examples()) sample.url = "/?example=" + sample.id;
  const find = (id) => [...files, ...examples()].find((doc) => doc.id === id);
  const params = new URLSearchParams(location.search);
  const doc = fromLink() ?? find(params.get("example")) ?? find(getOpen());
  // A first visit to / stays there: it is not a copy of the example's page.
  const atRoot = !doc && !params.has("example") && !location.hash;
  open(doc ?? examples()[0] ?? WELCOME, atRoot);
  list();
}
start();
