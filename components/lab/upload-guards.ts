"use client";

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_ALLOWED_MIME_TYPES = ["application/json", "text/json"];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export interface ValidateJsonUploadOptions {
  maxBytes?: number;
  allowedMimeTypes?: readonly string[];
}

/**
 * Client-side guardrail before reading user-provided files into memory.
 * Note: browser-provided `file.type` can be empty or spoofed; we use it as a narrow allowlist,
 * but always require a `.json` extension for these lab result uploads.
 */
export function validateJsonUpload(
  file: File,
  { maxBytes = DEFAULT_MAX_BYTES, allowedMimeTypes = DEFAULT_ALLOWED_MIME_TYPES }: ValidateJsonUploadOptions = {}
): string | null {
  if (!(file instanceof File)) return "No file selected.";

  if (file.size > maxBytes) {
    return `File is too large (${formatBytes(file.size)}). Max allowed is ${formatBytes(maxBytes)}.`;
  }

  if (!/\.json$/i.test(file.name)) {
    return "Unsupported file extension. Please upload a .json file.";
  }

  // Some browsers report "" for dragged files; treat empty as "unknown" and allow.
  if (file.type && !allowedMimeTypes.includes(file.type)) {
    return `Unsupported file type (${file.type}). Please upload a JSON file.`;
  }

  return null;
}
