// Superscripts. Text typed right after a superscript is one too, until a
// space; the button and shortcut start or end one by hand.
import { Prec, StateEffect, StateField } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

// Which ones exist comes from Physika: { 2: "²", … }
let raised = {};
let plain = {};
export function setSuperscripts(found) {
  raised = found;
  plain = Object.fromEntries(Object.entries(found).map(([a, b]) => [b, a]));
}

// The superscripts just before a position.
function exponent(state, pos) {
  const line = state.doc.lineAt(pos);
  const before = [...line.text.slice(0, pos - line.from)];
  return before.slice(before.findLastIndex((c) => !plain[c]) + 1);
}

// true or false when chosen by hand, until something is typed or the cursor
// moves; null to follow the text.
const choose = StateEffect.define();
const chosen = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(choose)) return effect.value;
    return tr.docChanged || tr.selection ? null : value;
  },
});

export const inSuperscript = (state) =>
  state.field(chosen) ?? !!exponent(state, state.selection.main.from).length;

export function toggleSuperscript(view, onMissing) {
  const { from, to, empty } = view.state.selection.main;
  if (empty) {
    view.dispatch({ effects: choose.of(!inSuperscript(view.state)) });
    return true;
  }
  // Raises the selected text, or lowers it again.
  const text = [...view.state.sliceDoc(from, to)];
  const lower = text.every((c) => plain[c]);
  const missing = text.find((c) => !plain[c] && !raised[c]);
  if (missing) {
    onMissing(missing);
    return true;
  }
  const insert = text
    .map((c) => (lower ? plain[c] : (raised[c] ?? c)))
    .join("");
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from, head: from + insert.length },
    userEvent: "input",
  });
  return true;
}

export function superscripts({ onSuperscript, onMissing }) {
  const type = (view, from, to, text) => {
    if (!inSuperscript(view.state)) return false;
    const before = exponent(view.state, from);
    const count = (c) => before.filter((b) => plain[b] === c).length;
    // A bracket opened in normal text is closed in normal text.
    if (text === ")" && count("(") <= count(")")) return false;
    const characters = [...text];
    if (!characters.every((c) => raised[c])) {
      if (view.state.field(chosen) && /^[\p{L}\p{N}]$/u.test(text))
        onMissing(text);
      return false;
    }
    const insert = characters.map((c) => raised[c]).join("");
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      scrollIntoView: true,
      userEvent: "input.type",
    });
    return true;
  };
  return [
    chosen,
    Prec.highest(EditorView.inputHandler.of(type)),
    Prec.highest(
      keymap.of([
        {
          key: "Mod-.",
          preventDefault: true,
          run: (view) => toggleSuperscript(view, onMissing),
        },
      ]),
    ),
    EditorView.updateListener.of((u) => onSuperscript(inSuperscript(u.state))),
  ];
}
