const box = document.getElementById("output");
const zoom = document.getElementById("zoom");
zoom.onclick = () => zoom.close();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function showIdle({ title, description }) {
  const hint = element("div", "hint");
  hint.append(
    element("b", "", description ? title : "Ready to run"),
    element(
      "p",
      "",
      description
        ? `${description}. Press Run to see it, then change the code and run it again.`
        : "Press Run to see the result here.",
    ),
  );
  box.replaceChildren(hint);
}

export function showRunning() {
  const hint = element("div", "hint");
  hint.append(
    element("span", "spinner"),
    element("p", "", "Starting PyTorch usually takes a few seconds."),
  );
  box.replaceChildren(hint);
}

// "[1.0, 2.0] ∈ ℝ[2]": set the type apart from the value.
function line(text) {
  if (/^✓/.test(text)) return element("div", "good", text);
  if (/✗|^Type errors found|type error\(s\) found/.test(text))
    return element("div", "bad", text);
  const node = element("div", "");
  const at = text.lastIndexOf(" ∈ ");
  if (at < 0) node.textContent = text || "\u200b";
  else node.append(text.slice(0, at), element("span", "type", text.slice(at)));
  return node;
}

// "(CIC: 6 construct(s) not fully verified yet; ...)" and its list say which
// checker was used. They are not errors, so keep them out of the results.
function splitNotes(stdout) {
  const notes = [];
  const lines = stdout.split("\n");
  const start = lines.findIndex((l) => l.startsWith("(CIC: "));
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && /^\s+/.test(lines[end])) end++;
    notes.push(...lines.splice(start, end - start));
  }
  return { text: lines.join("\n"), notes: notes.join("\n") };
}

function problem(stderr, refused) {
  const text = stderr.trim();
  const traceback = text.lastIndexOf("Traceback (most recent call last)");
  if (refused || (traceback < 0 && !/warn/i.test(text)))
    return element("div", "error", text);

  const lines = text.split("\n");
  const details = element("details", traceback < 0 ? "notes" : "error");
  // Python's own message is the last line; the rest is only for the curious.
  const summary = traceback < 0 ? "Warnings from PyTorch" : lines.at(-1);
  details.append(element("summary", "", summary), element("pre", "", text));
  return details;
}

export function showResult({ stdout, stderr, plots = [], refused }) {
  const parts = [];
  if (stderr?.trim() && !/^(?!.*Traceback).*warn/is.test(stderr))
    parts.push(problem(stderr, refused));
  for (const [i, source] of plots.entries()) {
    const image = element("img");
    image.src = source;
    image.alt = `Plot ${i + 1} drawn by the program`;
    const button = element("button", "plot");
    button.type = "button";
    button.title = "Enlarge";
    button.append(image);
    button.onclick = () => {
      zoom.replaceChildren(image.cloneNode());
      zoom.showModal();
    };
    parts.push(button);
  }
  const { text, notes } = splitNotes(stdout.replace(/\n+$/, ""));
  if (text) {
    const lines = element("div", "lines");
    lines.append(...text.split("\n").map(line));
    parts.push(lines);
  }
  if (stderr?.trim() && !parts.some((p) => p.classList.contains("error")))
    parts.push(problem(stderr, refused));
  if (notes) {
    const details = element("details", "notes");
    details.append(
      element("summary", "", "Compiler notes"),
      element("pre", "", notes),
    );
    parts.push(details);
  }
  if (!parts.length) {
    const hint = element("div", "hint");
    hint.append(
      element("b", "", "The program printed nothing"),
      element("p", "", "To print a value, write its name on a line by itself."),
    );
    parts.push(hint);
  }
  box.replaceChildren(...parts);
  box.scrollTop = 0;
}
