# Changelog

## [0.4.2] - 2026-12-28

### Added
- **A window for lists** — the list button opens it: choose the type, and write the items one under the other. Selected
  lines become the items. The pencil opens it again, to change the type, and to add, move or remove items. Lists inside
  a list, formulas and what you wrote by hand stay as they are.
- **Checkboxes to tick** — in the window for lists, a click ticks an item as done.
- **The pencil where you are** — the table, plot, picture, code box, list, link or formula that the cursor is in has a
  light color, with the pencil on it.
- **The selected version** has a color in the history, and so has the file that you compare.
- **Pictures in percent** — the size of a picture is a percentage of the text width, with a slider, instead of LaTeX.
  The pencil shows it too, also for older pictures. A size such as 5cm stays until you type a percentage.

### Changed
- **A picture stays where your cursor is** — “Exactly here” is the first choice now. Before, LaTeX often moved it to
  another page. The other places have names, such as “Top of a page”. AKTeX adds the package for it by itself. New
  tables and plots with a caption stay in their place too.
- With the cursor before the text, the picture button says so, instead of putting the picture where LaTeX refuses it.

## [0.4.1] - 2026-12-28

### Added
- **Delete a version** — right-click any version in the history and choose “Delete…”. AKTeX asks first. Your files and
  all other versions stay as they are, with their messages and dates. It does not delete a version that is on GitHub
  already.

## [0.4.0] - 2026-12-28

### Added
- **Version control** — the new branch button in the top bar shows the branch and how many files changed. It opens
  a panel in place of the project tree, where you save versions of your project with a short message. It uses the
  Git that is installed on your PC, and offers to get it when there is none. Nothing goes to the internet.
- **Compare** — click a changed file to see the old and the new text with the changed words marked, under each
  other or side by side.
- **History** — every version with its date, author and files. Compare a file with the version before or with now,
  and put an older version back. AKTeX asks first when you would lose changes that are in no version.
- **Projects of other people** — when the Git settings of a project can start programs on your PC, AKTeX names them
  and uses Git there only after you say that you trust the project.
- **Your own Git** — in Settings, choose git.exe by hand when AKTeX does not find it, such as a copy on a USB stick.
- **Your name in versions** — before the first version, AKTeX shows the name and email address that Git writes in
  each version, so nothing is written that you did not see. It asks again when they changed, or when a project came
  with the name of someone else. Settings changes them, both in one window.

### Changed
- **Settings** — a menu on the left, with one part at a time: LaTeX, Version control, Appearance and About AKTeX.
  A dot in the menu shows whether LaTeX and Git were found. The buttons to get a program appear when it is missing.

### Fixed
- A file with the line ends of Windows keeps them when you edit it. Before, Git could see every line as changed.
- “Export as ZIP” no longer packs the hidden `.git` folder with the whole history of the project, and “Import ZIP”
  leaves one out.

## [0.3.0] - 2026-12-28

### Added
- **Visual mode** — titles, bold and other styled text, formulas, pictures (PDF files too), tables and
  the plots of AKTeX look real while you write.
  Click “Visual” above the code, or press `Ctrl`+`Alt`+`V`. A part shows its LaTeX while the cursor is
  in it. Only the look changes, never the LaTeX.
- **Missing packages of MiKTeX** — a new MiKTeX does not have everything that AKTeX uses. At the first start,
  AKTeX says what will not work and asks if it may download the packages (about 2 MB). When a document needs
  another one, the error says what it is for, with the button “Download and compile again”. Nothing is
  downloaded without your click. Settings has both, and “Update MiKTeX…”.
- **Templates** — a new project can start as an empty document, an article, a report, a CV, slides or
  a letter. Each has a small picture, example text to replace, and compiles as it is.
- **Errors in plain words** — the Problems list says what went wrong and how to fix it, with LaTeX's
  own message under it. A click opens the right file at the right line. An error that AKTeX does
  not know shows only the message of LaTeX. When one mistake gives several errors, the later ones
  say that they may only be its result.
- **Live preview of plots** — the plot window shows the plot while you type, with the colors,
  points, legend and numbers of the PDF. LaTeX is not needed for it. When a function is wrong,
  a short message says why and the last good plot stays.
- **A table for the data of a plot** — like in Excel: type, move with `Enter`, `Tab` and the arrows,
  add and remove rows and columns, paste from Excel, or open a CSV file. A wrong cell is marked and
  named, such as B3. `Ctrl`+`Z` and `Ctrl`+`Y` take changes back and forth. When a number such as
  1,234 can be read in two ways, a note says how AKTeX reads it.
- **Change a plot by clicking** — click the title, the name of an axis or a curve in the preview,
  or go there with `Tab` and press `Enter`. A small box changes the text, the color, the line
  (solid, dashed or dotted) and the name in the legend. Plots can have a title now.
- **Math buttons** for the functions of a plot: x², powers, √, fractions, sin, cos and π. They also
  work on selected text.
- **Pictures for the kinds of plot** — curve, line, bars or points, each with an example to
  replace. Another picture keeps what you typed, also data pasted under Curve.
- **Title button** — makes the line at the cursor, or the selected words, a chapter,
  section, subsection or smaller title, with or without a number, and back to normal text.
- **Font** — a font and a size for the selected text.
- **Lists** — bullets, dashes, checkboxes, numbers, letters, Roman numbers, or words with
  their meaning. Selected lines become the items.
- **Links** — the address itself, or words to click on, in a color you choose. The pencil
  opens a link again.
- **Colors in the project tree** — right-click a file or folder to give it one.
- **Style** — in Settings, choose the colors of the whole app: AKTeX, Midnight or the light
  Daylight. Your choice stays after you close the app.
- **Window buttons** — also in Settings: circles as on a Mac, or the line, square and X of
  Windows.
- **Get TeX Live** — next to Get MiKTeX in Settings and in the message at the start.
- **Table size** — a table goes from edge to edge of the text, fills a part of the page,
  or is as wide as its text. Drag the line between two columns to change their widths,
  and choose the row height.

### Changed
- **Title bar and window name** — no dash between the name of the file and AKTeX.
- **Slides** — the Title button makes the title or subtitle of the slide, a code box works at once, and
  a high picture starts smaller, so it fits.
- **Letters** — tables, plots and pictures with a caption work in letters too.
- **Windows of AKTeX** — `Tab` stays in the window in front.
- **Tool strip** — bold, italic, underline, font, text color and highlight have their own
  buttons, and the text tools come first. Every tool stays in sight in a narrow window.
- **Styles** — click bold again, or the same color, to take it away. Another color, font
  or size replaces the old one.
- Tools that are not built yet are no longer shown.
- **New tables** go from edge to edge and have higher rows. Tables made before stay as they are.
- **Import and Export** are in a ⋯ menu at the top.
- Settings has a gear icon.
- **The terminal starts closed** — it opens by itself only when no PDF could be made. For
  other problems, the bar at the bottom says how many errors and warnings there are.
- **The window opens maximized**, and floats after a click on the square. Its buttons are
  there from the start, also while the logo is shown.
  While it compiles, the top of the window says “Compiling…”.
- **No LaTeX compiler** — the error has a “Click here” that opens Settings and shows where
  to get one. Once it is installed, Compile finds it without a restart.

### Fixed
- **No surprise downloads** — with MiKTeX, a `.bib` file that is missing no longer makes it look for one on the internet.
- **Greek letters and signs** — α, ≤, ∞, CO₂ or ✓ typed in the table, plot, code, link, picture and
  formula windows are in the PDF now, without an error. AKTeX writes their LaTeX names, and the
  pencil shows them as you typed them. Tables and plots made before still open.
- **To code with TeX Live** — it opens a file in a folder with an accent or other letters, such as
  `chapé` or `الفصل`. Both sync buttons work in a project folder with such a name too.
- **Plots that LaTeX cannot make** — a short message now says so before you insert them: `mod`
  with a number such as 0.5, very large angles or values, or two x that are almost the same.
- **Escape in the plot window** no longer throws away a caption, a name or other x values.
- The symbols button shows an Ω instead of something like a bell.
- **Bibliographies** — a `.bib` file in a subfolder is found, and one that the document does
  not use no longer slows down the compile.
- References and the table of contents are right after one compile.
- **Renaming** a file or folder also changes the `\input`, `\includegraphics` and similar
  commands that use it, and keeps the folder open in the tree.
- Formula previews know your own commands (`\newcommand`, `\def`, `\DeclareMathOperator`).
- Text color no longer changes your own colors when another file loads the color package.
- A whole paragraph in a larger size gets the line spacing of that size.
- The small gray text in the AKTeX theme is easier to read.
- Errors from MiKTeX, BibTeX and Biber are now counted as problems, like those from TeX Live.
- MiKTeX's update reminder and TeX Live's font messages are no longer shown as errors.

## [0.2.1] - 2026-12-27

### Added
- **Edit what you inserted** — put the cursor in a table, plot, code box, image or
  formula and click the pencil: it opens again in its own window, filled in. One
  `Ctrl`+`Z` brings the old version back. A block that was changed by hand in a way the
  window cannot show is left alone, and AKTeX says where.
- **Compile a folder** — right-click a folder, or a `.tex` file, in the project tree.
- **Other files open too** — any text file (CSV, Markdown, code, logs …), pictures and
  PDFs open in a tab. AKTeX says why when it cannot show one. The preview is only for the
  document you compile, and shows its last PDF when you open a project.
- **Download PDF** — a button above the preview saves a copy where you choose.
- **Files made by LaTeX** — logs, other build files and the compiled PDF are no longer
  mixed with your own files. A button above the project tree lists them.
- **Code boxes** — Arduino, and a color for normal text, so it can be read on a dark
  background.

### Fixed
- **The wrong document was compiled** — in a project with several documents, Compile
  always built the same one. It now builds the one you are working on: the open file, or
  the document that includes it. The Compile button's tooltip names it, and the outline
  and added packages follow it too.
- **`Ctrl`+`Enter`** compiles without also adding an empty line to your file.
- **LaTeX suggestions** use the colors of the app instead of light text on white.
- **Damaged PDF** — opening one no longer replaces the good PDF in the preview, or breaks
  To PDF and To code.
- **Opening a project whose main file cannot be shown** no longer leaves the previous
  project's text on screen, where typing was lost.
- **Files that are not UTF-8** open read-only, because saving them damaged their accents.
- **Images** in a document inside a subfolder are found by LaTeX.
- **Insert Image** — “Wrap in a figure environment” is respected by the Insert button, and
  the placement “H” loads the package it needs.

## [0.2.0] - 2026-12-25

### Added
- **About AKTeX** — at the bottom of Settings: the version, details to copy into a bug
  report (AKTeX, Windows and LaTeX versions, nothing personal), a link to report a
  problem on GitHub, the MIT license, and the licenses of everything AKTeX includes.
- **Packages load themselves** — when a plot, a code box, a color, an image, a symbol, a
  table or a formula needs a package, AKTeX adds the `\usepackage` line to the main
  file. Nothing is added when it is already loaded, also from your own preamble files.
- **Plot generator** — draw functions of x, or lines, points and bars from data typed
  or pasted from Excel. Everyday notation such as `2x`, `x sin(x)` and `0,5` works,
  and mistakes are explained before anything is inserted.
- **Styles and colors** — bold, italic, size, text color or highlight for the selected
  text, in normal text and in formulas. The text stays selected, so styles can be
  combined.
- **Code boxes** — 20 languages, with line numbers, frame and colors of your choice.
  Accents in the code work, and the next box starts with the same choices.
- **Table generator** — fill in a grid, choose lines and the alignment of each
  column, and insert the LaTeX table, with a caption and label if you want.
  Characters such as `&`, `%` and `_` are escaped; formulas and commands are kept.
- **Symbol picker** — Greek letters, operators, relations, arrows and sets in a
  panel that stays open. `$…$` is added only outside a formula.
- **Relations and arrows** (≤, ≠, ≈, →, ⇒ …) in the formula editor.
- **Homepage** — AKTeX starts with a list of your projects. Every project you
  open or import is remembered with its last-opened date, newest first, and ×
  takes one off the list without touching its folder. The AKTeX logo brings you
  there and back.
- **New project** — the homepage can create a project: a folder with a small
  `main.tex` that compiles as it is.
- **Compiler choice** — the gear button opens Settings, where you can choose
  `pdflatex.exe` yourself or let AKTeX find it. The choice is remembered.
- **Folders in the project tree** — folders expand and close with a click, and
  start closed. Opening a file from a tab, the outline or SyncTeX opens the
  folders around it.
- **“+” menu** — click a folder, then “+” to add a new file or folder inside it.
  The highlighted folder is where new items go. The right-click menu can create
  folders too, and names are now typed in the app instead of a Windows dialog.

### Fixed
- **Main document without a `main.tex`** — AKTeX compiles the first file that has
  a `\begin{document}`. Before, it could pick a chapter in a subfolder instead.
- **Unexpected compiler** — a slow TeX Live gets 10 seconds to answer instead of 2.
  If AKTeX still has to use another compiler, it says which one and why.
- **Compile right after launch** — Compile waits for the compiler search instead
  of reporting that no compiler was found.
- **Switching projects** — the last words typed are saved first, a project whose
  edits cannot be saved stays open, and the previous PDF is cleared.
- **Undo after switching files** — `Ctrl`+`Z` no longer brings the previous file's
  text into the file you just opened.
- **Files without edits are not rewritten** — changes made outside AKTeX are no
  longer overwritten, and deleting an open file no longer brings it back.
- **Files changed by another program** — after a Git pull or a OneDrive sync, open
  files show the new version, and `Ctrl`+`Z` brings yours back. If you were editing
  the file, AKTeX asks which version to keep instead of overwriting the other one.
- **Failed compiles** — an older PDF is no longer shown as the result of a compile
  that failed.
- **Stop** — ends the whole compile, also in a project with a bibliography, and is no
  longer reported as a success or a failure.
- **To PDF from a chapter** works when the main file is not called `main.tex`.
- **`cases`, `pmatrix` and `bmatrix`** from the formula editor are inserted inside a
  formula.
- **File properties** — `AKTeX.exe` shows its own version in Windows instead of
  Electron's.
- **Project tree** — shows the new PDF after a compile, and an inserted image.
- **Renaming** — files that are open, also inside a renamed folder, keep saving to
  the right place. Names are typed in the app, and an existing file is never
  replaced.
- **Deleting a folder** — closes the tabs of the files inside it, and a delete that
  fails now says so.
- **Same file in two tabs** — a file reached through `\input{./chapter}` no longer
  opens a second tab, where one copy could overwrite the other.
- **PDF text selection** — text in the PDF preview can now really be selected
  and copied, also across pages, backwards, or starting in the margin. The 0.1.2
  fix stopped a drag from arming SyncTeX, but text selection was still turned
  off for the whole window.
- **Formula hover** — the preview appears only while the mouse is over a formula.
  It no longer treats a line of normal text as an equation, and it now works for
  formulas that span several lines.
- **Formula preview errors** — the formula editor and viewer accept formulas
  pasted with `$…$`, `\[…\]`, `\label{…}` or an environment such as `align`, and
  the preview follows the selected environment.

## [0.1.2] - 2026-11-04

### Added
- **Multi-file tabs** — open `main.tex`, `chap1.tex`, etc. at the same time and
  switch between them with close buttons, Chrome/Windows style. Each tab keeps
  its own in-memory buffer and autosaves on switch.
- **Include-aware outline** — the outline now follows `\input`, `\include` and
  `\subfile` recursively, so the full document structure shows even when
  chapters live in separate `.tex` files. Clicking an entry opens the right
  file and jumps to the heading.
- **Hover-to-preview math** — hovering over an inline/display equation in the
  editor shows a KaTeX preview near the cursor.

### Fixed
- **PDF text selection** — selecting text in the PDF no longer drops a SyncTeX
  anchor or starts waiting for the PDF→code second click. Only a clean click
  (no drag, no selection) arms the sync target.
- **Multi-line SyncTeX highlight** — a code→PDF selection spanning two or more
  lines now highlights every selected line (previously it could fail because
  the single-text search could not map across line breaks).
- **Formula preview errors** — the formula editor no longer renders a broken red
  KaTeX error inside the preview; it shows a friendly “preview unavailable”
  placeholder plus the error message below.
- **App icon** — `AKTeX.exe` now embeds the AKTeX icon via an `afterPack`
  rcedit hook instead of showing Electron's default icon (taskbar/explorer).
- **Title bar logo** — the title bar now shows the actual `logo.png` asset
  instead of the text wordmark.

## [0.1.1] - 2026-11-04

### Added
- Initial project scaffold with Electron + TypeScript
- Split-pane UI: CodeMirror 6 editor (left) + pdf.js viewer (right)
- LaTeX compiler detection (MiKTeX / TeX Live)
- Two-click SyncTeX (selection → PDF highlight, PDF click → source line)
- LaTeX autocomplete (CodeMirror 6)
- Bibliography support (BibTeX / Biber)
- Project file tree sidebar
- Live outline widget with section navigation
- Resizable project / editor / PDF / outline / log panes
- Visual code line wrapping (no source mutation)
- Crisp, zoomable PDF viewer (buttons, `Ctrl`+wheel, pinch, fit width/page)
- Offline KaTeX formula editor and formula viewer
- Image inserter with automatic `figures/` copy and `figure` environment
- Collapsible Output/Problems terminal
- Supplied icon set as an inline SVG sprite
- Launch splash with the supplied logo and fade-in
- ZIP export/import (Overleaf-compatible)
- Claude-inspired dark theme
- GitHub Actions CI: builds `.exe` on every push and release tag

### Fixed
- GitHub Actions packaging: pinned `@types/archiver`, removed the CI-only
  install step, added release permissions, and disabled unsigned executable
  editing so `winCodeSign` symlink extraction cannot break the build.
- `npm run dev` / `npm start` now clear `ELECTRON_RUN_AS_NODE` before launching
  Electron, so a window always opens; `concurrently -k` stops watchers when the
  app closes, and startup failures reveal the window instead of staying hidden.
- NSIS upgrades over a running AKTeX: custom installer hooks force-close the
  app and stale uninstaller and clear read-only uninstaller files, fixing
  “Error opening file for writing” and “AKTeX cannot be closed” failures.
- PDF viewer blurriness and image scaling (device-pixel-ratio rendering).
- SyncTeX on Windows: forward slashes in argument paths and correct selection
  box parsing.
