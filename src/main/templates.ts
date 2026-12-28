// AKTeX — the first document of a new project, by the name of its template (ui/templates.ts).
// Each compiles without errors, which the smoke test checks. Only packages of a new MiKTeX, which
// has no geometry and only parts of hyperref: AKTeX does not let it download any. Slides need beamer.

const raw = (strings: TemplateStringsArray): string => strings.raw[0].slice(1); // without the first line end

export const TEMPLATES: Record<string, string> = {
  // Has a heading because LaTeX makes no PDF from an empty document.
  empty: raw`
\documentclass{article}

\begin{document}

\section{Introduction}

\end{document}
`,
  article: raw`
\documentclass[a4paper, 11pt]{article}
\usepackage{amsmath}

% A line that starts with % is a note. It is not printed.
\title{The Title of the Article}
\author{Your Name}
\date{\today}

\begin{document}

\maketitle

\begin{abstract}
  Say in a few sentences what the article is about and what you found.
\end{abstract}

\section{Introduction}
\label{sec:introduction}

Write your text here. An empty line starts a new paragraph.

Words can be \textbf{bold} or \emph{emphasized}.

\section{Method}

A list:
\begin{itemize}
  \item the first point;
  \item the second point.
\end{itemize}

A formula with a number:
\begin{equation}
  \label{eq:energy}
  E = mc^2
\end{equation}

\section{Results}

Equation~\ref{eq:energy} is in the section before this one. Table~\ref{tab:results} shows some numbers.

\begin{table}[ht]
  \centering
  \caption{Some results}
  \label{tab:results}
  \medskip
  \begin{tabular}{|l|c|}
    \hline
    \textbf{Name} & \textbf{Value} \\ \hline
    First & 10 \\ \hline
    Second & 20 \\ \hline
  \end{tabular}
\end{table}

\section{Conclusion}

Come back to the question of Section~\ref{sec:introduction} and answer it.

\end{document}
`,
  report: raw`
\documentclass[a4paper, 11pt]{report}
\usepackage{amsmath}

% A line that starts with % is a note. It is not printed.
\title{The Title of the Report}
\author{Your Name}
\date{\today}

\begin{document}

\maketitle

% The list of contents is made from the chapters and sections below.
\tableofcontents

\chapter{Introduction}
\label{ch:introduction}

Write your text here. An empty line starts a new paragraph.

\section{Background}

What does the reader need to know first?

\section{Goal}

What question does this report answer?

\chapter{Work}

\section{Method}

Say what you did, step by step:
\begin{enumerate}
  \item the first step;
  \item the second step.
\end{enumerate}

\section{Results}

Show what you found.

\chapter{Conclusion}

Answer the question of Chapter~\ref{ch:introduction}.

\appendix

\chapter{More Details}

Put here what is too long for the chapters.

\end{document}
`,
  cv: raw`
\documentclass[a4paper, 11pt]{article}

% The page: 2 cm of white on every side.
\setlength{\textwidth}{17cm}
\setlength{\textheight}{25.7cm}
\setlength{\oddsidemargin}{-0.54cm}
\setlength{\topmargin}{-0.54cm}
\setlength{\headheight}{0pt}
\setlength{\headsep}{0pt}
\pagestyle{empty} % no page numbers
\setlength{\parindent}{0pt}
\setlength{\parskip}{4pt}

% One entry: what, when, where.
\newcommand{\entry}[3]{\textbf{#1} \hfill #2 \\ \emph{#3}\par}

\begin{document}

% To print one of the signs _ & % # $, write \_ \& \% \# \$.
\begin{center}
  {\Huge\bfseries Your Name\par}

  \medskip
  Your City \quad\textbar\quad 01 23 45 67 89 \quad\textbar\quad you@example.com
\end{center}

% A title without a number, and a line under it.
\section*{Profile}
\hrule\nobreak\medskip

Say in two or three lines who you are and what you are looking for.

\section*{Experience}
\hrule\nobreak\medskip

\entry{Your Job}{2024 -- today}{Company, City}
\begin{itemize}
  \item What you did, and what came of it.
  \item Another thing you are proud of.
\end{itemize}

\entry{Your Job Before}{2022 -- 2024}{Company, City}
\begin{itemize}
  \item What you did, and what came of it.
\end{itemize}

\section*{Education}
\hrule\nobreak\medskip

\entry{Your Degree}{2019 -- 2022}{School, City}

\section*{Skills}
\hrule\nobreak\medskip

\textbf{Languages:} English, French

\textbf{Computer:} Excel, \LaTeX

\end{document}
`,
  slides: raw`
\documentclass{beamer}
\usetheme{Madrid} % the look of the slides; try Berlin or Boadilla too

\title{The Title of the Talk}
\author{Your Name}
\date{\today}

\begin{document}

\begin{frame}
  \titlepage
\end{frame}

% Each frame is one slide.
\begin{frame}{What This Talk Is About}
  \begin{itemize}
    \item The first point
    \item The second point
    \item The third point
  \end{itemize}
\end{frame}

\begin{frame}{Two Columns}
  \begin{columns}
    \begin{column}{0.45\textwidth}
      Text on the left.
    \end{column}
    \begin{column}{0.45\textwidth}
      \begin{block}{Remember}
        Something important on the right.
      \end{block}
    \end{column}
  \end{columns}
\end{frame}

\begin{frame}{A Formula}
  \[
    a^2 + b^2 = c^2
  \]
\end{frame}

\begin{frame}{Thank You}
  \centering
  Questions?
\end{frame}

\end{document}
`,
  letter: raw`
\documentclass[a4paper, 11pt]{letter}

% You. Two backslashes start a new line.
\address{Your Name \\ 1 Your Street \\ 12345 Your City}
\signature{Your Name}
\date{\today}

\begin{document}

% The person you write to.
\begin{letter}{Their Name \\ 2 Their Street \\ 67890 Their City}

\opening{Dear Sir or Madam,}

Say in the first sentence why you write.

An empty line starts a new paragraph. Give the details here.

\closing{Yours faithfully,}

\end{letter}

\end{document}
`,
};
