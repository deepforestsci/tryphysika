import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  completionStatus,
  insertBracket,
  insertCompletionText,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  insertNewlineAndIndent,
} from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentService,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import {
  inSuperscript,
  superscripts,
  toggleSuperscript,
} from "./superscript.js";

// Physika's own words: see samples/symbols.py.
let keywords = new Set(["this"]);
let types = new Set();
let functions = new Map();

// Made again when the words arrive, so that the code is coloured again.
const language = new Compartment();
const physika = () =>
  StreamLanguage.define({
    startState: () => ({ defining: false }),
    token(stream, state) {
      if (stream.eatSpace()) return null;
      if (stream.match(/^#.*/)) return "comment";
      if (stream.match(/^("[^"]*"?|'[^']*'?)/)) return "string";
      if (stream.match(/^\d+(\.\d+)?([eE][+-]?\d+)?j?/)) return "number";
      if (stream.match(/^[ℝℤℕℂ]/)) return "typeName";
      if (stream.match(/^[∇∑𝒩𝒰ℬ]/u)) return "function";
      const word = stream.match(/^[\p{L}_][\p{L}\p{N}\p{M}_]*/u)?.[0];
      if (word) {
        const defining = state.defining;
        state.defining = word === "def" || word === "class";
        if (keywords.has(word))
          return /^\p{Lu}/u.test(word) ? "typeName" : "keyword";
        if (defining) return "definition";
        if (types.has(word)) return "typeName";
        if (functions.has(word)) return "function";
        return "variableName";
      }
      stream.next();
      return "operator";
    },
    tokenTable: {
      // Not "builtin", which CodeMirror already uses for something else.
      function: t.standard(t.function(t.variableName)),
      definition: t.definition(t.function(t.variableName)),
    },
    languageData: {
      commentTokens: { line: "#" },
      closeBrackets: { brackets: ["(", "[", '"', "'"] },
    },
  });

const colors = HighlightStyle.define([
  { tag: t.comment, color: "var(--code-comment)", fontStyle: "italic" },
  { tag: t.string, color: "var(--code-string)" },
  { tag: t.number, color: "var(--green)" },
  { tag: t.keyword, color: "var(--code-keyword)" },
  { tag: t.typeName, color: "var(--blue-text)", fontWeight: "700" },
  { tag: t.standard(t.function(t.variableName)), color: "var(--code-builtin)" },
  {
    tag: t.definition(t.function(t.variableName)),
    color: "var(--ink)",
    fontWeight: "750",
  },
  { tag: t.operator, color: "var(--text)" },
]);

let suggestions = [];
export function setSymbols(symbols) {
  suggestions = symbols.map(({ symbol, name, meaning }) => ({
    label: "\\" + name,
    // An accent needs a letter to sit on.
    displayLabel: `${/\p{M}/u.test(symbol) ? "x" : ""}${symbol}  \\${name}`,
    detail: meaning === name ? undefined : meaning,
    apply: symbol,
    boost: name.startsWith("sup") ? -50 : 0, // many, and seldom wanted
  }));
}

// Typing \pi offers π, as in most maths editors.
const symbolCompletion = (context) => {
  const typed = context.matchBefore(/\\\w*/);
  if (!typed || !suggestions.length) return null;
  return { from: typed.from, options: suggestions, validFor: /^\\\w*$/ };
};

const insertCall = (view, { label }, from, to) => {
  view.dispatch(insertCompletionText(view.state, label, from, to));
  if (view.state.sliceDoc(from + label.length).startsWith("(")) return;
  const brackets = insertBracket(view.state, "(");
  if (brackets) view.dispatch(brackets);
};

// After two letters, or at any point with Ctrl+Space.
const functionCompletion = (context) => {
  const typed = context.matchBefore(/[\p{L}_][\p{L}\p{N}\p{M}_]*/u) ?? {
    from: context.pos,
    text: "",
  };
  const { state, explicit } = context;
  if (typed.text.length < 2 && !explicit) return null;
  if (state.sliceDoc(Math.max(0, typed.from - 1), typed.from) === "\\")
    return null; // \sum
  const place = syntaxTree(state).resolveInner(context.pos, -1).name;
  if (/comment|string|definition/i.test(place)) return null;
  // The visitor's own name, used elsewhere too.
  const names =
    state.doc.toString().match(/[\p{L}_][\p{L}\p{N}\p{M}_]*/gu) ?? [];
  if (!explicit && names.filter((name) => name === typed.text).length > 1)
    return null;
  const start = typed.text.toLowerCase();
  const options = [...functions]
    .filter(([name]) => name.toLowerCase().startsWith(start))
    .map(([label, detail]) => ({ label, detail, apply: insertCall }));
  return options.length ? { from: typed.from, options, filter: false } : null;
};

const indentAfterColon = (context, pos) => {
  const line = context.lineAt(pos, -1);
  const previous = line.text.trim()
    ? line
    : line.from > 0
      ? context.lineAt(line.from - 1, -1)
      : null;
  if (!previous) return 0;
  const indent = /^\s*/.exec(previous.text)[0].length;
  return indent + (/:\s*(#.*)?$/.test(previous.text) ? 4 : 0);
};

export function createEditor(
  parent,
  { onChange, onRun, onSuperscript, onMissing },
) {
  const createState = (doc) =>
    EditorState.create({
      doc,
      extensions: [
        placeholder(
          "Write your Physika program here. Type \\ for symbols, or press Ctrl+Space for functions.",
        ),
        Prec.highest(
          keymap.of([
            { key: "Mod-Enter", run: () => (onRun(), true) },
            { key: "Ctrl-Enter", run: () => (onRun(), true) },
            // After a whole name, Enter is a new line, not a longer name.
            {
              key: "Enter",
              run: (view) => {
                const { head } = view.state.selection.main;
                const line = view.state.doc.lineAt(head);
                const name = /[\p{L}_][\p{L}\p{N}\p{M}_]*$/u.exec(
                  line.text.slice(0, head - line.from),
                )?.[0];
                return (
                  completionStatus(view.state) === "active" &&
                  functions.has(name) &&
                  insertNewlineAndIndent(view)
                );
              },
            },
          ]),
        ),
        superscripts({ onSuperscript, onMissing }),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentUnit.of("    "),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({
          override: [symbolCompletion, functionCompletion],
          icons: false,
        }),
        language.of(physika()),
        syntaxHighlighting(colors),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": "Physika code",
          spellcheck: "false",
          autocapitalize: "off",
        }),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          { key: "Tab", run: acceptCompletion }, // or else it indents
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((u) => u.docChanged && onChange()),
        indentService.of(indentAfterColon),
      ],
    });
  const view = new EditorView({ parent, state: createState("") });
  return {
    get code() {
      return view.state.doc.toString();
    },
    set code(text) {
      // A new state, so that undo cannot bring back another program's text.
      view.setState(createState(text));
      view.scrollDOM.scrollTop = 0;
      onSuperscript(inSuperscript(view.state));
    },
    // The font size changed.
    measure() {
      view.requestMeasure();
    },
    focus() {
      view.focus();
    },
    // As if the visitor had typed the backslash.
    suggestSymbols() {
      view.dispatch(view.state.replaceSelection("\\"));
      view.focus();
      startCompletion(view);
    },
    setWords(words) {
      keywords = new Set(["this", ...words.keywords]);
      types = new Set(words.types);
      functions = new Map(words.functions.map((f) => [f.name, f.meaning]));
      view.dispatch({ effects: language.reconfigure(physika()) });
    },
    toggleSuperscript() {
      toggleSuperscript(view, onMissing);
      view.focus();
    },
    insert(text) {
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    },
  };
}
