import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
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
    if (stream.match(/^∇/)) return "builtin";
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
  { tag: t.comment, color: "#6b7b90", fontStyle: "italic" },
  { tag: t.string, color: "#a34a00" },
  { tag: t.number, color: "#087a58" },
  { tag: t.keyword, color: "#8b2fc9" },
  { tag: t.typeName, color: "#1463df", fontWeight: "700" },
  { tag: t.standard(t.function(t.variableName)), color: "#0b6f8f" },
  {
    tag: t.definition(t.function(t.variableName)),
    color: "#17263e",
    fontWeight: "750",
  },
  { tag: t.operator, color: "#526176" },
]);

export const symbols = [
  ["ℝ", "R", "real number"],
  ["ℤ", "Z", "integer"],
  ["ℕ", "N", "natural number, used for ranges"],
  ["ℂ", "C", "complex number"],
  ["→", "to", "arrow, used in for-expressions"],
  ["←", "leftarrow", "left arrow, used to give units"],
  ["∇", "nabla", "gradient"],
  ["π", "pi", "pi"],
  ["θ", "theta", "theta"],
  ["α", "alpha", "alpha"],
  ["β", "beta", "beta"],
  ["γ", "gamma", "gamma"],
  ["λ", "lambda", "lambda"],
  ["μ", "mu", "mu"],
  ["σ", "sigma", "sigma"],
  ["ω", "omega", "omega"],
];

// Typing \pi offers π, as in most maths editors.
const symbolCompletion = (context) => {
  const typed = context.matchBefore(/\\\w*/);
  if (!typed) return null;
  return {
    from: typed.from,
    options: symbols.map(([symbol, name, detail]) => ({
      label: "\\" + name,
      displayLabel: `${symbol}  \\${name}`,
      detail,
      apply: symbol,
    })),
    validFor: /^\\\w*$/,
  };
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
        placeholder("Write your Physika program here"),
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
    focus() {
      view.focus();
    },
    insert(text) {
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    },
  };
}
