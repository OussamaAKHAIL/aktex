<p align="center">
  <img src="assets/launching logo.png" alt="AKTeX Logo" width="340"/>
</p>

<h1 align="center">AKTeX</h1>

<p align="center">
  A modern, offline LaTeX editor for Windows — built with Electron & TypeScript.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows-blue?style=flat-square&logo=windows" alt="Platform"/>
  <img src="https://img.shields.io/badge/built%20with-Electron-47848f?style=flat-square&logo=electron" alt="Electron"/>
  <img src="https://img.shields.io/badge/language-TypeScript-3178c6?style=flat-square&logo=typescript" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License"/>
</p>

<p align="center">
  <img src="assets/screenshots/aktex-demo.gif" alt="AKTeX in action: from the PDF to the code, a formula, a plot, one click for the PDF, the three styles and the visual mode" width="100%"/>
</p>

---

## Overview

**AKTeX** is a fully offline desktop LaTeX editor for Windows that detects your local LaTeX installation (MiKTeX or TeX Live) and gives you a clean, distraction-free writing environment. It features a split-pane interface — code editor on the left, live PDF preview on the right — inspired by a dark, minimal aesthetic.

No internet required. No subscription. Just write and compile.

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/to-pdf.png" alt="A sentence selected in the LaTeX code, and the same sentence highlighted in the PDF"/>
      <p align="center"><b>From the code to the PDF, and back</b><br/>Select a sentence and see it in the PDF, or click the PDF and land on its line</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/formula.png" alt="The formula window: LaTeX above, the finished formula below"/>
      <p align="center"><b>Formulas with a live preview</b><br/>Pick symbols or type, and see the formula at once</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/plot.png" alt="The plot window: three functions on the left, a pulse with its envelope on the right"/>
      <p align="center"><b>Plots that change while you type</b><br/>Functions or data from Excel; click a curve to change its color or line</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/errors.png" alt="The Problems list explains that LaTeX does not know a command"/>
      <p align="center"><b>Errors in plain words</b><br/>What went wrong and how to fix it; a click opens the line</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/templates.png" alt="New project with six templates: empty, article, report, CV, slides and letter"/>
      <p align="center"><b>Templates</b><br/>Start with an article, a report, a CV, slides or a letter</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/styles.png" alt="One paper in the three styles of AKTeX, side by side"/>
      <p align="center"><b>Three styles</b><br/>AKTeX, Midnight and the light Daylight</p>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <img src="assets/screenshots/visual-mode.png" alt="The visual mode with a formula and a plot in the text, next to the PDF of the paper"/>
      <p align="center"><b>Visual mode</b><br/>Titles, formulas, pictures, tables and plots look real while you write, and your LaTeX stays the same</p>
    </td>
  </tr>
</table>

**Write**

- **Homepage** — starts with your projects, newest first, and can create a new one; click the AKTeX logo to return to it
- **Multi-file tabs** — open `main.tex`, your chapters, any other text file, pictures and PDFs side by side, with autosave as you type
- **Project file tree** — folders that expand and close, and a “+” menu to add files and folders; rename, delete and compile from the right-click menu. Logs, the compiled PDF and other files made by LaTeX are in a list of their own
- **Outline** — live section navigation that follows `\input` and `\include`
- **Editor** — CodeMirror 6 with LaTeX highlighting, autocomplete, and visual line wrapping that never changes your source
- **Version control** — save versions of your project with the Git on your PC, compare them word by word, put an older version of a file back, and delete versions you do not need; choose another Git or your name in Settings; nothing leaves your PC
- **Safe with other programs** — files changed by Git or OneDrive are reloaded, and AKTeX asks before replacing someone else's changes

**Insert**

- **Table generator** — fill in a grid, choose lines, alignment and row height, and drag the columns to the widths you want
- **Plot generator** — functions of x, or lines, points and bars from a table that you type, paste from Excel or open as CSV, shown while you type; click the title, a name or a curve to change its text, color or line
- **Code boxes** — 21 languages, Arduino included, with line numbers, frame and your own colors
- **Edit again** — put the cursor in a table, plot, code box, image, list or formula and click the pencil to change it in the window that made it
- **Titles** — turn a line into a section or subsection, and back, with one button
- **Lists and links** — eight kinds of list in a window, with checkboxes to tick, and links with your own text and color
- **Text style** — bold, italic, underline, fonts, sizes, text color and highlight
- **Symbol picker** — Greek letters, operators, relations, arrows and sets
- **Formula editor and viewer** — offline KaTeX preview, also when you hover over a formula
- **Images** — copied into `figures/`, as large as you say in percent, and exactly where your cursor is
- **Packages load themselves** — a missing `\usepackage` line is added to your document automatically

**Compile and read**

- **One-click compile** — press `Ctrl+Enter` or click Compile, with a live log; BibTeX and Biber run when needed
- **Several documents in one project** — Compile builds the one you are working on, also from one of its chapters
- **Missing packages** — with MiKTeX, AKTeX offers to download the LaTeX packages that are not there yet, and never without your click
- **Automatic compiler detection** — finds TeX Live or MiKTeX, or choose `pdflatex.exe` yourself in Settings, with links to get one when there is none
- **High-resolution PDF viewer** — crisp rendering, selectable text, fit width / fit page, a Download button, and zoom by buttons, `Ctrl + wheel`, pinch or keyboard
- **Visual mode** — titles, styled text, formulas, pictures, tables and plots look real while you write; the LaTeX stays as it is
- **Templates** — start a project as an article, a report, a CV, slides or a letter
- **Errors in plain words** — what went wrong and how to fix it, with LaTeX's own message under it; a click opens the right line
- **Two-click SyncTeX** — select code and press **To PDF** to jump and highlight; click the PDF once and press **To code** (or double-click) to jump back

**And also**

- **ZIP import / export** — Overleaf-compatible, without the history of Git
- **Resizable panes**
- **Style** — AKTeX (dark, inspired by the logo), Midnight or the light Daylight, and window buttons like Mac or like Windows, chosen in Settings
- **About AKTeX** — version, details for a bug report, and all licenses, in Settings

---

## Installing

Run `AKTeX-<version>-x64.exe` and follow the steps. You also need a local LaTeX
distribution: [TeX Live](https://tug.org/texlive/) or [MiKTeX](https://miktex.org).

The installer is not signed yet, so Windows SmartScreen may warn you. Choose
**More info**, then **Run anyway**, if you got the file from this repository.

---

## Getting Started for Developers

### Prerequisites

- **Node.js** v18 or later
- **npm** v9 or later
- A local LaTeX distribution: [MiKTeX](https://miktex.org) or [TeX Live](https://tug.org/texlive/)

### Install & Run

```bash
# Clone the repository
git clone https://github.com/OussamaAKHAIL/aktex.git
cd aktex

# Install dependencies
npm install

# Start in development mode
npm run dev

# Or launch the built app without watchers
npm start
```

`npm run dev` uses `scripts/start-electron.cjs`, which clears the
`ELECTRON_RUN_AS_NODE` environment variable before launching Electron. Some
terminals set that variable globally, which otherwise makes `electron .` run as
a Node script and no window appears. `npm run dev` also stops the watchers when
the app window closes.

### Build

```bash
# Compile TypeScript
npm run build

# Package as a Windows .exe installer
npm run dist
```

The packaged installer is written to `release/AKTeX-<version>-x64.exe`. The build
also collects the license texts shown in Settings, from `package-lock.json`.

### Installer troubleshooting

The NSIS installer force-closes a running AKTeX copy before upgrading and clears
read-only attributes on the previous uninstaller files. This prevents the
typical “Error opening file for writing … uninstallerIcon.ico” and “AKTeX
cannot be closed” failures. If Windows still reports a locked file:

1. Close AKTeX from Task Manager (`AKTeX.exe`).
2. Re-run the installer.
3. The installer now runs per-machine (UAC prompt) and installs to
   `Program Files\AKTeX`, avoiding per-user AppData ACL/lock problems. If you
   still see a locked-file error, choose another directory on the installer's
   directory page.

---

## Keyboard Shortcuts

| Action | Shortcut |
|---|---|
| Compile | `Ctrl + Enter` |
| Save | `Ctrl + S` |
| Find | `Ctrl + F` |
| Visual mode on / off | `Ctrl + Alt + V` |
| PDF zoom in / out / reset | `Ctrl + +` / `Ctrl + -` / `Ctrl + 0` |
| Code → PDF sync | `Ctrl + Alt + J` |
| PDF → code sync | `Ctrl + Alt + K` |

---

## Project Structure

```
aktex/
├── src/
│   ├── main/               # Electron main process (Node.js)
│   │   ├── index.ts        # App entry & window creation
│   │   ├── compiler.ts     # Compiler detection & pdflatex / biber runner
│   │   ├── settings.ts     # Chosen compiler and project list
│   │   └── synctex.ts      # SyncTeX bidirectional sync
│   ├── renderer/           # Renderer process (browser context)
│   │   ├── index.html      # Shell, theme, splash and dialogs
│   │   ├── editor/         # CodeMirror 6 setup, LaTeX support, formulas, packages
│   │   ├── pdf/            # pdf.js viewer (zoom, lazy render, highlights)
│   │   └── ui/             # Homepage, project tree, outline, generators, Settings
│   └── preload/
│       └── preload.ts      # Secure contextBridge IPC layer
├── assets/                 # App icons, logos, supplied icon sprite, pictures of this README
├── scripts/                # Renderer build + Electron smoke test
├── electron-builder.yml
├── package.json
└── tsconfig.json
```

---

## CI / CD

Every push to `main` and every `v*` tag triggers a GitHub Actions workflow that builds and packages the Windows `.exe` installer. Pushes upload the installer as a workflow artifact; tag builds also attach it to the GitHub Release. The workflow runs `npm ci`, `npm run build`, `npm run package:win`, verifies the installer exists, and publishes with `contents: write` permission.

---

## Roadmap

- [x] Electron shell + secure IPC preload bridge
- [x] CodeMirror 6 editor with LaTeX autocomplete
- [x] Compiler detection (MiKTeX / TeX Live)
- [x] Async compile flow with live log streaming
- [x] pdf.js PDF viewer (binary IPC buffer loading)
- [x] Crisp, zoomable PDF viewer (buttons, Ctrl+wheel, pinch, fit width/page)
- [x] Two-click SyncTeX with PDF selection highlighting
- [x] Resizable panes, visual code wrapping, outline widget
- [x] Formula editor/viewer (KaTeX) and image inserter
- [x] Collapsible log terminal and supplied icon set
- [x] Launch splash with fade-in
- [x] Project file tree (create / rename / delete)
- [x] ZIP import / export (Overleaf-compatible)
- [x] End-to-end smoke test suite
- [x] Reliable `npm run dev` launch (clears `ELECTRON_RUN_AS_NODE`)
- [x] Installer force-closes running copies and recovers locked uninstaller files
- [x] Homepage, new projects, folders in the project tree
- [x] Settings: LaTeX, Git and your name in versions, style and About AKTeX
- [x] Table, plot and code box generators, symbol picker, styles and colors
- [x] LaTeX packages added automatically
- [x] Several documents per project, other file formats, editing inserted blocks
- [x] Visual mode, templates, live plots, errors in plain words, downloads of missing MiKTeX packages
- [x] Version control on your PC: saved versions, comparing, history
- [ ] Branches and GitHub in version control
- [ ] Reference insertion, more settings (font size)
- [ ] Code signing for Windows distribution

---

## Known Limitations

- Text typed in the last half second before closing AKTeX may not be saved. Press `Ctrl + S` first.
- Windows x64 only, and compiling uses `pdflatex`.

Found something else? Use **Report a problem** in Settings, under About AKTeX, or open an
[issue](https://github.com/OussamaAKHAIL/aktex/issues/new).

---

## Contributors

| | Name | Role |
|---|---|---|
| <img src="https://github.com/OussamaAKHAIL.png" width="60"/> | [Oussama AK-HAIL](https://github.com/OussamaAKHAIL) | Creator & Lead Developer |

---

## License

MIT © [Oussama AKHAIL](https://github.com/OussamaAKHAIL)
