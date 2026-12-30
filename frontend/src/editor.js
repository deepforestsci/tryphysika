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
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { functionCard } from "./function-card.js";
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
const wrapping = new Compartment();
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
let letters = new Map(); // R for ℝ, offered without the backslash
let arrows = new Map();
export function setSymbols(symbols) {
  suggestions = symbols.map(({ symbol, name, meaning }) => ({
    label: "\\" + name,
    // An accent needs a letter to sit on.
    displayLabel: `${/\p{M}/u.test(symbol) ? "x" : ""}${symbol}  \\${name}`,
    detail: meaning === name ? undefined : meaning,
    apply: symbol,
    boost: name.startsWith("sup") ? -50 : 0, // many, and seldom wanted
  }));
  letters = new Map(
    suggestions
      .map((option) => [option.label.slice(1), option])
      .filter(([name]) => /^[A-Z]$/.test(name)),
  );
  arrows = new Map(
    Object.entries({ "->": "→", "<-": "←" }).map(([typed, arrow]) => [
      typed,
      suggestions.find((option) => option.apply === arrow),
    ]),
  );
}

// Typing \pi offers π, as in most maths editors.
const symbolCompletion = (context) => {
  const typed = context.matchBefore(/\\\w*/);
  if (!typed || !suggestions.length) return null;
  return { from: typed.from, options: suggestions, validFor: /^\\\w*$/ };
};

// Text, or a new name: nothing to suggest or explain there.
const isProse = (state, pos, side = -1) =>
  /comment|string|definition/i.test(
    syntaxTree(state).resolveInner(pos, side).name,
  );

// Whether the program has its own variable of this letter. After a colon or an
// arrow it is a type, as in x : R = 3.0.
const isVariable = (code, letter) => {
  const edge = "[\\p{L}\\p{N}\\p{M}_]";
  const name = `${letter}(?!${edge})`;
  return new RegExp(
    `(?<!${edge}|(?::|→|->)[ \\t]*)${name}[ \\t]*(?::|=(?!=))|` +
      `(?<!${edge})for[ \\t]+${name}`,
    "u",
  ).test(code.replace(/#.*/g, ""));
};

// Typing R offers ℝ, unless it is part of a word or a name of the visitor's.
const letterCompletion = (context) => {
  const typed = context.matchBefore(/[\\\p{L}\p{N}\p{M}_]+/u);
  const option = letters.get(typed?.text);
  const { state, pos } = context;
  if (!option || isProse(state, pos)) return null;
  if (/^[\p{L}\p{N}\p{M}_]/u.test(state.sliceDoc(pos, pos + 2))) return null;
  // All of the program but the letter being typed.
  const rest = state.sliceDoc(0, typed.from) + " ? " + state.sliceDoc(pos);
  if (isVariable(rest, typed.text)) return null;
  // Without validFor, so that the next letter asks again.
  return { from: typed.from, options: [option], filter: false };
};

// Typing -> offers → and <- offers ←. Never replaced unasked: Physika reads
// a <-1 as "a is less than -1".
const arrowCompletion = (context) => {
  const typed = context.matchBefore(/[<>=-]+/);
  const option = arrows.get(typed?.text);
  if (!option || isProse(context.state, context.pos)) return null;
  return { from: typed.from, options: [option], filter: false };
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
  if (isProse(state, context.pos)) return null;
  // The visitor's own name, used elsewhere too.
  const names =
    state.doc.toString().match(/[\p{L}_][\p{L}\p{N}\p{M}_]*/gu) ?? [];
  if (!explicit && names.filter((name) => name === typed.text).length > 1)
    return null;
  const start = typed.text.toLowerCase();
  const options = [...functions]
    .filter(([name]) => name.toLowerCase().startsWith(start))
    .map(([label, info]) => ({
      label,
      detail: info.path,
      info: () => functionCard(info),
      apply: insertCall,
    }));
  return options.length ? { from: typed.from, options, filter: false } : null;
};

// Beside the suggestions, or below or above them on a narrow screen.
const placeCard = (view, list, option, card, space) => {
  const gap = 6;
  const width = card.right - card.left;
  const height = card.bottom - card.top;
  const top =
    Math.max(space.top, Math.min(option.top, space.bottom - height)) - list.top;
  if (list.right + gap + width <= space.right)
    return { style: `top: ${top}px; left: calc(100% + ${gap}px)` };
  if (list.left - gap - width >= space.left)
    return { style: `top: ${top}px; right: calc(100% + ${gap}px)` };
  const left =
    Math.max(space.left, Math.min(list.left, space.right - width - gap)) -
    list.left;
  const above = list.top - space.top > space.bottom - list.bottom;
  const side = above ? "bottom" : "top";
  return { style: `${side}: calc(100% + ${gap}px); left: ${left}px` };
};

const functionHover = hoverTooltip(({ state }, pos, side) => {
  const line = state.doc.lineAt(pos);
  for (const match of line.text.matchAll(/[\p{L}_][\p{L}\p{N}\p{M}_]*/gu)) {
    const from = line.from + match.index;
    const end = from + match[0].length;
    if (pos < from || pos > end) continue;
    if ((pos === from && side < 0) || (pos === end && side > 0)) continue;
    const info = functions.get(match[0]);
    // Not in text, nor for a function of the same name in this program.
    if (!info || isProse(state, from, 1)) return null;
    if (new RegExp(`^\\s*def ${match[0]}\\b`, "m").test(state.doc.toString()))
      return null;
    return { pos: from, end, create: () => ({ dom: functionCard(info) }) };
  }
  return null;
});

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
  let wrap = true;
  const wrapLines = () => (wrap ? EditorView.lineWrapping : []);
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
          // In this order, so that Ctrl+Space lists a symbol first.
          override: [
            symbolCompletion,
            letterCompletion,
            arrowCompletion,
            functionCompletion,
          ],
          icons: false,
          positionInfo: placeCard,
        }),
        functionHover,
        language.of(physika()),
        syntaxHighlighting(colors),
        wrapping.of(wrapLines()),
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
    // The font size or word wrap may have changed.
    applySettings(settings) {
      wrap = settings.wrap;
      view.dispatch({ effects: wrapping.reconfigure(wrapLines()) });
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
      functions = new Map(words.functions.map((f) => [f.name, f]));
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
