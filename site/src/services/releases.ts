import type { Manifest, FlashFile } from "../types";

export const MANIFEST_URL = `${import.meta.env.BASE_URL}releases/manifest.json`;

export async function loadManifest(): Promise<Manifest> {
  const res = await fetch(MANIFEST_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load the release list (HTTP ${res.status})`);
  return (await res.json()) as Manifest;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Download a release artifact and verify its SHA-256 against the manifest.
 * Throws on HTTP errors, size mismatch or hash mismatch — a corrupted
 * binary must never reach writeFlash().
 */
export async function fetchVerifiedFile(
  file: FlashFile,
  baseUrl: string,
  onProgress?: (received: number, total: number) => void,
): Promise<Uint8Array> {
  const url = file.url.startsWith("http") ? file.url : `${baseUrl}${file.url}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${file.name} (HTTP ${res.status})`);

  const total = file.size || Number(res.headers.get("content-length") || 0);
  let buf: ArrayBuffer;
  if (res.body && onProgress) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress(received, total || received);
    }
    const out = new Uint8Array(received);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    buf = out.buffer;
  } else {
    buf = await res.arrayBuffer();
  }

  if (file.size && buf.byteLength !== file.size) {
    throw new Error(
      `${file.name} has the wrong size: expected ${file.size} bytes, got ${buf.byteLength}. Nothing was written.`,
    );
  }
  const hash = await sha256Hex(buf);
  if (hash.toLowerCase() !== file.sha256.toLowerCase()) {
    throw new Error(
      `${file.name} is damaged (SHA-256 does not match). Nothing was written.`,
    );
  }
  return new Uint8Array(buf);
}
