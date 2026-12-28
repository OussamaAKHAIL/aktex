// AKTeX — the renderer's deliberately small, typed IPC surface.
import { contextBridge, ipcRenderer } from 'electron';
import type { Author, ChangedFile, GitInfo, Version, VersionAuthor, VersionStatus } from '../main/git';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
}

export interface ProjectPayload {
  path: string;
  files: FileNode[];
  mainFile: string | null;
}

export interface Look {
  style: string | null;
  windowButtons: string | null;
}

export interface CompilerStatus {
  available: boolean;
  label: string;
  name: string | null;
  directory: string | null;
  chosen: string | null;
  warning: string | null;
  isMiktex: boolean;
}

export interface MissingPackages {
  packages: string[];
  uses: string[];
  megabytes: number;
}

export interface FoundPackage {
  file: string;
  name: string;
  title: string;
}

export interface KnownProject {
  path: string;
  opened: number;
}

export interface AboutDetails {
  version: string;
  windows: string;
  compiler: string;
}

export type CreateResult = { path: string } | { error: string };
export type OpenedFile = { text: string; isUtf8: boolean } | { error: string };
export type Problem = { error: string };

export interface ImagePickResult {
  path: string;
  name: string;
}

export interface ImageImportResult {
  absolutePath: string;
  relativePath: string;
}

export type LogType = 'info' | 'error' | 'warning';

contextBridge.exposeInMainWorld('aktext', {
  compile: (mainFile: string, canDownload = false): void => ipcRenderer.send('compile:start', { mainFile, canDownload }),
  stopCompile: (): void => ipcRenderer.send('compile:stop'),
  onCompileLog: (callback: (line: string, type: LogType, run?: number) => void): void => {
    ipcRenderer.on('compile:log', (_event, data: { line: string; type: LogType; run?: number }) => callback(data.line, data.type, data.run));
  },
  onCompileDone: (callback: (pdfPath: string | null, success: boolean) => void): void => {
    ipcRenderer.on('compile:done', (_event, data: { pdfPath: string | null; success: boolean }) => callback(data.pdfPath, data.success));
  },
  onCompilerStatus: (callback: (status: CompilerStatus) => void): void => {
    ipcRenderer.on('compiler:status', (_event, status: CompilerStatus) => callback(status));
  },
  getCompilerStatus: (): Promise<CompilerStatus> => ipcRenderer.invoke('compiler:status-get'),
  chooseCompiler: (): Promise<string | null> => ipcRenderer.invoke('compiler:choose'),
  detectCompiler: (): Promise<void> => ipcRenderer.invoke('compiler:detect'),
  findMissingPackages: (): Promise<MissingPackages | null> => ipcRenderer.invoke('packages:missing'),
  findPackages: (files: string[]): Promise<FoundPackage[] | null> => ipcRenderer.invoke('packages:find', files),
  downloadPackages: (names: string[]): Promise<string | null> => ipcRenderer.invoke('packages:download', names),
  stopDownload: (): void => ipcRenderer.send('packages:stop'),
  updateMiktex: (): void => ipcRenderer.send('packages:update'),
  /** Returns what ends it. */
  onDownloadProgress: (callback: (name: string, done: number) => void): (() => void) => {
    const listener = (_event: unknown, data: { name: string; done: number }): void => callback(data.name, data.done);
    ipcRenderer.on('packages:progress', listener);
    return () => { ipcRenderer.removeListener('packages:progress', listener); };
  },
  syncToPdf: (pdfPath: string, file: string, startLine: number, startCh: number, endLine: number, endCh: number): void =>
    ipcRenderer.send('synctex:toPdf', { pdfPath, file, startLine, startCh, endLine, endCh }),
  syncToEditor: (pdfPath: string, page: number, x: number, y: number): void =>
    ipcRenderer.send('synctex:toEditor', { pdfPath, page, x, y }),
  onSyncToEditor: (callback: (file: string, line: number) => void): void => {
    ipcRenderer.on('synctex:toEditor', (_event, data: { file: string; line: number }) => callback(data.file, data.line));
  },
  onProblem: (callback: (message: string) => void): void => {
    ipcRenderer.on('app:problem', (_event, message: string) => callback(message));
  },
  onSyncTexFailed: (callback: (message: string) => void): void => {
    ipcRenderer.on('synctex:failed', (_event, data: { message: string }) => callback(data.message));
  },
  onPdfPosition: (callback: (position: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    boxes: Array<{ page: number; x: number; y: number; width: number; height: number }>;
  }) => void): void => {
    ipcRenderer.on('synctex:pdfPosition', (_event, data: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
      boxes: Array<{ page: number; x: number; y: number; width: number; height: number }>;
    }) => callback(data));
  },
  openProject: (directory?: string): Promise<ProjectPayload | null> => ipcRenderer.invoke('project:open', directory),
  createProject: (name: string, template: string): Promise<CreateResult | null> => ipcRenderer.invoke('project:create', { name, template }),
  listProjects: (): Promise<KnownProject[]> => ipcRenderer.invoke('projects:list'),
  removeProject: (directory: string): Promise<KnownProject[]> => ipcRenderer.invoke('projects:remove', directory),
  refreshProject: (): Promise<ProjectPayload | null> => ipcRenderer.invoke('project:refresh'),
  getInitialProject: (): Promise<ProjectPayload | null> => ipcRenderer.invoke('project:current'),
  openFile: (filePath: string): Promise<OpenedFile> => ipcRenderer.invoke('file:open', filePath),
  readFile: (filePath: string): Promise<string> => ipcRenderer.invoke('file:read', filePath),
  readBinaryFile: (filePath: string): Promise<Uint8Array> => ipcRenderer.invoke('file:read-binary', filePath),
  saveFile: (filePath: string, content: string, known: string): Promise<string | null> =>
    ipcRenderer.invoke('file:save', { path: filePath, content, known }),
  createFile: (directory: string, name: string): Promise<CreateResult> => ipcRenderer.invoke('file:create', { directory, name }),
  createFolder: (directory: string, name: string): Promise<CreateResult> => ipcRenderer.invoke('folder:create', { directory, name }),
  renameFile: (filePath: string, name: string): Promise<CreateResult> => ipcRenderer.invoke('file:rename', { path: filePath, name }),
  deleteFile: (filePath: string): Promise<boolean> => ipcRenderer.invoke('file:delete', filePath),
  savePdf: (name: string, bytes: Uint8Array): Promise<string | null> => ipcRenderer.invoke('pdf:save', { name, bytes }),
  pickImage: (): Promise<ImagePickResult | null> => ipcRenderer.invoke('image:pick'),
  importImage: (sourcePath: string, projectPath: string | null, documentFolder: string | null): Promise<ImageImportResult | null> =>
    ipcRenderer.invoke('image:import', { sourcePath, projectPath, documentFolder }),
  exportZip: (): Promise<boolean> => ipcRenderer.invoke('project:export-zip'),
  importZip: (): Promise<ProjectPayload | null> => ipcRenderer.invoke('project:import-zip'),
  versionStatus: (): Promise<VersionStatus | Problem> => ipcRenderer.invoke('versions:status'),
  startVersions: (pdfs: string[]): Promise<Problem | null> => ipcRenderer.invoke('versions:start', pdfs),
  trustVersions: (): Promise<Problem | null> => ipcRenderer.invoke('versions:trust'),
  getVersionAuthor: (): Promise<VersionAuthor> => ipcRenderer.invoke('versions:author'),
  setVersionAuthor: (author: Author, isForProject: boolean): Promise<string | null> => ipcRenderer.invoke('versions:author-set', { author, isForProject }),
  gitInfo: (): Promise<GitInfo> => ipcRenderer.invoke('git:info'),
  chooseGit: (): Promise<string | null> => ipcRenderer.invoke('git:choose'),
  detectGit: (): Promise<void> => ipcRenderer.invoke('git:detect'),
  saveVersion: (files: string[], message: string): Promise<Problem | null> => ipcRenderer.invoke('versions:save', { files, message }),
  checkDeletion: (id: string): Promise<Problem | null> => ipcRenderer.invoke('versions:check-delete', id),
  deleteVersion: (id: string): Promise<Problem | null> => ipcRenderer.invoke('versions:delete', id),
  listVersions: (skip: number): Promise<Version[] | Problem> => ipcRenderer.invoke('versions:list', skip),
  versionFiles: (id: string): Promise<ChangedFile[] | Problem> => ipcRenderer.invoke('versions:files', id),
  readVersion: (file: string, version: string | null): Promise<OpenedFile | null> => ipcRenderer.invoke('versions:read', { file, version }),
  restoreVersion: (file: string, version: string): Promise<CreateResult | null> => ipcRenderer.invoke('versions:restore', { file, version }),
  openGitSite: (): void => ipcRenderer.send('versions:site'),
  getLook: (): Look & { isMaximized: boolean } => ipcRenderer.sendSync('look:get') as Look & { isMaximized: boolean },
  setLook: (change: Partial<Look>): Promise<void> => ipcRenderer.invoke('look:set', change),
  openCompilerSite: (name: 'miktex' | 'texlive'): void => ipcRenderer.send('compiler:site', name),
  aboutDetails: (): Promise<AboutDetails> => ipcRenderer.invoke('about:details'),
  readLicense: (name: 'aktex' | 'packages'): Promise<string> => ipcRenderer.invoke('about:license', name),
  reportProblem: (): Promise<void> => ipcRenderer.invoke('about:report'),
  closeWindow: (): void => ipcRenderer.send('window:close'),
  minimizeWindow: (): void => ipcRenderer.send('window:minimize'),
  maximizeWindow: (): void => ipcRenderer.send('window:maximize'),
  onMaximized: (callback: (isMaximized: boolean) => void): void => {
    ipcRenderer.on('window:maximized', (_event, isMaximized: boolean) => callback(isMaximized));
  },
});
