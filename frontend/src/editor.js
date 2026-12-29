import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  startCompletion,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentService,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { EditorState, Prec } from "@codemirror/state";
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

const words = (s) => new Set(s.split(" "));
// From editors/nvim/syntax/physika.vim in the Physika repository.
const keywords = words("def class return if else for from import");
const types = words("R Z N C Symbol Function Equation string list");
const builtins = words(
  "exp log sin cos sqrt abs sum mean real floor erfc roll zeros gelu gt le arange mod mask_select masked_scatter concat reshape eigvalsh eigvecsh diag_embed fft ifft fft2 ifft2 fftn ifftn rfft irfft grad diff subs lambdify symbolic_solve print simulate animate",
);

const physika = StreamLanguage.define({
  startState: () => ({ defining: false }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*/)) return "comment";
    if (stream.match(/^("[^"]*"?|'[^']*'?)/)) return "string";
    if (stream.match(/^\d+(\.\d+)?([eE][+-]?\d+)?j?/)) return "number";
    if (stream.match(/^[ℝℤℕℂ]/)) return "typeName";
    if (stream.match(/^[∇∑𝒩𝒰ℬ]/u)) return "builtin";
    const word = stream.match(/^[\p{L}_][\p{L}\p{N}\p{M}_]*/u)?.[0];
    if (word) {
      const defining = state.defining;
      state.defining = word === "def" || word === "class";
      if (keywords.has(word)) return "keyword";
      if (defining) return "definition";
      if (word === "this") return "keyword";
      if (types.has(word)) return "typeName";
      if (builtins.has(word)) return "builtin";
      return "variableName";
    }
    stream.next();
    return "operator";
  },
  tokenTable: {
    builtin: t.standard(t.function(t.variableName)),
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

export function createEditor(parent, { onChange, onRun }) {
  const createState = (doc) =>
    EditorState.create({
      doc,
      extensions: [
        placeholder("Write your Physika program here. Type \\ for symbols."),
        Prec.highest(
          keymap.of([
            { key: "Mod-Enter", run: () => (onRun(), true) },
            { key: "Ctrl-Enter", run: () => (onRun(), true) },
          ]),
        ),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentUnit.of("    "),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ override: [symbolCompletion], icons: false }),
        physika,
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
    insert(text) {
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    },
  };
}
