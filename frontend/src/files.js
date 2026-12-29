// The visitor's files, and their unsaved edits. Everything stays in this
// browser. Each item has its own key, so that two open tabs do not overwrite
// each other's files.
const FILE = "physika.file.";
const DRAFT = "physika.draft.";
const OPEN = "physika.open";
export const EXTENSION = ".phyk";
export const MAX_SIZE = 64 * 1024; // server.py refuses longer programs

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage is turned off
  }
};
const write = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false; // full, or turned off
  }
};

export function listFiles() {
  const files = [];
  let keys = [];
  try {
    keys = Object.keys(localStorage);
  } catch {
    // Storage is turned off.
  }
  for (const key of keys) {
    if (!key.startsWith(FILE)) continue;
    try {
      const { name, code } = JSON.parse(read(key));
      files.push({ id: key.slice(FILE.length), name, code, file: true });
    } catch {
      // Not something we wrote.
    }
  }
  return files;
}

// Both return false if the browser could not store the file.
export const putFile = ({ id, name, code }) =>
  write(FILE + id, JSON.stringify({ name, code }));
export const removeFile = (id) => write(FILE + id, null);

export const getDraft = (id) => read(DRAFT + id);
export const putDraft = (id, code) => write(DRAFT + id, code);

// The last open file: this tab's own, or else the last one in any tab.
export function getOpen() {
  try {
    return sessionStorage.getItem(OPEN) ?? read(OPEN);
  } catch {
    return null;
  }
}
export function putOpen(id) {
  write(OPEN, id);
  try {
    sessionStorage.setItem(OPEN, id);
  } catch {
    // Then the other copy has to do.
  }
}

export const newId = () =>
  "file-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const baseName = (name) => name.replace(/\.phyk$/i, "");

// Turn what someone typed into a free name ending in .phyk, or "" if nothing
// usable is left.
export function fileName(typed, taken) {
  const base = baseName(typed.trim())
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 60);
  if (!base) return "";
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let name = base + EXTENSION;
  for (let n = 2; used.has(name.toLowerCase()); n++)
    name = `${base}-${n}${EXTENSION}`;
  return name;
}

export const slug = (title) =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
