// Claude-style rewind for Pi.
// Double Escape opens Pi's native conversation tree. Selecting a user prompt can
// restore both the conversation position and the matching workspace snapshot.

import { getAgentDir, type ExtensionAPI, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { copyFile, cp, lstat, mkdir, readFile, readdir, readlink, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const EXTENSION_ID = "claude-rewind";
const FORMAT_VERSION = 2;
const MAX_CHECKPOINTS = 100;
const GIT_TIMEOUT_MS = 120_000;

type Locale = "en" | "zh";

interface Messages {
  invalidSnapshotPath: string;
  outsideWorkspace: (path: string) => string;
  linkedPaths: (shown: string, remaining: number) => string;
  initializationFailed: (error: string) => string;
  checkpointFailed: (error: string) => string;
  userMessageMissing: string;
  checkpointBindingFailed: (error: string) => string;
  missingCheckpointTitle: string;
  switchConversationOnly: string;
  cancel: string;
  summaryUnsupported: string;
  selectedTask: string;
  restoreTitle: (title: string) => string;
  restoreBoth: string;
  restoreCodeOnly: string;
  restoredChanges: (count: number) => string;
  restoreFailed: (error: string) => string;
  snapshotsUnavailable: string;
  homeWorkspaceSnapshotsOff: string;
  snapshotTooLarge: (files: number, megabytes: number) => string;
  statusDescription: string;
  notReady: string;
  undoAvailable: string;
  undoUnavailable: string;
  status: (count: number, maximum: number, undo: string) => string;
  redoDescription: string;
  nothingToUndo: string;
  undoSucceeded: string;
  undoFailed: (error: string) => string;
}

const MESSAGES: Record<Locale, Messages> = {
  en: {
    invalidSnapshotPath: "The snapshot contains an invalid path",
    outsideWorkspace: (path) => `Refusing to restore a path outside the workspace: ${path}`,
    linkedPaths: (shown, remaining) =>
      `Restore cancelled to prevent writing through symbolic or hard links: ${shown}${remaining > 0 ? ` and ${remaining} more path${remaining === 1 ? "" : "s"}` : ""}`,
    initializationFailed: (error) => `Rewind initialization failed: ${error}`,
    checkpointFailed: (error) => `Failed to create a restore point: ${error}`,
    userMessageMissing: "Pi has not persisted the current user message",
    checkpointBindingFailed: (error) => `Failed to bind the restore point: ${error}`,
    missingCheckpointTitle: "This task predates Rewind and has no matching workspace state",
    switchConversationOnly: "Switch conversation only (keep workspace unchanged)",
    cancel: "Cancel",
    summaryUnsupported: "Synchronized workspace and conversation restore does not support branch summaries. Select the task again without a summary.",
    selectedTask: "selected task",
    restoreTitle: (title) => `Restore to before “${title}” was executed`,
    restoreBoth: "Restore workspace and conversation (recommended)",
    restoreCodeOnly: "Restore workspace only (keep conversation unchanged)",
    restoredChanges: (count) => `Restored ${count} file change${count === 1 ? "" : "s"}`,
    restoreFailed: (error) => `Workspace restore failed; conversation was not changed: ${error}`,
    snapshotsUnavailable:
      "Workspace snapshots are unavailable — restart TerAI. If this keeps happening, make sure TerAI can write to your user profile folder.",
    homeWorkspaceSnapshotsOff:
      "Rewind can't snapshot your home folder — choose a project folder as the workspace to enable file restore.",
    snapshotTooLarge: (files, megabytes) =>
      `Workspace is too large for Rewind snapshots (limit: ${files.toLocaleString()} files / ${megabytes} MB). Choose a smaller project folder.`,
    statusDescription: "Show Rewind restore points and latest restore status",
    notReady: "Rewind is not ready",
    undoAvailable: "available",
    undoUnavailable: "none",
    status: (count, maximum, undo) =>
      `Historical restore points: ${count}/${maximum}; undo latest restore: ${undo}. A restore point is a user task with workspace state, not a restore count.`,
    redoDescription: "Undo the most recent workspace and conversation restore",
    nothingToUndo: "There is no restore operation to undo",
    undoSucceeded: "Undid the latest restore; workspace and conversation are back to their previous state",
    undoFailed: (error) => `Failed to undo the restore: ${error}`,
  },
  zh: {
    invalidSnapshotPath: "快照包含无效路径",
    outsideWorkspace: (path) => `拒绝恢复工作区外的路径：${path}`,
    linkedPaths: (shown, remaining) =>
      `为避免写穿链接，已取消恢复：${shown}${remaining > 0 ? ` 等 ${remaining + 5} 个路径` : ""}`,
    initializationFailed: (error) => `Rewind 初始化失败：${error}`,
    checkpointFailed: (error) => `创建恢复点失败：${error}`,
    userMessageMissing: "Pi 尚未保存当前用户消息",
    checkpointBindingFailed: (error) => `绑定恢复点失败：${error}`,
    missingCheckpointTitle: "该任务发生在 Rewind 启用前，没有对应的代码状态",
    switchConversationOnly: "仅切换对话（代码保持不变）",
    cancel: "取消",
    summaryUnsupported: "同步恢复代码和对话时不支持分支摘要；请重新选择并选择“不生成摘要”",
    selectedTask: "所选任务",
    restoreTitle: (title) => `恢复到执行「${title}」之前`,
    restoreBoth: "恢复代码和对话（推荐）",
    restoreCodeOnly: "仅恢复代码（对话保持不变）",
    restoredChanges: (count) => `已恢复 ${count} 个文件变更`,
    restoreFailed: (error) => `代码恢复失败，对话未切换：${error}`,
    snapshotsUnavailable: "工作区快照不可用——请重启 TerAI；如果仍然失败，请确认 TerAI 可以写入你的用户配置文件夹。",
    homeWorkspaceSnapshotsOff:
      "Rewind 无法为用户主文件夹创建快照——请选择项目文件夹作为工作区以启用文件恢复。",
    snapshotTooLarge: (files, megabytes) =>
      `工作区过大，无法创建 Rewind 快照（上限：${files} 个文件 / ${megabytes} MB）。请选择较小的项目文件夹。`,
    statusDescription: "查看 Rewind 历史恢复点和最近恢复状态",
    notReady: "Rewind 尚未就绪",
    undoAvailable: "可撤销",
    undoUnavailable: "无",
    status: (count, maximum, undo) =>
      `历史恢复点：${count}/${maximum}；最近一次恢复：${undo}。恢复点表示拥有代码状态的用户任务数，不是回退次数。`,
    redoDescription: "撤销最近一次代码和对话恢复",
    nothingToUndo: "没有可撤销的恢复操作",
    undoSucceeded: "已撤销最近一次恢复，代码和对话已回到操作前",
    undoFailed: (error) => `撤销恢复失败：${error}`,
  },
};

function localeFromValue(value: string | undefined): Locale | undefined {
  if (!value) return undefined;
  const normalized = value.trim().replace(/_/g, "-").toLowerCase();
  if (/^(zh)(-|$)/.test(normalized)) return "zh";
  if (/^(en)(-|$)/.test(normalized)) return "en";
  return undefined;
}

function macOSLocale(): Locale | undefined {
  if (process.platform !== "darwin") return undefined;
  try {
    const languages = execFileSync("defaults", ["read", "-g", "AppleLanguages"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const first = languages.match(/["']?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*)["']?/);
    const locale = localeFromValue(first?.[1]);
    if (locale) return locale;
  } catch {
    // Fall through to AppleLocale and standard locale environment variables.
  }
  try {
    return localeFromValue(execFileSync("defaults", ["read", "-g", "AppleLocale"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }));
  } catch {
    return undefined;
  }
}

export function detectLocale(): Locale {
  const override = localeFromValue(process.env.PI_CLAUDE_REWIND_LOCALE);
  if (override) return override;
  const system = macOSLocale();
  if (system) return system;
  for (const value of [
    process.env.LC_ALL,
    process.env.LC_MESSAGES,
    process.env.LANGUAGE?.split(":")[0],
    process.env.LANG,
    Intl.DateTimeFormat().resolvedOptions().locale,
  ]) {
    const locale = localeFromValue(value);
    if (locale) return locale;
  }
  return "en";
}

interface Checkpoint {
  entryId: string;
  commit: string;
  prompt: string;
  createdAt: string;
}

interface RedoPoint {
  commit: string;
  conversationLeafId: string | null;
  createdAt: string;
}

interface Manifest {
  version: number;
  sessionId: string;
  cwd: string;
  checkpoints: Record<string, Checkpoint>;
  order: string[];
  redo?: RedoPoint;
}

interface PendingSnapshot {
  commit: string;
  prompt: string;
  createdAt: string;
}

interface RuntimeState {
  cwd?: string;
  sessionId?: string;
  stateDir?: string;
  gitDir?: string;
  manifest?: Manifest;
  pending?: PendingSnapshot;
  ready: boolean;
  snapshotDisabled?: string;
  suppressTreeRestore: boolean;
  operation: Promise<void>;
}

interface GitResult {
  stdout: string;
  stderr: string;
}

const LOCAL_STORE_VERSION = 1;
const MAX_SNAPSHOT_FILES = 20_000;
const MAX_SNAPSHOT_BYTES = 512 * 1024 * 1024;
const MAX_SNAPSHOT_MEGABYTES = MAX_SNAPSHOT_BYTES / (1024 * 1024);
const LOCAL_EXCLUDED_DIR_NAMES = new Set([
  ".git",
  ".jj",
  ".svn",
  ".hg",
  ".pi",
  "AppData",
  "node_modules",
  "DerivedData",
  ".build",
  "Pods",
  "xcuserdata",
]);

interface LocalFileEntry {
  type: "file";
  hash: string;
  size: number;
}

interface LocalLinkEntry {
  type: "link";
  target: string;
}

type LocalEntry = LocalFileEntry | LocalLinkEntry;

interface LocalSnapshot {
  version: 1;
  entries: Record<string, LocalEntry>;
}

const COMMIT_HASH_RE = /^[0-9a-f]{40,64}$/i;

function isCommitHash(value: unknown): value is string {
  return typeof value === "string" && COMMIT_HASH_RE.test(value);
}

function safeId(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, "_");
  if (!cleaned || cleaned === "." || cleaned === "..") return "_";
  return cleaned.replace(/^\.+/, "_");
}

function defaultManifest(sessionId: string, cwd: string): Manifest {
  return {
    version: FORMAT_VERSION,
    sessionId,
    cwd,
    checkpoints: {},
    order: [],
  };
}

async function git(
  gitDir: string,
  workTree: string,
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {},
): Promise<GitResult> {
  // Keep shadow snapshots byte-faithful and independent of the user's global
  // Git settings (core.autocrlf, global excludes/attributes, smudge filters).
  const isolatedArgs = [
    "-c",
    "core.autocrlf=false",
    "-c",
    "core.safecrlf=false",
    "-c",
    "core.excludesFile=",
    "-c",
    "core.attributesFile=",
    // Windows hardlinks can otherwise fail with "short read while indexing"
    // when one link was rewritten after a previous snapshot.
    "-c",
    "core.checkStat=minimal",
    ...args,
  ];
  const { stdout, stderr } = await execFileAsync("git", isolatedArgs, {
    cwd: workTree,
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      GIT_DIR: gitDir,
      GIT_WORK_TREE: workTree,
      GIT_AUTHOR_NAME: "Pi Rewind",
      GIT_AUTHOR_EMAIL: "pi-rewind@localhost",
      GIT_COMMITTER_NAME: "Pi Rewind",
      GIT_COMMITTER_EMAIL: "pi-rewind@localhost",
      ...extraEnv,
    },
    encoding: "utf8",
  });
  return { stdout, stderr };
}

/* ------------------------------------------------------------------ */
/* Built-in snapshot store (used when Git is not installed)            */
/* ------------------------------------------------------------------ */

function localDir(gitDir: string): string {
  return `${gitDir}.local`;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function isLocalStore(gitDir: string): Promise<boolean> {
  try {
    const marker = JSON.parse(await readFile(join(localDir(gitDir), "store.json"), "utf8"));
    return marker?.version === LOCAL_STORE_VERSION;
  } catch {
    return false;
  }
}

function localExcluded(relPath: string, isDir: boolean): boolean {
  const parts = relPath.split("/");
  const name = parts[parts.length - 1];
  if (parts.some((part) => LOCAL_EXCLUDED_DIR_NAMES.has(part))) return true;
  if (isDir && parts.length >= 2 && parts[parts.length - 2] === "Carthage" && name === "Build") return true;
  if (!isDir && (name === ".DS_Store" || name.endsWith(".xcuserstate"))) return true;
  return false;
}

function snapshotUnavailable(message: string): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = "TERAI_SNAPSHOT_UNAVAILABLE";
  return error;
}

function samePath(a: string, b: string): boolean {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isHomeOrRootFolder(workTree: string): boolean {
  const resolved = resolve(workTree);
  const home = resolve(homedir());
  return samePath(resolved, home) || dirname(resolved) === resolved;
}

/**
 * Refuse to snapshot enormous workspaces (most notably a user's home folder,
 * which is TerAI's default workspace on a fresh install). Without this guard a
 * single prompt would try to hash/copy gigabytes before pi can respond.
 */
async function assertWorkspaceWithinSnapshotLimits(workTree: string): Promise<void> {
  const messages = MESSAGES[detectLocale()];
  if (isHomeOrRootFolder(workTree)) {
    throw snapshotUnavailable(messages.homeWorkspaceSnapshotsOff);
  }
  const tooLarge = () => snapshotUnavailable(messages.snapshotTooLarge(MAX_SNAPSHOT_FILES, MAX_SNAPSHOT_MEGABYTES));
  let files = 0;
  let bytes = 0;
  const walk = async (absDir: string, relDir: string): Promise<void> => {
    const names = await readdir(absDir);
    for (const name of names) {
      const abs = join(absDir, name);
      const rel = relDir ? `${relDir}/${name}` : name;
      const info = await lstat(abs);
      if (localExcluded(rel, !info.isFile())) continue;
      if (info.isSymbolicLink()) {
        files++;
        if (files > MAX_SNAPSHOT_FILES) throw tooLarge();
        continue;
      }
      if (info.isDirectory()) {
        await walk(abs, rel);
        continue;
      }
      if (!info.isFile()) continue;
      files++;
      bytes += info.size;
      if (files > MAX_SNAPSHOT_FILES || bytes > MAX_SNAPSHOT_BYTES) throw tooLarge();
    }
  };
  await walk(workTree, "");
}

function localRefFileName(refName: string): string {
  return Buffer.from(refName, "utf8").toString("hex");
}

async function writeFileAtomic(path: string, data: string | Buffer): Promise<void> {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await writeFile(tmp, data);
  try {
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

async function initializeLocalStore(gitDir: string): Promise<void> {
  const dir = localDir(gitDir);
  await mkdir(join(dir, "blobs"), { recursive: true });
  await mkdir(join(dir, "snapshots"), { recursive: true });
  await mkdir(join(dir, "refs"), { recursive: true });
  const marker = join(dir, "store.json");
  if (!(await fileExists(marker))) {
    await writeFileAtomic(marker, `${JSON.stringify({ version: LOCAL_STORE_VERSION })}\n`);
  }
}

async function createLocalWorkspaceSnapshot(
  gitDir: string,
  workTree: string,
  refName: string,
): Promise<string> {
  const dir = localDir(gitDir);
  const blobsDir = join(dir, "blobs");
  const snapshotsDir = join(dir, "snapshots");
  await mkdir(blobsDir, { recursive: true });
  await mkdir(snapshotsDir, { recursive: true });
  const entries: Record<string, LocalEntry> = {};

  const walk = async (absDir: string, relDir: string): Promise<void> => {
    const names = await readdir(absDir);
    names.sort();
    for (const name of names) {
      const abs = join(absDir, name);
      const rel = relDir ? `${relDir}/${name}` : name;
      const info = await lstat(abs);
      if (localExcluded(rel, !info.isFile())) continue;
      if (info.isSymbolicLink()) {
        entries[rel] = { type: "link", target: await readlink(abs) };
        continue;
      }
      if (info.isDirectory()) {
        await walk(abs, rel);
        continue;
      }
      if (!info.isFile()) continue;
      const content = await readFile(abs);
      const hash = createHash("sha256").update(content).digest("hex");
      const blobPath = join(blobsDir, hash);
      if (!(await fileExists(blobPath))) {
        const tmp = join(
          blobsDir,
          `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        );
        await writeFile(tmp, content);
        try {
          await rename(tmp, blobPath);
        } catch (error) {
          await rm(tmp, { force: true });
          if (!(await fileExists(blobPath))) throw error;
        }
      }
      entries[rel] = { type: "file", hash, size: info.size };
    }
  };

  await walk(workTree, "");
  const snapshot: LocalSnapshot = { version: 1, entries };
  const serialized = JSON.stringify(snapshot);
  const commit = createHash("sha256").update(serialized).digest("hex");
  const snapshotPath = join(snapshotsDir, `${commit}.json`);
  if (!(await fileExists(snapshotPath))) {
    await writeFileAtomic(snapshotPath, serialized);
  }
  await updateSnapshotRef(gitDir, workTree, refName, commit);
  return commit;
}

async function loadLocalSnapshot(gitDir: string, commit: string): Promise<LocalSnapshot> {
  if (!isCommitHash(commit)) throw new Error("Invalid snapshot commit");
  const raw = await readFile(join(localDir(gitDir), "snapshots", `${commit.toLowerCase()}.json`), "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Snapshot state is corrupted");
  }
  const snapshot = parsed as Partial<LocalSnapshot> | null;
  if (snapshot?.version !== 1 || !snapshot.entries || typeof snapshot.entries !== "object") {
    throw new Error("Snapshot state is corrupted");
  }
  return snapshot as LocalSnapshot;
}

async function restoreLocalWorkspaceSnapshot(
  gitDir: string,
  workTree: string,
  currentCommit: string,
  targetCommit: string,
  attemptRollback = true,
): Promise<number> {
  const current = await loadLocalSnapshot(gitDir, currentCommit);
  const target = await loadLocalSnapshot(gitDir, targetCommit);
  const allPaths = new Set([...Object.keys(current.entries), ...Object.keys(target.entries)]);
  const changes: Array<{ path: string; before?: LocalEntry; after?: LocalEntry }> = [];
  for (const path of [...allPaths].sort()) {
    const before = current.entries[path];
    const after = target.entries[path];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    changes.push({ path, before, after });
  }
  if (changes.length === 0) return 0;

  const messages = MESSAGES[detectLocale()];
  const unsafe: string[] = [];
  for (const change of changes) {
    const absolute = assertSafeRelativePath(workTree, change.path, messages);
    if (
      change.before?.type === "link" ||
      change.after?.type === "link" ||
      (await pathHasLinkedAncestor(workTree, absolute))
    ) {
      unsafe.push(change.path);
    }
  }
  if (unsafe.length > 0) {
    const shown = unsafe.slice(0, 5).join(", ");
    throw new Error(messages.linkedPaths(shown, Math.max(0, unsafe.length - 5)));
  }

  try {
    for (const change of changes) {
      if (change.after) continue;
      const absolute = assertSafeRelativePath(workTree, change.path, messages);
      await rm(absolute, { force: true });
      await removeEmptyParents(workTree, absolute);
    }
    for (const change of changes) {
      const entry = change.after;
      if (!entry) continue;
      if (entry.type !== "file" || !/^[0-9a-f]{64}$/i.test(entry.hash)) {
        throw new Error(messages.invalidSnapshotPath);
      }
      const absolute = assertSafeRelativePath(workTree, change.path, messages);
      const blobPath = join(localDir(gitDir), "blobs", entry.hash.toLowerCase());
      await mkdir(dirname(absolute), { recursive: true });
      const tmp = `${absolute}.terai-rewind-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      try {
        await copyFile(blobPath, tmp);
        await rm(absolute, { force: true });
        await rename(tmp, absolute);
      } catch (error) {
        await rm(tmp, { force: true });
        throw error;
      }
    }
  } catch (error) {
    if (attemptRollback) {
      try {
        await restoreLocalWorkspaceSnapshot(gitDir, workTree, targetCommit, currentCommit, false);
      } catch (rollbackError) {
        const original = error instanceof Error ? error.message : String(error);
        const rollback = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        throw new Error(`${original} (rollback also failed: ${rollback})`);
      }
    }
    throw error;
  }
  return changes.length;
}

async function snapshotExists(gitDir: string, workTree: string, commit: string): Promise<boolean> {
  if (!isCommitHash(commit)) return false;
  if (await isLocalStore(gitDir)) {
    return fileExists(join(localDir(gitDir), "snapshots", `${commit.toLowerCase()}.json`));
  }
  try {
    await git(gitDir, workTree, ["cat-file", "-e", `${commit}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

async function deleteSnapshotRef(gitDir: string, workTree: string, refName: string): Promise<void> {
  if (await isLocalStore(gitDir)) {
    await rm(join(localDir(gitDir), "refs", localRefFileName(refName)), { force: true });
    return;
  }
  await git(gitDir, workTree, ["update-ref", "-d", refName]);
}

async function pruneMissingSnapshots(manifest: Manifest, gitDir: string, workTree: string): Promise<void> {
  const kept: string[] = [];
  for (const id of manifest.order) {
    const checkpoint = manifest.checkpoints[id];
    if (checkpoint && (await snapshotExists(gitDir, workTree, checkpoint.commit))) {
      kept.push(id);
    } else {
      delete manifest.checkpoints[id];
    }
  }
  manifest.order = kept;
  if (manifest.redo && !(await snapshotExists(gitDir, workTree, manifest.redo.commit))) {
    manifest.redo = undefined;
  }
}

async function saveManifest(stateDir: string, manifest: Manifest): Promise<void> {
  const path = join(stateDir, "manifest.json");
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

async function loadManifest(
  stateDir: string,
  sessionId: string,
  cwd: string,
): Promise<{ manifest: Manifest; matched: boolean }> {
  try {
    const parsed = JSON.parse(await readFile(join(stateDir, "manifest.json"), "utf8")) as Manifest;
    if (parsed.version === FORMAT_VERSION && parsed.sessionId === sessionId && parsed.cwd === cwd) {
      const manifest = defaultManifest(sessionId, cwd);
      const rawCheckpoints = (parsed.checkpoints ?? {}) as Record<string, Partial<Checkpoint>>;
      const rawOrder = Array.isArray(parsed.order) ? parsed.order : [];
      const ids = [...rawOrder, ...Object.keys(rawCheckpoints)];
      const seen = new Set<string>();
      for (const id of ids) {
        if (typeof id !== "string" || seen.has(id)) continue;
        seen.add(id);
        const c = rawCheckpoints[id];
        if (
          c &&
          typeof c.entryId === "string" &&
          c.entryId === id &&
          isCommitHash(c.commit) &&
          typeof c.prompt === "string" &&
          typeof c.createdAt === "string"
        ) {
          manifest.checkpoints[id] = {
            entryId: id,
            commit: c.commit,
            prompt: c.prompt,
            createdAt: c.createdAt,
          };
          manifest.order.push(id);
        }
      }
      if (
        parsed.redo &&
        isCommitHash(parsed.redo.commit) &&
        (parsed.redo.conversationLeafId === null || typeof parsed.redo.conversationLeafId === "string") &&
        typeof parsed.redo.createdAt === "string"
      ) {
        manifest.redo = {
          commit: parsed.redo.commit,
          conversationLeafId: parsed.redo.conversationLeafId,
          createdAt: parsed.redo.createdAt,
        };
      }
      return { manifest, matched: true };
    }
  } catch {
    // A missing or invalid manifest starts a fresh history for this session.
  }
  return { manifest: defaultManifest(sessionId, cwd), matched: false };
}

export async function initializeShadowRepository(gitDir: string, workTree: string): Promise<void> {
  if (await isLocalStore(gitDir)) {
    await initializeLocalStore(gitDir);
    return;
  }
  await mkdir(gitDir, { recursive: true });
  try {
    await git(gitDir, workTree, ["rev-parse", "--is-bare-repository"]);
  } catch {
    try {
      await execFileAsync("git", ["init", "--bare", gitDir], {
        timeout: GIT_TIMEOUT_MS,
        encoding: "utf8",
      });
    } catch (error) {
      try {
        // Git is missing or unusable: keep snapshots in a self-contained local store.
        await initializeLocalStore(gitDir);
        return;
      } catch (localError) {
        const gitMessage = error instanceof Error ? error.message : String(error);
        const localMessage = localError instanceof Error ? localError.message : String(localError);
        throw new Error(`${gitMessage} (local snapshot store also failed: ${localMessage})`);
      }
    }
  }

  const attributesPath = join(gitDir, "info", "attributes");
  await mkdir(dirname(attributesPath), { recursive: true });
  await writeFile(
    attributesPath,
    "* -text -filter -ident -working-tree-encoding\n",
    { mode: 0o600 },
  );

  const excludePath = join(gitDir, "info", "exclude");
  await mkdir(dirname(excludePath), { recursive: true });
  await writeFile(
    excludePath,
    [
      ".git/",
      ".jj/",
      ".svn/",
      ".hg/",
      ".pi/",
      "AppData/",
      ".DS_Store",
      "node_modules/",
      "DerivedData/",
      ".build/",
      "Pods/",
      "Carthage/Build/",
      "*.xcuserstate",
      "xcuserdata/",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
}

async function updateSnapshotRef(
  gitDir: string,
  workTree: string,
  refName: string,
  commit: string,
): Promise<void> {
  if (await isLocalStore(gitDir)) {
    const refFile = join(localDir(gitDir), "refs", localRefFileName(refName));
    await mkdir(dirname(refFile), { recursive: true });
    await writeFileAtomic(refFile, `${commit}\n`);
    return;
  }
  await git(gitDir, workTree, ["update-ref", refName, commit]);
}

async function createWorkspaceSnapshotViaStaging(
  gitDir: string,
  workTree: string,
  refName: string,
  message: string,
): Promise<string> {
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const staging = join(gitDir, `rewind-staging-${stamp}`);
  const indexPath = join(gitDir, `rewind-staging-index-${stamp}`);
  const env = { GIT_INDEX_FILE: indexPath };
  const messages = MESSAGES[detectLocale()];
  try {
    const listed = await git(gitDir, workTree, [
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      ".",
    ]);
    await mkdir(staging, { recursive: true });
    const symlinks: Array<{ path: string; staged: string }> = [];
    const gitlinks: Array<{ path: string; head: string }> = [];
    for (const path of listed.stdout.split("\0").filter(Boolean)) {
      const absolute = assertSafeRelativePath(workTree, path, messages);
      const staged = join(staging, path);
      await mkdir(dirname(staged), { recursive: true });
      const stat = await lstat(absolute);
      if (stat.isSymbolicLink()) {
        // Store the link target as blob contents, then override its index mode
        // after the regular-file add below. Never follow it while copying.
        const target = await readlink(absolute);
        await writeFile(staged, target);
        symlinks.push({ path, staged });
      } else if (stat.isFile()) {
        // Copy each file independently: NTFS hardlinks become ordinary files
        // here, so git can never fail re-indexing a rewritten link.
        await cp(absolute, staged, { force: true, dereference: false });
      } else if (stat.isDirectory()) {
        // Nested repositories remain gitlinks when possible.
        try {
          const head = (
            await execFileAsync("git", ["-C", absolute, "rev-parse", "HEAD"], {
              timeout: GIT_TIMEOUT_MS,
              encoding: "utf8",
            })
          ).stdout.trim();
          if (isCommitHash(head)) {
            gitlinks.push({ path: path.replace(/\/$/, ""), head });
          }
        } catch {
          // Ignore non-repository directories.
        }
      }
    }

    await git(gitDir, staging, ["read-tree", "--empty"], env);
    await git(gitDir, staging, ["add", "-A", "--", "."], env);
    for (const link of gitlinks) {
      await git(gitDir, staging, [
        "update-index",
        "--add",
        "--cacheinfo",
        `160000,${link.head},${link.path}`,
      ], env);
    }
    for (const link of symlinks) {
      if (!link.staged) continue;
      const hash = (await git(gitDir, staging, ["hash-object", "-w", "--", link.staged], env)).stdout.trim();
      await git(gitDir, staging, [
        "update-index",
        "--add",
        "--cacheinfo",
        `120000,${hash},${link.path}`,
      ], env);
    }
    const tree = (await git(gitDir, staging, ["write-tree"], env)).stdout.trim();
    const commit = (await git(gitDir, staging, ["commit-tree", tree, "-m", message], env)).stdout.trim();
    await updateSnapshotRef(gitDir, staging, refName, commit);
    return commit;
  } finally {
    await rm(staging, { recursive: true, force: true });
    await rm(indexPath, { force: true });
    await rm(`${indexPath}.lock`, { force: true });
  }
}

export async function createWorkspaceSnapshot(
  gitDir: string,
  workTree: string,
  refName: string,
  message: string,
): Promise<string> {
  await assertWorkspaceWithinSnapshotLimits(workTree);
  if (await isLocalStore(gitDir)) {
    return createLocalWorkspaceSnapshot(gitDir, workTree, refName);
  }
  const indexPath = join(gitDir, `rewind-index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const env = { GIT_INDEX_FILE: indexPath };

  try {
    await git(gitDir, workTree, ["read-tree", "--empty"], env);
    try {
      await git(gitDir, workTree, ["add", "-A", "--", "."], env);
    } catch (error) {
      // Git for Windows can fail with "short read while indexing" after one
      // path of an NTFS hardlink set was rewritten. Fall back to an isolated
      // staging copy without ever mutating the user's hardlinks. Other Git
      // errors (permissions, disk full, invalid repo) still propagate.
      const detail = error instanceof Error ? error.message : String(error);
      if (
        detail.includes("short read while indexing") ||
        detail.includes("failed to insert into database") ||
        detail.includes("unable to index file")
      ) {
        return await createWorkspaceSnapshotViaStaging(gitDir, workTree, refName, message);
      }
      throw error;
    }
    const tree = (await git(gitDir, workTree, ["write-tree"], env)).stdout.trim();
    const commit = (await git(gitDir, workTree, ["commit-tree", tree, "-m", message], env)).stdout.trim();
    await updateSnapshotRef(gitDir, workTree, refName, commit);
    return commit;
  } finally {
    await rm(indexPath, { force: true });
    await rm(`${indexPath}.lock`, { force: true });
  }
}

function parseNameStatusZ(output: string): Array<{ status: string; path: string }> {
  const fields = output.split("\0");
  const changes: Array<{ status: string; path: string }> = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const status = fields[index];
    const path = fields[index + 1];
    if (status && path) changes.push({ status, path });
  }
  return changes;
}

function assertSafeRelativePath(workTree: string, path: string, messages: Messages): string {
  if (!path || path.includes("\0")) throw new Error(messages.invalidSnapshotPath);
  const absolute = resolve(workTree, path);
  const rel = relative(workTree, absolute);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || resolve(workTree, rel) !== absolute) {
    throw new Error(messages.outsideWorkspace(path));
  }
  return absolute;
}

async function targetSymlinks(gitDir: string, workTree: string, commit: string): Promise<Set<string>> {
  const output = (await git(gitDir, workTree, ["ls-tree", "-r", "-z", commit])).stdout;
  const links = new Set<string>();
  for (const record of output.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    if (tab < 0) continue;
    const metadata = record.slice(0, tab);
    const path = record.slice(tab + 1);
    if (metadata.startsWith("120000 ")) links.add(path);
  }
  return links;
}

async function pathHasLinkedAncestor(workTree: string, absolutePath: string): Promise<boolean> {
  const root = resolve(workTree);
  const target = resolve(absolutePath);
  let current = target;
  while (current !== root) {
    const rel = relative(root, current);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || resolve(root, rel) !== current) break;
    const parent = dirname(current);
    if (parent === current) break;
    try {
      const stat = await lstat(current);
      if (stat.isSymbolicLink() || (current === target && stat.isFile() && stat.nlink > 1)) return true;
    } catch {
      // Missing path components are safe; checkout-index may create them.
    }
    current = parent;
  }
  return false;
}

async function verifyChangedPathsAreRegular(
  gitDir: string,
  workTree: string,
  targetCommit: string,
  changes: Array<{ status: string; path: string }>,
  messages: Messages,
): Promise<void> {
  const linksInTarget = await targetSymlinks(gitDir, workTree, targetCommit);
  const unsafe: string[] = [];

  for (const change of changes) {
    const absolute = assertSafeRelativePath(workTree, change.path, messages);
    if (linksInTarget.has(change.path) || await pathHasLinkedAncestor(workTree, absolute)) {
      unsafe.push(change.path);
    }
  }

  if (unsafe.length > 0) {
    const shown = unsafe.slice(0, 5).join(", ");
    throw new Error(messages.linkedPaths(shown, Math.max(0, unsafe.length - 5)));
  }
}

async function removeEmptyParents(workTree: string, absolutePath: string): Promise<void> {
  const root = resolve(workTree);
  let current = dirname(resolve(absolutePath));
  while (current !== root) {
    const rel = relative(root, current);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || resolve(root, rel) !== current) break;
    const parent = dirname(current);
    if (parent === current) break;
    try {
      await rmdir(current);
    } catch {
      return;
    }
    current = parent;
  }
}

export async function restoreWorkspaceSnapshot(
  gitDir: string,
  workTree: string,
  currentCommit: string,
  targetCommit: string,
  attemptRollback = true,
): Promise<number> {
  if (await isLocalStore(gitDir)) {
    return restoreLocalWorkspaceSnapshot(gitDir, workTree, currentCommit, targetCommit, attemptRollback);
  }
  if (!isCommitHash(currentCommit) || !isCommitHash(targetCommit)) {
    throw new Error("Invalid snapshot commit");
  }
  const diff = await git(gitDir, workTree, [
    "diff",
    "--name-status",
    "-z",
    "--no-renames",
    currentCommit,
    targetCommit,
    "--",
  ]);
  const changes = parseNameStatusZ(diff.stdout);
  if (changes.length === 0) return 0;

  const messages = MESSAGES[detectLocale()];
  await verifyChangedPathsAreRegular(gitDir, workTree, targetCommit, changes, messages);

  const indexPath = join(gitDir, `restore-index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const env = { GIT_INDEX_FILE: indexPath };
  try {
    // Remove deleted/type-changed paths before checking out additions so
    // file <-> directory replacements (foo ↔ foo/bar) succeed deterministically.
    for (const change of changes) {
      if (!change.status.startsWith("D")) continue;
      const absolute = assertSafeRelativePath(workTree, change.path, messages);
      await rm(absolute, { force: true });
      await removeEmptyParents(workTree, absolute);
    }

    await git(gitDir, workTree, ["read-tree", targetCommit], env);
    const restorePaths = changes
      .filter((change) => !change.status.startsWith("D"))
      .map((change) => change.path);

    const batchSize = 100;
    for (let index = 0; index < restorePaths.length; index += batchSize) {
      await git(
        gitDir,
        workTree,
        ["checkout-index", "-f", "--", ...restorePaths.slice(index, index + batchSize)],
        env,
      );
    }
  } catch (error) {
    if (attemptRollback) {
      try {
        // Best-effort rollback to the exact pre-restore snapshot. Do not recurse
        // if the rollback itself encounters a locked/unwritable path.
        await restoreWorkspaceSnapshot(gitDir, workTree, targetCommit, currentCommit, false);
      } catch (rollbackError) {
        const original = error instanceof Error ? error.message : String(error);
        const rollback = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        throw new Error(`${original} (rollback also failed: ${rollback})`);
      }
    }
    throw error;
  } finally {
    await rm(indexPath, { force: true });
    await rm(`${indexPath}.lock`, { force: true });
  }

  return changes.length;
}

function textFromUserEntry(entry: SessionEntry | undefined): string | undefined {
  if (!entry || entry.type !== "message" || entry.message.role !== "user") return undefined;
  const content = entry.message.content;
  if (typeof content === "string") return content;
  return content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function latestUserEntry(entries: SessionEntry[]): SessionEntry | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (textFromUserEntry(entry) !== undefined) return entry;
  }
  return undefined;
}

function checkpointFromCustomEntry(entry: SessionEntry): Checkpoint | undefined {
  if (entry.type !== "custom" || entry.customType !== EXTENSION_ID) return undefined;
  const data = entry.data as Partial<Checkpoint> & { version?: number; kind?: string } | undefined;
  if (
    data?.version !== FORMAT_VERSION ||
    data.kind !== "checkpoint" ||
    typeof data.entryId !== "string" ||
    !data.entryId ||
    !isCommitHash(data.commit) ||
    typeof data.prompt !== "string" ||
    typeof data.createdAt !== "string"
  ) return undefined;
  return {
    entryId: data.entryId,
    commit: data.commit,
    prompt: data.prompt,
    createdAt: data.createdAt,
  };
}

async function mergeSessionCheckpoints(
  manifest: Manifest,
  entries: SessionEntry[],
  gitDir: string,
  workTree: string,
): Promise<void> {
  const existing = new Set(manifest.order);
  for (const entry of entries) {
    const checkpoint = checkpointFromCustomEntry(entry);
    if (!checkpoint || existing.has(checkpoint.entryId)) continue;
    if (!(await snapshotExists(gitDir, workTree, checkpoint.commit))) continue;
    manifest.checkpoints[checkpoint.entryId] = checkpoint;
    manifest.order = manifest.order.filter((id) => id !== checkpoint.entryId);
    manifest.order.push(checkpoint.entryId);
    existing.add(checkpoint.entryId);
  }
}

function checkpointRef(entryId: string): string {
  return `refs/pi-rewind/checkpoints/${safeId(entryId)}`;
}

function pendingRef(): string {
  return "refs/pi-rewind/pending/current";
}

function emergencyRef(): string {
  return `refs/pi-rewind/emergency/latest`;
}

function queue(state: RuntimeState, operation: () => Promise<void>): Promise<void> {
  const next = state.operation.then(operation, operation);
  state.operation = next.catch(() => {});
  return next;
}

async function pruneCheckpoints(state: RuntimeState): Promise<void> {
  const manifest = state.manifest;
  if (!manifest || !state.gitDir || !state.cwd) return;
  while (manifest.order.length > MAX_CHECKPOINTS) {
    const oldest = manifest.order.shift();
    if (!oldest) break;
    delete manifest.checkpoints[oldest];
    try {
      await deleteSnapshotRef(state.gitDir, state.cwd, checkpointRef(oldest));
    } catch {
      // Ref cleanup is best effort; manifest pruning still bounds the visible history.
    }
  }
}

export default function claudeRewind(pi: ExtensionAPI): void {
  const messages = MESSAGES[detectLocale()];
  const state: RuntimeState = {
    ready: false,
    suppressTreeRestore: false,
    operation: Promise.resolve(),
  };

  function updateStatus(ctx: { ui: { setStatus: (id: string, text: string | undefined) => void } }): void {
    ctx.ui.setStatus(EXTENSION_ID, state.ready ? "↶ Rewind" : undefined);
  }

  pi.on("session_start", async (_event, ctx) => {
    await queue(state, async () => {
      const sessionId = ctx.sessionManager.getSessionId();
      const stateDir = join(getAgentDir(), "file-history", EXTENSION_ID, safeId(sessionId));
      const gitDir = join(stateDir, "repo.git");
      await mkdir(stateDir, { recursive: true });
      await initializeShadowRepository(gitDir, ctx.cwd);

      state.cwd = ctx.cwd;
      state.sessionId = sessionId;
      state.stateDir = stateDir;
      state.gitDir = gitDir;
      const loaded = await loadManifest(stateDir, sessionId, ctx.cwd);
      state.manifest = loaded.manifest;
      // Only merge session-file checkpoints when the local manifest matched this
      // session/cwd. A fork/clone or a moved workspace gets a fresh shadow repo or
      // reset history, so copied checkpoint entries must not be trusted.
      if (loaded.matched) {
        await mergeSessionCheckpoints(
          state.manifest,
          ctx.sessionManager.getEntries(),
          gitDir,
          ctx.cwd,
        );
      }
      if (await isLocalStore(gitDir)) {
        await pruneMissingSnapshots(state.manifest, gitDir, ctx.cwd);
      }
      state.pending = undefined;
      state.snapshotDisabled = isHomeOrRootFolder(ctx.cwd) ? messages.homeWorkspaceSnapshotsOff : undefined;
      state.ready = true;
      state.suppressTreeRestore = false;
      await pruneCheckpoints(state);
      await saveManifest(stateDir, state.manifest);
      updateStatus(ctx);
    }).catch((error) => {
      state.ready = false;
      ctx.ui.notify(messages.initializationFailed(error instanceof Error ? error.message : String(error)), "error");
    });
  });

  // Pi emits before_agent_start before it persists the new user message. Capture
  // the workspace here, but wait for context to bind the snapshot to the real
  // SessionEntry id. Looking up the latest user entry here would bind to the
  // previous prompt and shift every checkpoint by one.
  pi.on("before_agent_start", async (event, ctx) => {
    if (event.messageType === "custom" || typeof event.prompt !== "string") return;
    if (state.snapshotDisabled) return;
    await queue(state, async () => {
      if (!state.ready || !state.gitDir || !state.cwd || !state.manifest) return;
      const createdAt = new Date().toISOString();
      const commit = await createWorkspaceSnapshot(
        state.gitDir,
        state.cwd,
        pendingRef(),
        `Pending prompt at ${createdAt}`,
      );
      state.pending = {
        commit,
        prompt: event.prompt.slice(0, 500),
        createdAt,
      };
      state.manifest.redo = undefined;
    }).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      if ((error as { code?: string } | undefined)?.code === "TERAI_SNAPSHOT_UNAVAILABLE") {
        state.snapshotDisabled = message;
      }
      state.pending = undefined;
      ctx.ui.notify(messages.checkpointFailed(message), "warning");
    });
  });

  // Pi persists the user message after its message_end extension handlers, then
  // emits context immediately before the provider request. This is the first
  // documented hook where the new user SessionEntry (and stable id) exists while
  // the agent has not produced any edits yet.
  pi.on("context", async (_event, ctx) => {
    await queue(state, async () => {
      if (!state.ready || !state.pending || !state.gitDir || !state.cwd || !state.stateDir || !state.manifest) return;
      const userEntry = latestUserEntry(ctx.sessionManager.getBranch());
      if (!userEntry) throw new Error(messages.userMessageMissing);

      const pending = state.pending;
      state.pending = undefined;
      await updateSnapshotRef(state.gitDir, state.cwd, checkpointRef(userEntry.id), pending.commit);
      const checkpoint: Checkpoint = {
        entryId: userEntry.id,
        commit: pending.commit,
        prompt: (textFromUserEntry(userEntry) ?? pending.prompt).slice(0, 500),
        createdAt: pending.createdAt,
      };
      state.manifest.checkpoints[userEntry.id] = checkpoint;
      state.manifest.order = state.manifest.order.filter((id) => id !== userEntry.id);
      state.manifest.order.push(userEntry.id);
      await pruneCheckpoints(state);
      await saveManifest(state.stateDir, state.manifest);

      // Pi's documented persistence mechanism keeps the exact checkpoint ↔
      // conversation-node relationship in the session JSONL as well.
      pi.appendEntry(EXTENSION_ID, {
        version: FORMAT_VERSION,
        kind: "checkpoint",
        ...checkpoint,
      });
      updateStatus(ctx);
    }).catch((error) => {
      ctx.ui.notify(messages.checkpointBindingFailed(error instanceof Error ? error.message : String(error)), "warning");
    });
  });

  pi.on("session_before_tree", async (event, ctx) => {
    if (state.suppressTreeRestore) {
      state.suppressTreeRestore = false;
      return;
    }

    const targetEntry = ctx.sessionManager.getEntry(event.preparation.targetId);
    const isUserPrompt = textFromUserEntry(targetEntry) !== undefined;
    if (!isUserPrompt) return;

    if (state.snapshotDisabled) {
      if (ctx.hasUI) ctx.ui.notify(state.snapshotDisabled, "warning");
      return { cancel: true };
    }

    if (!state.ready || !state.gitDir || !state.cwd || !state.stateDir || !state.manifest) {
      if (ctx.hasUI) ctx.ui.notify(messages.snapshotsUnavailable, "error");
      return { cancel: true };
    }

    const checkpoint = state.manifest.checkpoints[event.preparation.targetId];
    if (!checkpoint) {
      if (ctx.hasUI) {
        const choice = await ctx.ui.select(messages.missingCheckpointTitle, [
          messages.switchConversationOnly,
          messages.cancel,
        ]);
        if (choice !== messages.switchConversationOnly) return { cancel: true };
      }
      return;
    }

    if (!ctx.hasUI) return { cancel: true };
    if (event.preparation.userWantsSummary) {
      ctx.ui.notify(messages.summaryUnsupported, "warning");
      return { cancel: true };
    }

    const prompt = checkpoint.prompt.replace(/\s+/g, " ").trim();
    const title = prompt.length > 80 ? `${prompt.slice(0, 79)}…` : prompt;
    const choice = await ctx.ui.select(messages.restoreTitle(title || messages.selectedTask), [
      messages.restoreBoth,
      messages.switchConversationOnly,
      messages.restoreCodeOnly,
      messages.cancel,
    ]);

    if (!choice || choice === messages.cancel) return { cancel: true };
    if (choice === messages.switchConversationOnly) return;

    try {
      await queue(state, async () => {
        if (!state.gitDir || !state.cwd || !state.stateDir || !state.manifest) return;
        const emergency = await createWorkspaceSnapshot(
          state.gitDir,
          state.cwd,
          emergencyRef(),
          "Before rewind",
        );
        state.manifest.redo = {
          commit: emergency,
          conversationLeafId: event.preparation.oldLeafId,
          createdAt: new Date().toISOString(),
        };
        await saveManifest(state.stateDir, state.manifest);
        const changed = await restoreWorkspaceSnapshot(
          state.gitDir,
          state.cwd,
          emergency,
          checkpoint.commit,
        );
        ctx.ui.notify(messages.restoredChanges(changed), "info");
      });
    } catch (error) {
      // A failed restore must not leave a usable-looking undo point behind.
      await queue(state, async () => {
        if (!state.stateDir || !state.manifest) return;
        state.manifest.redo = undefined;
        await saveManifest(state.stateDir, state.manifest);
      }).catch(() => {});
      ctx.ui.notify(messages.restoreFailed(error instanceof Error ? error.message : String(error)), "error");
      return { cancel: true };
    }

    if (choice === messages.restoreCodeOnly) return { cancel: true };
    return;
  });

  pi.registerCommand("rewind-status", {
    description: messages.statusDescription,
    handler: async (_args, ctx) => {
      if (state.snapshotDisabled) {
        ctx.ui.notify(state.snapshotDisabled, "warning");
        return;
      }
      if (!state.ready || !state.manifest) {
        ctx.ui.notify(messages.notReady, "warning");
        return;
      }
      const undoLatestRestore = state.manifest.redo ? messages.undoAvailable : messages.undoUnavailable;
      ctx.ui.notify(messages.status(state.manifest.order.length, MAX_CHECKPOINTS, undoLatestRestore), "info");
    },
  });

  pi.registerCommand("redo-rewind", {
    description: messages.redoDescription,
    handler: async (_args, ctx) => {
      if (!state.ready || !state.gitDir || !state.cwd || !state.stateDir || !state.manifest?.redo) {
        ctx.ui.notify(messages.nothingToUndo, "warning");
        return;
      }

      const redo = state.manifest.redo;
      let beforeRedoCommit: string | undefined;
      try {
        if (redo.conversationLeafId && !ctx.sessionManager.getEntry(redo.conversationLeafId)) {
          throw new Error("The earlier conversation point no longer exists.");
        }
        await queue(state, async () => {
          if (!state.gitDir || !state.cwd || !state.stateDir || !state.manifest) return;
          beforeRedoCommit = await createWorkspaceSnapshot(
            state.gitDir,
            state.cwd,
            "refs/pi-rewind/emergency/before-redo",
            "Before redo",
          );
          await restoreWorkspaceSnapshot(state.gitDir, state.cwd, beforeRedoCommit, redo.commit);
        });

        if (redo.conversationLeafId && redo.conversationLeafId !== ctx.sessionManager.getLeafId()) {
          state.suppressTreeRestore = true;
          const result = await ctx.navigateTree(redo.conversationLeafId, { summarize: false });
          if (result.cancelled) {
            state.suppressTreeRestore = false;
            throw new Error("Conversation navigation was cancelled.");
          }
        }
        await queue(state, async () => {
          if (!state.stateDir || !state.manifest) return;
          state.manifest.redo = undefined;
          await saveManifest(state.stateDir, state.manifest);
        });
        ctx.ui.notify(messages.undoSucceeded, "info");
      } catch (error) {
        state.suppressTreeRestore = false;
        // Conversation navigation failed after the workspace was redone. Put the
        // workspace back to its pre-redo state too, and keep `redo` available.
        if (beforeRedoCommit && state.gitDir && state.cwd) {
          await queue(state, async () => {
            if (!state.gitDir || !state.cwd) return;
            const failedState = await createWorkspaceSnapshot(
              state.gitDir,
              state.cwd,
              "refs/pi-rewind/emergency/redo-failed",
              "Redo navigation failed",
            );
            await restoreWorkspaceSnapshot(state.gitDir, state.cwd, failedState, beforeRedoCommit);
          }).catch(() => {});
        }
        ctx.ui.notify(messages.undoFailed(error instanceof Error ? error.message : String(error)), "error");
      }
    },
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    await state.operation.catch(() => {});
    ctx.ui.setStatus(EXTENSION_ID, undefined);
  });
}
