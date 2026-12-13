import { Channel } from "@tauri-apps/api/core";
import { api } from "./api";
import { connectionTargetKey } from "./connection-validation";
import type { SavedConnection } from "../types";

export interface RemoteFolder {
  path: string;
  entries: { name: string; kind: "folder" | "file" | "other"; size: number | null }[];
}

type Direction = "upload" | "download";
export interface TransferProgress {
  bytes: number;
  total: number | null;
  bytesPerSecond: number;
  currentFile?: string | null;
  filesCompleted?: number | null;
  filesTotal?: number | null;
}

export interface TransferFailure {
  path: string;
  error: string;
}

export interface TransferReport {
  outcome: "complete" | "exists";
  skipped: string[];
  failed?: TransferFailure[];
  completedFiles?: number | null;
  totalFiles?: number | null;
}

export interface EstimatedEntry {
  localPath: string;
  name: string;
  folder: boolean;
}

export interface TransferEstimate {
  kind: "file" | "folder" | "batch";
  name: string;
  sourcePath: string;
  destinationPath: string;
  totalBytes: number | null;
  fileCount: number | null;
  folderCount: number | null;
  incomplete: boolean;
  incompleteReason?: string | null;
  entries: EstimatedEntry[];
}

export interface PendingTransferConfirmation {
  id: string;
  connection: SavedConnection;
  direction: Direction;
  estimate: TransferEstimate;
  items: Pick<FileJob, "name" | "localPath" | "remotePath" | "folder">[];
}

export const LARGE_TRANSFER_BYTES = 100 * 1024 * 1024;
export const LARGE_TRANSFER_FILES = 100;

export function shouldConfirmLargeTransfer(estimate: TransferEstimate): boolean {
  if (estimate.incomplete) return true;
  if (estimate.totalBytes !== null && estimate.totalBytes >= LARGE_TRANSFER_BYTES) return true;
  if (estimate.fileCount !== null && estimate.fileCount >= LARGE_TRANSFER_FILES) return true;
  return false;
}

const SKIPPED_NAMES_SHOWN = 3;
const FAILED_ITEMS_SHOWN = 3;

export function skippedNamesMessage(skipped: string[]) {
  const shown = skipped.slice(0, SKIPPED_NAMES_SHOWN).join(", ");
  const more = skipped.length - SKIPPED_NAMES_SHOWN;
  const items = skipped.length === 1 ? "1 item" : `${skipped.length} items`;
  return `Skipped ${items} whose names can't be saved on this computer: ${shown}${more > 0 ? `, and ${more} more` : ""}.`;
}

export function failedItemsMessage(
  failed: TransferFailure[],
  completedFiles?: number | null,
  totalFiles?: number | null,
) {
  const shown = failed
    .slice(0, FAILED_ITEMS_SHOWN)
    .map((item) => `${item.path} (${item.error})`)
    .join("; ");
  const more = failed.length - FAILED_ITEMS_SHOWN;
  const count = failed.length === 1 ? "1 file failed" : `${failed.length} files failed`;
  const summary =
    completedFiles !== undefined &&
    completedFiles !== null &&
    totalFiles !== undefined &&
    totalFiles !== null
      ? `Uploaded ${completedFiles} of ${totalFiles} files; ${count}: `
      : `${count}: `;
  return `${summary}${shown}${more > 0 ? `; and ${more} more` : ""}.`;
}

export interface FileJob {
  id: string;
  connection: SavedConnection;
  name: string;
  localPath: string;
  remotePath: string;
  folder?: boolean;
  direction: Direction;
  status: "queued" | "active" | "canceling" | "exists" | "complete" | "failed" | "canceled";
  progress?: TransferProgress;
  error?: string;
  skipped?: string[];
  failed?: TransferFailure[];
  completedFiles?: number;
  totalFiles?: number;
  replace: boolean;
  uploadRevision?: number;
}

let jobs: FileJob[] = [];
let confirmations: PendingTransferConfirmation[] = [];
let uploadRevision = 0;
const listeners = new Set<() => void>();
const confirmationListeners = new Set<() => void>();
export const fileJobs = () => jobs;
export const subscribeFileJobs = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const pendingTransferConfirmations = () => confirmations;
export const subscribeTransferConfirmations = (listener: () => void) => {
  confirmationListeners.add(listener);
  return () => {
    confirmationListeners.delete(listener);
  };
};
function publish(next: FileJob[]) {
  jobs = next;
  for (const listener of listeners) listener();
}
function publishConfirmations(next: PendingTransferConfirmation[]) {
  confirmations = next;
  for (const listener of confirmationListeners) listener();
}
function update(id: string, patch: Partial<FileJob>) {
  publish(jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)));
}
export function belongsTo(item: { connection: SavedConnection }, connection: SavedConnection) {
  return (
    item.connection.id === connection.id &&
    connectionTargetKey(item.connection) === connectionTargetKey(connection)
  );
}
export function clearFinished(connection: SavedConnection) {
  publish(
    jobs.filter(
      (job) =>
        !belongsTo(job, connection) || !["complete", "canceled", "failed"].includes(job.status),
    ),
  );
  publishConfirmations(confirmations.filter((item) => !belongsTo(item, connection)));
}

function pump() {
  const job = jobs.find((item) => item.status === "queued");
  if (!job || jobs.some((item) => item.status === "active" || item.status === "canceling")) return;
  update(job.id, { status: "active" });
  void run(job).finally(pump);
}
async function run(job: FileJob) {
  try {
    const progress = new Channel<TransferProgress>();
    progress.onmessage = (value) => {
      const current = jobs.find((item) => item.id === job.id);
      if (current?.status === "active") update(job.id, { progress: value });
      if (current?.status === "canceling") void requestCancel(job.id);
    };
    const report = await api.transferFile(job, progress);
    const failed = report.failed ?? [];
    const completedFiles = report.completedFiles ?? undefined;
    const totalFiles = report.totalFiles ?? undefined;
    const allFailed =
      report.outcome === "complete" &&
      failed.length > 0 &&
      completedFiles !== undefined &&
      completedFiles === 0;
    update(job.id, {
      skipped: report.skipped.length > 0 ? report.skipped : undefined,
      failed: failed.length > 0 ? failed : undefined,
      completedFiles,
      totalFiles,
      status:
        report.outcome === "exists" &&
        jobs.find((item) => item.id === job.id)?.status === "canceling"
          ? "canceled"
          : allFailed
            ? "failed"
            : report.outcome,
      uploadRevision:
        report.outcome === "complete" &&
        job.direction === "upload" &&
        (completedFiles === undefined || completedFiles > 0)
          ? ++uploadRevision
          : undefined,
    });
  } catch (error) {
    const reason = String(error);
    update(job.id, {
      status: reason === "Transfer canceled." ? "canceled" : "failed",
      error: reason,
    });
  }
}
export function enqueue(
  connection: SavedConnection,
  direction: Direction,
  files: Pick<FileJob, "name" | "localPath" | "remotePath" | "folder">[],
) {
  publish([
    ...jobs,
    ...files.map((file) => ({
      ...file,
      id: crypto.randomUUID(),
      connection,
      direction,
      replace: false,
      status: "queued" as const,
    })),
  ]);
  pump();
}

function localBasename(localPath: string) {
  return localPath.startsWith("/") ? localPath.split("/").pop()! : localPath.split(/[\\/]/).pop()!;
}

export async function prepareUpload(
  connection: SavedConnection,
  folder: string,
  paths: string[],
  folderHint = false,
) {
  if (!paths.length) return;
  let estimate: TransferEstimate | undefined;
  try {
    estimate = await api.estimateTransfer(connection.id, "upload", paths, folder, folderHint);
  } catch {
    estimate = undefined;
  }
  const items: Pick<FileJob, "name" | "localPath" | "remotePath" | "folder">[] =
    estimate && estimate.entries.length > 0
      ? estimate.entries.map((entry) => ({
          localPath: entry.localPath,
          remotePath: folder,
          name: entry.name,
          folder: entry.folder || undefined,
        }))
      : paths.map((localPath) => ({
          localPath,
          remotePath: folder,
          name: localBasename(localPath),
          folder: folderHint || undefined,
        }));
  if (estimate && shouldConfirmLargeTransfer(estimate)) {
    publishConfirmations([
      ...confirmations,
      {
        id: crypto.randomUUID(),
        connection,
        direction: "upload",
        estimate,
        items,
      },
    ]);
    return;
  }
  enqueue(connection, "upload", items);
}

export async function prepareDownload(
  connection: SavedConnection,
  entry: RemoteFolder["entries"][number],
  remoteFolderPath: string,
  localFolderPath: string,
) {
  const remotePath = `${remoteFolderPath.replace(/\/$/, "")}/${entry.name}`;
  const isFolder = entry.kind === "folder";
  const items: Pick<FileJob, "name" | "localPath" | "remotePath" | "folder">[] = [
    {
      name: entry.name,
      localPath: localFolderPath,
      remotePath,
      folder: isFolder,
    },
  ];
  if (!isFolder) {
    const estimate: TransferEstimate = {
      kind: "file",
      name: entry.name,
      sourcePath: remotePath,
      destinationPath: localFolderPath,
      totalBytes: entry.size,
      fileCount: 1,
      folderCount: null,
      incomplete: false,
      entries: [],
    };
    if (shouldConfirmLargeTransfer(estimate)) {
      publishConfirmations([
        ...confirmations,
        {
          id: crypto.randomUUID(),
          connection,
          direction: "download",
          estimate,
          items,
        },
      ]);
      return;
    }
    enqueue(connection, "download", items);
    return;
  }

  let estimate: TransferEstimate | undefined;
  try {
    estimate = await api.estimateTransfer(
      connection.id,
      "download",
      [localFolderPath],
      remotePath,
      true,
    );
  } catch {
    estimate = undefined;
  }
  if (estimate && shouldConfirmLargeTransfer(estimate)) {
    publishConfirmations([
      ...confirmations,
      {
        id: crypto.randomUUID(),
        connection,
        direction: "download",
        estimate,
        items,
      },
    ]);
    return;
  }
  enqueue(connection, "download", items);
}

export function confirmPendingTransfer(id: string) {
  const pending = confirmations.find((item) => item.id === id);
  if (!pending) return;
  publishConfirmations(confirmations.filter((item) => item.id !== id));
  enqueue(pending.connection, pending.direction, pending.items);
}

export function cancelPendingTransfer(id: string) {
  publishConfirmations(confirmations.filter((item) => item.id !== id));
}

export function uploadFiles(connection: SavedConnection, folder: string, paths: string[]) {
  void prepareUpload(connection, folder, paths);
}
async function requestCancel(id: string) {
  try {
    await api.cancelTransfer(id);
  } catch (error) {
    if (jobs.find((job) => job.id === id)?.status === "canceling")
      update(id, { status: "active", error: String(error) });
  }
}
export function cancelJob(id: string) {
  const job = jobs.find((item) => item.id === id);
  if (job?.status === "active") {
    update(job.id, { status: "canceling" });
    void requestCancel(id);
  } else if (job && ["queued", "exists"].includes(job.status)) update(id, { status: "canceled" });
}
export function replaceJob(id: string) {
  if (jobs.find((job) => job.id === id)?.status !== "exists") return;
  update(id, { status: "queued", replace: true });
  pump();
}
