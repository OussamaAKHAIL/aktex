# AKTeX — Project Handoff

> **Current version:** v0.2.1 (2026-12-27); its code is commit `8b89b8e`
> **Previous version:** v0.2.0 (2026-12-25), commit `220c7ef`
> **Status:** working Electron desktop app + Windows NSIS installer, verified
> locally. Work happens on the branch `test`.
> **Platform:** Windows 10/11 x64 · **License:** MIT
> **Local-only agent guides:** `AGENTS.md` / `CLAUDE.md` (ignored by Git)

This document is the complete narrative of what was built, what broke, how it
was fixed, how the app is organized, and how to verify/release the next version.

---

## 1. What AKTeX is

AKTeX is an offline LaTeX editor for Windows built with Electron 30 +
TypeScript (strict). It:

- Detects a local LaTeX compiler (TeX Live or MiKTeX) asynchronously.
- Compiles with SyncTeX and streams compiler output to a log panel.
- Provides a resizable split UI:
  - left: project file tree + include-aware outline,
  - middle: CodeMirror 6 editor with multi-file tabs and a LaTeX tool strip,
  - right: pdf.js viewer (continuous scroll, crisp rendering, zoom, text layer),
  - bottom: collapsible Output/Problems terminal.
- Starts with a homepage that lists the projects.
- Has offline KaTeX formula editor/viewer/hover; table, plot and code box generators;
  a symbol picker; titles, fonts and colors; an image inserter. Missing LaTeX packages are
  added automatically.
- Has Settings with the compiler choice, the style and an About section.
- Packages as a per-machine NSIS installer and is built by GitHub Actions.

The first style, AKTeX, is a dark palette lifted from the logo (`#141414` base, `#1c1c1c`
panels, cream text, orange accent). Midnight is near-black and blue, Daylight is light.

---

## 2. Repository map

```
aktex/
├── src/
│   ├── main/
│   │   ├── index.ts            # Electron window, IPC, project/file/zip/image, smoke test
│   │   ├── compiler.ts         # pdflatex / biber / bibtex detection + spawn
│   │   └── synctex.ts          # view/edit queries + range boxes
│   ├── preload/preload.ts      # contextBridge typed API
│   └── renderer/
│       ├── index.html          # shell, CSS theme, splash, toolbar, dialogs
│       ├── index.ts            # orchestration (tabs, outline, compile, sync, tools)
│       ├── editor/
│       │   ├── editor.ts       # CodeMirror 6, wrapping, selection/insert helpers
│       │   ├── latex-lang.ts   # LaTeX language support + autocomplete
│       │   ├── math.ts         # find formulas in source, prepare them for KaTeX
│       │   ├── documents.ts    # which document a file or folder belongs to
│       │   ├── insertions.ts   # LaTeX of the insert tools: from typed text, and back
│       │   └── packages.ts     # which packages inserted LaTeX needs, where to load them
│       ├── pdf/viewer.ts       # pdf.js viewer (lazy, DPR, zoom, highlights)
│       ├── pdf/pdf-tab.ts      # a PDF of the project in a tab, separate from the preview
│       ├── pdf/text-selection.ts # drag-to-select in the PDF text layer
│       └── ui/
│           ├── icons.ts        # inline SVG sprite (supplied icon set + extras)
│           ├── layout.ts       # splitters + localStorage sizes/collapse state
│           ├── logpanel.ts     # collapsible Output/Problems terminal
│           ├── outline.ts      # section parser + include-aware project outline
│           ├── home.ts         # project list on the homepage
│           ├── settings.ts     # settings dialog (LaTeX compiler, style)
│           ├── about.ts        # About AKTeX, at the bottom of Settings
│           ├── filetree.ts     # project tree: open/closed folders, target folder
│           ├── build-files.ts  # list of the files made by LaTeX
│           ├── image-preview.ts # pictures in a tab
│           ├── name-prompt.ts  # small “type a name” dialog
│           ├── formula.ts      # formula editor/viewer/hover (KaTeX)
│           ├── image-insert.ts # image picker + figure builder
│           ├── table-insert.ts # table generator
│           ├── symbols.ts      # symbol picker (lists come from formula.ts)
│           ├── plot-insert.ts  # plot generator (pgfplots)
│           ├── text-style.ts   # bold, fonts, sizes and colors for the selection
│           ├── titles.ts       # list of titles (section, subsection …)
│           ├── lists.ts        # list of list types
│           ├── link-insert.ts  # link window
│           ├── tree-colors.ts  # colors of files and folders in the tree
│           ├── code-insert.ts  # code boxes (listings)
│           ├── insert-dialog.ts # frame shared by the table, plot and code dialogs
│           ├── panel.ts        # frame shared by the symbol and style panels
│           ├── splash.ts       # launch fade-in
│           ├── toast.ts        # transient notifications
│           └── theme.ts        # style: AKTeX, Midnight, Daylight
├── assets/
│   ├── icon.png                # original app icon
│   ├── icon-512.png            # square 512 app icon
│   ├── icon.ico                # Windows exe/installer icon
│   ├── installer.nsh           # NSIS hooks (force-close, read-only recovery)
│   ├── launching logo.png      # splash logo (transparent PNG)
│   ├── logo.png                # transparent wordmark used in titlebar
│   ├── interface icons/        # supplied SVG icon set
│   └── functionalities design/ # reference screenshots + instructions.txt
├── scripts/
│   ├── build-renderer.mjs      # copies assets + native esbuild bundle
│   ├── after-pack.cjs          # rcedit post-pack icon/version hook
│   ├── start-electron.cjs      # clears ELECTRON_RUN_AS_NODE; DSH-safe flags
│   └── smoke-test.cjs          # launches Electron --smoke-test
├── .github/workflows/build.yml # CI: build, package, upload, release on tags
├── handoff.md                  # this document
├── README.md, CHANGELOG.md, LICENSE
├── AGENTS.md, CLAUDE.md        # local-only agent instructions (ignored)
├── package.json, package-lock.json
├── tsconfig.json, tsconfig.node.json
└── electron-builder.yml
```

Generated/ignored: `dist/`, `release/`, `node_modules/`, `.npm-cache/`,
`.tmp-*`, `.aktex-dev-data/`, `AGENTS.md`, `CLAUDE.md`.

---

## 3. Version history / what was done

### Early project (initial commits → "zoom added")

- **Scaffold** (`Initial commit`): Electron main/preload/renderer skeleton,
  TypeScript strict config, dark theme, basic split-pane shell.
- **Compiler detection & compile flow** (`Update compiler.ts`): find TeX Live
  (newest year, windows/win64/win32) → PATH → MiKTeX paths; validate with
  `pdflatex --version`; async spawn; logs; biber/bibtex; success determined by
  PDF existence instead of exit code.
- **PDF viewer iterations** (`Update viewer.ts`, `scroll pdf`, `zoom added`):
  continuous-scroll canvases, text layer, page tracking, initial zoom.
- **Editor/language** (`colored code`): CodeMirror 6 setup, LaTeX syntax and
  autocomplete.
- **Project tooling**: file tree, file read/save/create/rename/delete, autosave,
  Overleaf-compatible ZIP import/export.
- **Docs/assets**: README rewrite with logo/badges, MIT license, contributor
  docs, `@types/archiver` CI install step.

### Version 0.1.0-era work ("after the harness"/UI batch, commit `c4474bd`)

- **PDF viewer rework** (`src/renderer/pdf/viewer.ts`):
  - placeholders for every page + lazy `IntersectionObserver` rendering,
  - canvases rendered at DPR (min 1.5, max 2.5) for crisp text,
  - zoom via buttons, `Ctrl`+wheel, pinch, `Ctrl` +/−/0, fit width/page,
  - anchored zoom, page counter, text layer, highlight overlays.
- **Two-click SyncTeX**:
  - removed automatic cursor→PDF sync,
  - code→PDF: select text then **To PDF**; PDF→code: click once then **To code**
    (or double-click); shortcuts `Ctrl+Alt+J` / `Ctrl+Alt+K`,
  - Windows SyncTeX paths normalised to forward slashes,
  - selection-range queries in `main/synctex.ts`; highlight boxes + text-layer
    precision; error channel `synctex:failed`.
- **Resizable workspace**: splitters for sidebar/editor/PDF/outline/log, persisted
  sizes; visual-only code wrapping (`EditorView.lineWrapping`).
- **Outline widget** below project tree; section parsing; click to navigate.
- **Code tool strip** above editor: undo/redo, formula editor, formula viewer,
  image inserter, To PDF. Tools not built yet are in `#unfinished-tools`, hidden.
- **Formula editor/viewer** with offline KaTeX:
  - category palettes + selection-aware snippet insertion,
  - live preview, block/inline, environment wrapper, saved formulas (`Mine`),
  - custom save-name modal (Electron has no `window.prompt`),
  - formula viewer popover for selected LaTeX / current line.
- **Image inserter**: pick image, blob preview, copy into project `figures/`,
  insert `\includegraphics` or full `figure` environment.
- **Log panel**: collapsible from title bar/header, closed at launch, opens when no PDF is made,
  Output/Problems tabs, persists height.
- **Icons & splash**: supplied icon set integrated as inline SVG sprite;
  launch fade-in using `assets/launching logo.png`; CSP updated for blob images
  and KaTeX fonts.
- **Build system**: `scripts/build-renderer.mjs` uses native esbuild CLI via
  Node + inherited stdio (fixes `spawn EPERM` in restricted environments);
  copies HTML, PDF worker, KaTeX CSS/fonts, logos; stale renderer output cleaned.
- **Smoke test** updated (`npm test`): real compile, SyncTeX both ways, ZIP
  import/export, renderer/IPC mount.

### Version 0.1.1 (commit `30b0ade`)

- **`npm run dev` fix**:
  - `scripts/start-electron.cjs` launches Electron after clearing
    `ELECTRON_RUN_AS_NODE`; in DeepSeek Harness (`DSH_SHELL`/`DSH_HOME`) adds
    `--no-sandbox --disable-gpu --user-data-dir=.aktex-dev-data`.
  - `npm run dev` uses `concurrently -k`, so watchers stop when the app exits.
  - Main window reveals itself via `did-finish-load` + 2.5 s fallback if
    `ready-to-show` never fires; logs renderer/preload failures.
- **Installer fixes**:
  - `assets/installer.nsh`: `customCheckAppRunning` force-closes `AKTeX.exe`,
    stale `Uninstall AKTeX.exe`, `Un_A.exe`; `customInit` clears read-only
    uninstaller files; `customUnInit` kills app on uninstall.
  - NSIS switched to **per-machine** (`perMachine: true`, UAC, Program Files)
    to avoid per-user AppData ACL/lock issues.
  - Fixed GitHub Actions packaging: pinned `@types/archiver@6.0.3` (removed CI
    install step), added `contents: write`, `CSC_IDENTITY_AUTO_DISCOVERY=false`,
    runner temp for NSIS, installer verification/upload, `--publish never`.
- **`signAndEditExecutable: false`** in electron-builder to avoid `winCodeSign`
  macOS-symlink extraction failures on Windows.
- **v0.1.1 release description** written (download/upgrade/known-limitations).

### Version 0.1.2 (commit `2f85567`)

- **PDF text selection fix** (`viewer.ts`): click handler tracks mousedown
  position; drags >5 px or non-empty selection do not arm SyncTeX. Only clean
  clicks set the PDF→code target; double-click still syncs.
- **Multi-file tabs** (`renderer/index.ts`):
  - `openFiles: string[]` + `fileContents: Map<string,string>`,
  - `openFile` adds/activates, `activateFile` flushes and restores,
    `closeFile` activates neighbour/Welcome; tabs render with file icons + ×,
  - compile still targets `project.mainFile`; per-tab autosave.
- **Include-aware outline** (`ui/outline.ts`): `buildProjectOutline` walks
  `\input` / `\include` / `\subfile` recursively in document order, resolves
  `.tex` extension, prefers in-memory buffers for open files, avoids cycles,
  caps/cleans; entries carry `file` + `line`; clicking opens the file tab and
  reveals the line.
- **Multi-line SyncTeX highlight**: single-line uses PDF text-layer DOM Range
  exact highlight; selections containing `\n` use per-line SyncTeX boxes
  (`showSyncHighlights`). Verified 3-line selection → 3 highlight boxes.
- **Formula preview fixes** (`ui/formula.ts`): `safeRender` now throwOnError:true
  with escaped fallback; editor preview renders valid HTML via `renderToString`
  and shows a friendly placeholder + message on invalid LaTeX; added
  **hover preview** (`showFormulaHover` / `hideFormulaHover`) wired to editor
  `mousemove` via `getLineAtCoords` and `extractFormula`; CSS `.formula-hover`.
- **EXE icon fixed**: `scripts/after-pack.cjs` (afterPack) dynamically imports
  `rcedit` and writes `assets/icon.ico` + version strings into `AKTeX.exe`
  while keeping `signAndEditExecutable: false`; `rcedit` added as devDependency.
- **Titlebar logo fixed**: `#wordmark` now renders `<img src="logo.png">`
  (copied to `dist/renderer/logo.png`) instead of text.
- **Docs**: README/CHANGELOG/AGENTS updated; debug flags extended
  (`--open-tex=`, `--sync-multi`, `--dump-state`) for verification.

### After version 0.2.1 (not released)

- **Tool strip**: text tools first, each with its own button. Tools not built yet are hidden.
- **Design page** (`design/AKTeX UI.html`): one offline file, captured from the running app with a
  sample thesis, so it does not follow later changes to the app.
  It has the same styles in its Settings.
- **Style** (`ui/theme.ts`, colors under `[data-theme="…"]` in `index.html`): every color is a
  `var()`, also in the CodeMirror theme. Kept in `settings.json`, so several windows can
  share it; the small bundle `first-paint.ts` puts it back before anything is drawn. The highlighter tells
  titles, `\begin`/`\end` and references apart, so a style can color them.
- **Window buttons** (`[data-window]` in `index.html`, `windowButtons` in `settings.json`):
  both sets are in the title bar and the style shows one. Main sends `window:maximized`.
- **Terminal** (`ui/logpanel.ts`): closed at every launch. A compile without a PDF, a missing
  compiler or the user opens it; otherwise `#log-summary` shows the counts. Lines of
  pdflatex carry the number of their run, and only the last run counts. Errors outside a
  compile are toasts.
- **Window**: the page is drawn hidden at the size of the screen, and `showWindow()`
  maximizes the window once the page has loaded. Shown earlier, the logo is off center or
  the window flashes white. `first-paint.ts` keeps the launch screen at that size. The pane sizes in `ui/layout.ts` are the ones the
  user chose; less is shown while there is no room, and it is not saved.
- **No compiler**: `logMissingCompiler()` adds the error with a link to
  `openSettings({ getCompiler: true })`. `compile:start` searches again when none is known.
- **Titles** (`ui/titles.ts`, `editor/headings.ts`): `changeHeading()` turns a line into a
  title or back, and refuses lines that are not plain text.
- **Lists** (`ui/lists.ts`, `editor/lists.ts`): no package needed; letters change `\theenumi`,
  so `\ref` shows the same. Beamer gets `[a.]` instead.
- **Links** (`ui/link-insert.ts`, `editor/links.ts`): `hyperref` is set to `hidelinks`,
  so the color is written in the link itself, inside `\href`.
- **Table size** (`ui/table-insert.ts`): a table with a width is a `tabularx`, with `\hsize`
  shares that add up to the number of columns. As wide as its text, it is the plain
  `tabular` of before, so the pencil still opens old tables. Without a caption, a sized
  table gets a line of its own (`TABLE_LINE`) and the row height is in braces around it;
  `aroundTable` in `editor/insertions.ts` finds both, but never the brace of another command.
- **Tree colors** (`ui/tree-colors.ts`): by path, in `localStorage` (`aktex.tree.colors`).
- **⋯ menu** (`#more-menu`): Import and Export ZIP.
- **Styles** (`ui/text-style.ts`, `applyStyle`): a style is removed when it is there already,
  and replaces another of its kind.

### Version 0.2.1 (2026-12-27, code in commit `8b89b8e`)

- **Compile target**: `findMainTex` in main always chose the same document, whatever tab
  was open. `editor/documents.ts` now finds the document of the file in front: the one
  that loads it, else itself, else the one in the nearest folder. It reads every `.tex`
  file again on each tab switch and compile, and prefers unsaved text.
- **Other formats**: `file:open` accepts any text; pictures and
  PDFs have tabs without text (`isViewOnly`). Files that are not UTF-8 are read-only.
- **Pencil**: `readTable`, `readPlot`, and the readers in `code-insert.ts` and
  `image-insert.ts` turn LaTeX back into the dialog. No data is hidden in the source: the
  block is parsed, built again and compared, and refused when a line differs.
- **PDFs**: one next to a document (`.tex`) with the same name counts as made by LaTeX and
  is not in the tree; the preview shows it when the project opens. The others open in the
  code window (`pdf/pdf-tab.ts`).
- **Build files** list, **Download PDF**, Arduino and text color, dark suggestions.

### Version 0.2.0 (commit `220c7ef`)

The full list is in `CHANGELOG.md`; the design is in section 4. In short:

- **Homepage** (`ui/home.ts`, `main/settings.ts`): remembered projects, New project.
- **Project tree** (`ui/filetree.ts`): folders that open and close, “+” menu, names
  typed in the app. Renames and deletes keep open tabs consistent.
- **Settings** (`ui/settings.ts`, `ui/about.ts`): compiler choice, About AKTeX.
- **Generators** (`ui/table-insert.ts`, `ui/plot-insert.ts`, `ui/code-insert.ts` on
  `ui/insert-dialog.ts`) and **panels** (`ui/symbols.ts`, `ui/text-style.ts` on
  `ui/panel.ts`).
- **Automatic packages** (`editor/packages.ts`, `ensurePackages`).
- **Saving**: only files with edits are written, one at a time; changes made by other
  programs are reloaded or asked about; undo never crosses files.
- **Compiling**: only a PDF written by this run counts; Stop ends every pass; the main
  file is found without a `main.tex`; a switch of compiler is announced.
- **PDF text selection** rewritten (`pdf/text-selection.ts`); formula hover and preview
  fixed (`editor/math.ts`).

---

## 4. Architecture details

### Main process

- Window: maximized at launch, floating at up to 1440×920, min 960×650, hidden title bar, background of the chosen
  style, custom window buttons (circles or Windows-like); `icon` from packaged `assets/icon.png`.
- Settings (`main/settings.ts`): `settings.json` in Electron's userData folder
  holds `compilerDir` and `projects` (`{path, opened}`, newest first).
- Compiler detection: async, each candidate has 10 s to answer (`ANSWER_TIMEOUT`);
  candidates as above. When a better one is passed over, `compilerWarning` goes with
  the status: a toast, a line in the log of each compile, and Settings show it. The one
  chosen in Settings comes first while it still runs. `compilerReady` settles
  when the search is over; compile and `compiler:status-get` wait for it.
- Compile: `pdflatex -synctex=1 -interaction=nonstopmode [-miktex flags]
  -output-directory=<projectDir> <mainFile>`; success = a PDF newer than before the run; `.bib` →
  biber (if `.bcf`) or bibtex + pdflatex ×2; streams logs; stop kills process.
- IPC surface (renderer↔main):
  - compile: `compile:start`, `compile:stop`, `compile:log`, `compile:done`,
    `compiler:status`, `compiler:status-get`, `compiler:choose`,
    `compiler:detect`, `compiler:site`
  - files: `file:read`, `file:read-binary`, `file:open`, `file:save`,
    `file:create`, `folder:create` (both `{directory, name}`), `file:rename`
    (`{path, name}`), all three → `{path}` or `{error}`; `file:delete`
  - project: `project:open` (optional folder), `project:refresh`,
    `project:current`, `project:create`, `projects:list`, `projects:remove`,
    `project:export-zip`, `project:import-zip`
  - images: `image:pick`, `image:import`
  - PDF: `pdf:save` (asks where, then writes the bytes of the preview)
  - synctex: `synctex:toPdf` (range payload), `synctex:pdfPosition`,
    `synctex:toEditor` both directions, `synctex:failed`
  - about: `about:details` (versions only, no paths or names), `about:license`,
    `about:report` (opens the GitHub issue page)
  - window: `window:close`, `window:minimize`, `window:maximize`
- Startup args: `--project=<dir>` loads initial project; `--smoke-test` runs
  smoke test; `--screenshot` + debug flags run a scripted capture and exit.
- Smoke test: creates temp project + bib, compiles, checks SyncTeX view/edit,
  ZIP export/extract, mounts renderer in hidden window, verifies IPC/UI.

### Renderer orchestration (`src/renderer/index.ts`)

State: `project`, `openFiles`, `fileContents`, `activeFile`, `activePdf`,
`suppressSave`/`saveTimer`, `outlineTimer/outlineEntries`, `errors`,
`contextFile`, `pendingPdfTarget`, `pendingSyncText`.

- `openFile` checks that the file is text, reads content into `fileContents`, saves
  active, pushes tab, activates; existing tab just activates.
- `activateFile` saves active, reads cache/disk, `setEditorContent` under
  `suppressSave`, updates path/tabs/tree/outline, focuses.
- `closeFile` removes tab + cache; if active, activates neighbour or Welcome.
- `queueSave` stores buffer immediately, marks the file `unsaved`, debounced
  550 ms disk save. `saveFile` writes only `unsaved` files, one at a time; a failed
  write stays `unsaved`. `saveAllFiles` must succeed before a project is replaced.
- `onDisk` holds each open file's text as AKTeX last read or wrote it. `file:save`
  gets it as `known`: if the file differs, main asks which version to keep and returns
  the other text when that one is chosen. On window focus and tab switch,
  `reloadIfChanged` reloads the file in front if it has no edits, as an undoable step,
  and inside the `saving` chain so it never reads a half-written file.
- `openFile` from outline/synctex opens tabs too.
- Compile targets `activeDocument`; active file saved first. When a project opens without a
  `main.tex`, main picks the first `.tex` with a `\begin{document}`, else with a
  `\documentclass`, nearest the project folder first (`findMainTex`). Compile
  refreshes the project first, so this choice is up to date.
- `openFile` turns any spelling of a path (`./`, other capitals) into the open
  tab's or the tree's own, so one file never gets two tabs.
- Homepage (`#home`, `ui/home.ts`): shown at launch without `--project`, and by
  the logo. It covers the workspace, which becomes `inert`, so an open project
  keeps its tabs, scroll position and PDF. `acceptProject` saves pending edits,
  hides the homepage and clears the old PDF (`closePdf`). Loading a file resets the
  undo history (`setEditorContent`).
- Tree (`ui/filetree.ts`): folders start closed; a click toggles a folder and
  makes it the highlighted target for “+” and the toolbar New button. The
  project row only selects itself. `revealInTree()` opens the folders
  around a file. `askUntilAccepted()` asks for a name again, with the reason, until
  it works or the user cancels; new, rename and New project all use it.
- `renameEntry` waits its turn on the `saving` chain, then `moveOpenFiles` points
  tabs, contents, unsaved marks and the PDF at the new path. It refuses a name that
  another open tab already uses, since that tab may hold the only copy of its text.
- Outline: root = `activeDocument`; `buildProjectOutline`
  reader prefers `fileContents` for open files; click => openFile + reveal line.
- Formula/image tool wiring; hover math preview listener on editor element;
  context menu; keyboard shortcuts (Ctrl+Enter compile, Ctrl+S save, Ctrl+F
  find, Ctrl+Z/Y undo/redo via CodeMirror, Ctrl+plus/minus/0 PDF zoom,
  Ctrl+Alt+J/K sync).
- Theme/toolbar wiring; splash; layout; log panel.

### Editor (`editor/editor.ts`)

- CodeMirror 6: line numbers, history, active line, `EditorView.lineWrapping`,
  search panel, autocomplete with `latexCompletions`, LaTeX extension, tab size 2.
- Helpers: `getEditorContent/setEditorContent`, selection (`fromLine/fromCh/
  toLine/toCh/text/empty`), `insertTextAtCursor`, `insertBlockAtCursor`,
  `revealEditorRange/Line`, undo/redo, `openFind`, `getOffsetAtCoords(x,y)`.
- Debug hook `window.__aktexEditorView = view` used by screenshot tooling.
- Multi-tab buffer is renderer-side (not per-CodeMirror-state); switching swaps
  document via `setEditorContent` with suppressSave.

### PDF viewer (`pdf/viewer.ts`)

- pdf.js worker copied to `dist/renderer/pdf.worker.min.mjs`.
- Lazy placeholders, IntersectionObserver (root margin 140%), trim distant
  pages > 14 rendered.
- DPR output scale `min(2.5, max(1.5, devicePixelRatio))`; CSS dimensions from
  viewport at `currentScale`.
- Zoom modes: custom/fit-width/fit-page; pointer-anchored wheel/pinch; button
  centre anchor; keyboard; click percentage reset.
- Text layer for selection/copy; `pdf/text-selection.ts` selects up to the
  character closest to the mouse and scrolls when a drag passes the pane's edge;
  click vs drag detection (5 px threshold);
  double-click sync.
- Highlight: text-layer exact DOM Range for single-line; SyncTeX boxes for
  multi-line/fallback. Marker for PDF anchor; auto-clear timers.
- `scrollToPosition(page,x,y,boxes?,sourceText?)` — scroll + highlight.
- Page/zoom change handlers; `changeScale` legacy additive helper.

### SyncTeX (`main/synctex.ts`)

- `queryView` spawns `synctex view -i line:col:tex -o pdf` (paths forward-
  slashed); parses `Page:/x:/y:/W:/H:` records (first per line used).
- `viewRangeInPdf` reads source, iterates selected lines (cap 60), clips box to
  selected columns proportionally, returns `{page,x,y,width,height,boxes[]}`.
- `viewInPdf` single-point (smoke test).
- `editFromPdf` parses `Input:/Line:/Column:`; resolves relative source path.
- Undefined/failed result sends `synctex:failed` toast.

### Formula tools (`ui/formula.ts`)

- KaTeX offline; `CATEGORIES` (symbols, Greeks, exp/script, frac/del, integral,
  lim/trig, set, matrix, multiline, font, size/space, Mine).
- Editor modal: category palette, textarea, live preview, block/inline radio,
  environment checkbox/select, save (`localStorage` `aktex.formulas.mine`),
  copy, cancel, insert; custom name modal; Escape/Ctrl+Enter handling.
- `editor/math.ts` (`findMathAt`, `parseDelimited`, `formulaFromSelection`)
  recognizes `$...$`, `$$...$$`, `\(...\)`, `\[...\]`,
  equation/align/gather/multline environments, or raw LaTeX; viewer popover.
- Hover preview `showFormulaHover(latex, display, x, y)` uses KaTeX
  `renderToString` with throwOnError; hides on editor mouseleave/wheel; invalid
  math silently skipped.
- Formula editor error handling: friendly placeholder, no inline red error.

### Outline (`ui/outline.ts`)

- `SECTION_RE` for part/chapter/section/subsection/subsubsection/paragraph/
  subparagraph, starred, optional `[short]`; comment stripping; balanced-brace
  title read; `cleanTitle` removes labels/refs/simple markup.
- `buildProjectOutline(rootFile, readFile)`:
  - `INCLUDE_RE` for `\include`/`\input`/`\subfile`;
  - resolves relative to current file dir; tries `<name>.tex` then `<name>`;
  - processed set avoids repeated/cyclic files;
  - entries carry `file`, `line`, `level`, `title`, `command`;
  - levels normalised to shallowest heading.
- `renderOutline` buttons with dataset file/line, title attr; callback gets
  entry; keyboard delegation.
- `parseOutline` single-file helper remains.

### Icons / splash / layout

- `icons.ts`: 22 supplied symbols + extra tool symbols; `SYMBOLS` record,
  `icon(name,size,className)` returns inline `<svg><use href="#ak-icon-...">`;
  `installIconSprite()` inserts hidden sprite at body start.
- Splash: static HTML overlay with `launching-logo.png`, fade-out after page
  load/min 1.5 s, safety 5 s.
- Titlebar `#wordmark` uses `logo.png` (height 20 px) — not text.
- Layout splitters: sidebar, PDF, log, outline project; `localStorage` keys
  `aktex.layout.*`; double-click reset; arrow keys; collapsed outline state.
- Theme CSS variables in `index.html`.

### Build & packaging

- `scripts/build-renderer.mjs`:
  - non-watch: `rmSync(dist/renderer)`, copy HTML/index assets, pdf worker,
    `launching-logo.png`, `logo.png`, `katex.min.css` + fonts;
  - bundle via `esbuild/bin/esbuild` invoked through Node with inherited stdio
    (`--bundle --format=iife --platform=browser --target=es2020 --sourcemap`);
  - watch mode doesn't delete output.
- `electron-builder.yml`: `signAndEditExecutable: false` (winCodeSign symlink
  issue); `afterPack: scripts/after-pack.cjs`; `win.icon: assets/icon.ico`;
  NSIS `perMachine: true`, `allowElevation`, `allowToChangeInstallationDirectory`,
  `include: assets/installer.nsh`, icons, shortcuts, `artifactName
  ${productName}-${version}-${arch}.${ext}`; `npmRebuild: false`; asar true.
- `after-pack.cjs`: CJS hook, dynamic `import('rcedit')`, sets icon + version
  strings on `AKTeX.exe` in `appOutDir`; logs result.
- NSIS hooks: force-close app/stale uninstaller; clear read-only flags.
- Start launcher (`scripts/start-electron.cjs`): clears
  `ELECTRON_RUN_AS_NODE`; DSH detection adds sandbox flags + workspace user
  data; supports `AKTEX_ELECTRON_FLAGS`.
- CI: Windows runner, Node 20, npm ci, build, package:win with temp env,
  verify/upload installer, release on `v*` tags (contents: write).

---

## 5. Bugs encountered & resolutions (quick reference)

| Problem | Cause | Fix |
|---|---|---|
| `npm run build` esbuild `spawn EPERM` | esbuild service child spawn/pipes restricted | invoke native esbuild CLI via Node with inherited stdio |
| `npm run dev` starts watchers but no window | `ELECTRON_RUN_AS_NODE=1` inherited; Chromium channel crash `0x80000003` in DSH | start-electron launcher clears env; DSH adds no-sandbox/disable-gpu/workspace user-data; `concurrently -k` |
| Installer “Error opening file for writing … uninstallerIcon.ico / Uninstall AKTeX.exe”, “AKTeX cannot be closed” | running app holds files; read-only/locked old uninstaller; per-user AppData ACL | force-kill/clear-attributes NSIS hooks; per-machine installer (UAC); allowElevation |
| CI packaging failed | `winCodeSign` extraction fails on Windows w/o symlink privilege; missing permissions; CI-only type install | `signAndEditExecutable: false`, pinned `@types/archiver@6.0.3`, `contents: write`, runner temp, `--publish never`, `afterPack` rcedit for icon |
| AKTeX from the repo closes at once (`0x80000003`), or cannot write outside it (`I can't write on file`) | the repo folder has a Low integrity label, set by another tool, so `electron.exe` runs with very low rights | `icacls node_modules\electron /setintegritylevel "(OI)(CI)M"`; needed again when Electron is reinstalled |
| PDF blurry | canvas at CSS scale only | render at DPR (min 1.5, max 2.5) and CSS-size display |
| PDF cannot select text | single click armed SyncTeX wait on mouseup | click handler ignores drags >5 px / non-empty selection; only clean click marks |
| Multi-line SyncTeX highlight fails | single text-layer match cannot span lines | use per-line SyncTeX boxes when sourceText contains `\n` |
| Formula preview shows error | KaTeX throwOnError rendering broken expression | friendly placeholder + message; safeRender throwOnError:true + escaped fallback |
| App icon Electron logo | `signAndEditExecutable:false` skipped icon embedding | `afterPack` rcedit embeds `assets/icon.ico` |
| Titlebar shows text, not logo | text wordmark markup | use `<img src="logo.png">` |
| Outline only active file | parsed active editor only | include-aware walk from main via `\input`/`\include`/`\subfile`, in-memory buffers preferred |
| Only one file open | single `activeFile` | multi-tab openFiles + fileContents + activate/close |

---

## 6. Verification performed

### v0.2.1 (2026-12-27)

- `npm run build` and the smoke test pass. The smoke test now also reopens a table, a
  plot, a code box and an `align*` with the pencil, and checks that nothing changes.
- 82 checks in the real app over the DevTools protocol, then 55 for the PDF tabs with the
  earlier fixes checked again, and unit checks of
  `documents.ts` and `insertions.ts`. The scripts were temporary (`.tmp-*`).
- When two test windows cover each other, Chromium stops drawing the hidden one, and
  checks fail for no real reason. `--disable-features=CalculateNativeWinOcclusion` avoids it.
- Not verified: the save dialog of Download PDF and the file picker of Insert Image
  (native windows), deleting a build file, and running the installer itself.
- Packaged: `release/AKTeX-0.2.1-x64.exe`, unsigned. `after-pack.cjs` logged the license
  list and the icon. The packaged app passed 12 checks from a folder outside the repo.

### v0.2.0 (2026-12-25)

- `npm run build` and the smoke test pass with TeX Live 2026. The smoke test now also
  checks the settings file, the generators, and the About section.
- 288 checks passed in the real app, driven over the DevTools protocol with real mouse
  and keyboard input and real compiles. The scripts were temporary (`.tmp-*`).
- The built `release/win-unpacked/AKTeX.exe` was started with a sample project: outline,
  About (version, copied details, licenses), a plot in a chapter with its package added,
  compile, To PDF, and the homepage.
- `after-pack.cjs` logged `Every packed package is in the license list` and
  `Applied AKTeX icon`; the exe and the installer both show version 0.2.0.
- Installer: `release/AKTeX-0.2.0-x64.exe`, unsigned.

Not verified: running the 0.2.0 installer itself (it needs administrator rights), the
GitHub Actions build of this version, the real Windows message about a file changed by
another program (a stand-in was used), PDF text selection in two-column or right-to-left
documents, and opening GitHub from “Report a problem” (the call was intercepted).

Notes for the next packaging run:

- While the repo has the Low integrity label (section 5), packaging stops with the NSIS
  message “Error writing temporary file”. Set `TEMP` and `TMP` to a folder in the repo for
  that command. The installer gets the label too, so copy it to a normal folder, such as
  Downloads, before running it. Uploading it is not affected.
- Where `%LOCALAPPDATA%\electron` is not writable, set `ELECTRON_CACHE` and
  `ELECTRON_BUILDER_CACHE` to folders that are.
- The workflow attaches the installer to a GitHub Release for tags that start with `v`.
  The published tags are `0.1.1` and `0.1.2`, without the `v`.

---

## 7. Current commands

```bash
npm install
npm run build        # typecheck + main compile + renderer bundle
npm run dev          # build + watchers + Electron (use launcher; DSH-safe)
npm start            # build then launch without watchers
npm test             # build + smoke test (needs TeX Live/MiKTeX)
npm run package:win  # electron-builder NSIS installer (build first)
npm run dist         # build + electron-builder (--publish never)
```

Debug-only flags (see `AGENTS.md`): `--project`, `--screenshot`,
`--compile`, `--zoom`, `--sync`, `--sync-multi`, `--open-tex=<name>`,
`--dump-state`, `--open-tool=formula`, `--formula-demo`, `--shot-delay`.

---

## 8. Release process (next version)

1. Bump version (`npm version x.y.z --no-git-tag-version --ignore-scripts`) so
   package.json + package-lock stay in sync.
2. `npm run build`; `npm test`.
3. `npm run package:win` (needs local TeX only for tests; packaging needs
   electron-builder downloads) — confirm `[afterPack] Applied AKTeX icon`.
4. Launch `release/win-unpacked/AKTeX.exe` with a sample project + `--open-tex`
   + `--dump-state`; verify tabs, outline, logo, and (with `--compile --sync`)
   highlights.
5. Optionally silent install test; check installer artifacts.
6. Update `CHANGELOG.md`, `README.md`, `handoff.md`; remove previous installer
   `release/AKTeX-<old>-x64.exe` + `.blockmap`; clean `.tmp-*`, `.npm-cache`,
   `.aktex-dev-data`.
7. Commit tracked source + new files (`assets/installer.nsh`,
   `scripts/after-pack.cjs`, `scripts/start-electron.cjs`, `handoff.md`, etc.).
   Do **not** commit `AGENTS.md`/`CLAUDE.md` (ignored).
8. Push to `main`; tag `vX.Y.Z` to trigger GitHub Actions release attach.

---

## 9. Remaining work / ideas

### Known bug (left alone at the user's request, 2026-12-25)

- Closing the window within about half a second of typing loses the last words:
  nothing saves pending edits on close.

### Ideas and limits

- Windows code signing (SmartScreen warning currently).
- More settings (font size).
- Build the hidden tools in `#unfinished-tools`: AI assistant, magic tools, reference
  insertion, settings, back/forward, overflow menu.
- Renaming a file or folder does not rewrite the `\input` lines that name it.
- Offline OCR for “Recognize from Image” (currently placeholder).
- Formula previews do not know the document's own `\newcommand` macros; hover
  shows nothing for a formula that uses one.
- SyncTeX highlight is best-effort for complex math; approximate boxes for
  math-heavy LaTeX.
- Installer is per-machine (UAC/admin); portable build not provided.
- Local-only `AGENTS.md`/`CLAUDE.md` are shipped in repo history up to v0.1.2
  but now ignored/untracked; keep docs in `handoff.md` + README for contributors.

---

## 10. Key commit references

- `8b89b8e` `bugs bugs bugs (rb v0.2.1)` — the code of v0.2.1
- `220c7ef` `the v0.2.0`
- `2f85567` `v0.1.2`
- `30b0ade` `the version 0.1.1` — dev/installer/CI fixes + release
- `c4474bd` `after the harness` — big UI/features batch
- `03b00aa` `new assets checkpoint`
- `fc53560` `zoom added`
- earlier: `f1633a7`, `fc6a7b6`, `0d3440f`, `255d49a`, `15382f5`, `18905fc`,
  `f99bffd`, `fa65b7d`, `b13c995`, `64ef81d`, `a3df788` (initial commit)

For anything not covered here, see `README.md`, `CHANGELOG.md`, `AGENTS.md`
(local), and the design reference in `assets/functionalities design/`.
