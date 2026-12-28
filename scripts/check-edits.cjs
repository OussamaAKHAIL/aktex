// Checks that the pencil gives a list and the size of a picture back as they were, and changes only what the user changes.
const load = require('./load-ts.cjs');
const { findList, writeList } = load('src/renderer/editor/list-edit.ts');
const { makeList } = load('src/renderer/editor/lists.ts');
const { readSize, withPercent } = load('src/renderer/editor/picture-size.ts');

const fail = (...what) => {
  console.error('[EDITS]', ...what);
  process.exit(1);
};
const same = (what, got, wanted) => { if (JSON.stringify(got) !== JSON.stringify(wanted)) fail(what, 'is', JSON.stringify(got), 'instead of', JSON.stringify(wanted)); };
const bare = (text) => text.replace(/\s+/g, '');

// Every kind, changed to every other one, is what the List button writes for that kind.
const KINDS = ['bullets', 'dashes', 'tasks', 'numbers', 'letters', 'capitals', 'romans'];
const lines = 'One\nTwo $x_1$\n[three] and more';
for (const isBeamer of [false, true]) {
  for (const before of ['', '\\begin{enumerate}\n  \\item Outer\n']) {
    const source = `${before}  ${lines.split('\n').join('\n  ')}\n`;
    const make = (kind) => { const made = makeList(source, before.length, source.length - 1, kind, isBeamer); return source.slice(0, made.from) + made.text + source.slice(made.to); };
    for (const kind of KINDS) {
      const text = make(kind);
      const list = findList(text, text.indexOf('Two'));
      if (!list) fail('The list is not read:', text);
      same('The kind', list.kind, kind);
      same('The items', list.items.map((item) => item.text), lines.split('\n'));
      for (const other of KINDS) {
        const { latex } = writeList(list, other, list.items, isBeamer);
        same(`${kind} as ${other}`, text.slice(0, list.from) + latex + text.slice(list.to), make(other));
      }
    }
  }
}
const terms = '\\begin{description}\n  \\item[{a]b}] First\n  \\item Without\n\\end{description}';
same('Words', [findList(terms, 30).kind, writeList(findList(terms, 30), 'terms', findList(terms, 30).items, false).latex], ['terms', terms]);

// Boxes: ticked, not ticked, and ticks that people write by hand.
const TICK = '$\\rlap{\\checkmark}\\square$';
const boxes = `\\begin{itemize}\n  \\item[$\\square$] a\n  \\item[${TICK}] b\n  \\item[$\\boxtimes$] c\n\\end{itemize}`;
const tasks = findList(boxes, 30);
same('Boxes', [tasks.kind, writeList(tasks, 'tasks', tasks.items, false).latex], ['tasks', boxes]);
same('A box that is ticked', writeList(tasks, 'tasks', [{ ...tasks.items[0], mark: TICK }, { ...tasks.items[1], mark: null }], false).latex, `\\begin{itemize}\n  \\item[${TICK}] a\n  \\item[$\\square$] b\n\\end{itemize}`);
same('Boxes as bullets', writeList(tasks, 'bullets', tasks.items, false).latex, '\\begin{itemize}\n  \\item a\n  \\item b\n  \\item c\n\\end{itemize}');
same('Only marks by hand', findList('\\begin{itemize}\\item[$\\blacksquare$] a\\end{itemize}', 0).kind, null);

// Written by hand: opened when it can be given back, and all in it stays.
const HAND = [
  '\\begin{itemize}\\item a\\item b\\end{itemize}', '\\begin{enumerate}[label=\\alph*), ref={[\\arabic*]}]\n\\item x\n\n\\item y\n\\end{enumerate}',
  '\\begin{itemize}\n  \\setlength{\\itemsep}{0pt} % close\n  \\item<1-> one % \\item no\n  \\item<2->[*] two\n\\end{itemize}',
  '\\begin{itemize}\n  \\item code \\verb|\\item|\n  \\begin{verbatim}\n\\item \\end{itemize}\n  \\end{verbatim}\n  \\item [x] last\n\\end{itemize}',
  '\\begin{enumerate}\n  \\item a\n  \\begin{enumerate}\n    \\renewcommand{\\theenumii}{\\alph{enumii}}\n    \\item inner\n  \\end{enumerate}\n\n  second paragraph\n  \\item b\n\\end{enumerate}',
];
for (const text of HAND) {
  const list = findList(text, 0);
  if (!list) fail('A list by hand is not read:', text);
  same('A list by hand', bare(writeList(list, list.kind, list.items, false).latex), bare(text));
}
same('The kinds by hand', HAND.map((text) => findList(text, 0).kind), ['bullets', null, null, null, 'numbers']);
// In the inner list, that one. In the outer one, the letters inside follow the level.
const nested = HAND[4];
same('The inner list', findList(nested, nested.indexOf('inner')).items.map((item) => item.text), ['inner']);
const outer = findList(nested, nested.indexOf('second'));
if (!writeList(outer, 'bullets', outer.items, false).latex.includes('\\renewcommand{\\theenumi}{\\alph{enumi}}')) fail('The letters inside do not follow the level.');
for (const text of ['no list', '% \\begin{itemize} \\item a \\end{itemize}', '\\begin{itemize} \\item open', '\\begin{itemize}\\end{itemize}']) same('No list', findList(text, 5), null);
same('After a list', [findList(`${HAND[0]}\n\nText`, HAND[0].length)?.name, findList(`${HAND[0]}\n\nText`, HAND[0].length + 3)], ['itemize', null]);

// Sizes of pictures.
for (const [options, percent] of [['width=0.8\\textwidth', 80], ['width=\\linewidth', 100], ['angle=90, width=.333\\columnwidth', 33.3], ['width=5cm', null], ['scale=0.5', null], ['', null], ['width=0.5\\textwidth,height=3cm', null], ['width=1.2\\textwidth', 120]]) same(`The size of ${options}`, readSize(options).percent, percent);
for (const [options, percent, wanted] of [['', 80, 'width=0.8\\textwidth'], ['width=0.8\\textwidth', 100, 'width=\\textwidth'], ['width=5cm,angle=90', 33, 'width=0.33\\textwidth,angle=90'], ['trim={0 1cm 0 0},clip,scale=2', 45.5, 'width=0.455\\textwidth,trim={0 1cm 0 0},clip'], ['width=0.5\\linewidth', 60, 'width=0.6\\linewidth']]) {
  same(`${options} at ${percent}%`, withPercent(options, percent), wanted);
  same(`and back`, readSize(withPercent(options, percent)).percent, percent);
}
console.log('[EDITS] Lists and sizes of pictures come back as they were, and change only where asked.');
