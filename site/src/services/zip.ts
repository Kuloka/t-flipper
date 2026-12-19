// Just enough of the zip format: files out of sdcard.zip without downloading all of
// it, and a theme as one file.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
const crc32 = (data: Uint8Array) => {
  let crc = -1;
  for (const byte of data) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
};

export interface ZipFile {
  path: string;
  data: Uint8Array;
}

/** A zip without compression. */
export function makeZip(files: ZipFile[]): Blob {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const { path, data } of files) {
    const name = new TextEncoder().encode(path);
    const header = new Uint8Array(26); // what the two records have in common
    const view = new DataView(header.buffer);
    view.setUint16(0, 20, true);
    view.setUint16(8, 0x21, true); // 1980-01-01
    view.setUint32(10, crc32(data), true);
    view.setUint32(14, data.length, true);
    view.setUint32(18, data.length, true);
    view.setUint16(22, name.length, true);
    const tail = new Uint8Array(14);
    new DataView(tail.buffer).setUint32(10, at, true);
    directory.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), header, tail, name);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), header, name, data);
    at += 30 + name.length + data.length;
  }
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, directory.reduce((sum, p) => sum + p.length, 0), true);
  view.setUint32(16, at, true);
  return new Blob([...parts, ...directory, end] as BlobPart[], { type: "application/zip" });
}

interface Entry {
  path: string;
  method: number;
  crc: number;
  packed: number;
  size: number;
  at: number;
}

/** A zip on the server. Needs range requests, else it downloads the file once. */
export class RemoteZip {
  private whole: Uint8Array | null = null;
  private size = 0;
  private entries: Promise<Entry[]> | null = null;

  constructor(private url: string) {}

  private async range(from: string) {
    if (!this.whole) {
      const res = await fetch(this.url, { headers: { Range: `bytes=${from}` } });
      if (!res.ok) throw new Error(`Could not download the files (HTTP ${res.status}).`);
      const data = new Uint8Array(await res.arrayBuffer());
      const total = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1];
      if (res.status === 206 && total) {
        this.size = Number(total);
        return data;
      }
      this.whole = data;
      this.size = data.length;
    }
    const [a, b] = from.split("-");
    return a ? this.whole.subarray(Number(a), Number(b) + 1) : this.whole.subarray(-Number(b));
  }

  private async directory(): Promise<Entry[]> {
    const tail = await this.range("-65557"); // the end record and the longest comment
    const view = new DataView(tail.buffer, tail.byteOffset, tail.length);
    let end = tail.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("The file list of sdcard.zip is damaged.");
    const size = view.getUint32(end + 12, true);
    const start = view.getUint32(end + 16, true);
    const list = await this.range(`${start}-${start + size - 1}`);
    const at = new DataView(list.buffer, list.byteOffset, list.length);
    const out: Entry[] = [];
    for (let p = 0; p + 46 <= list.length && at.getUint32(p, true) === 0x02014b50; ) {
      const name = at.getUint16(p + 28, true);
      out.push({
        path: new TextDecoder().decode(list.subarray(p + 46, p + 46 + name)),
        method: at.getUint16(p + 10, true),
        crc: at.getUint32(p + 16, true),
        packed: at.getUint32(p + 20, true),
        size: at.getUint32(p + 24, true),
        at: at.getUint32(p + 42, true),
      });
      p += 46 + name + at.getUint16(p + 30, true) + at.getUint16(p + 32, true);
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** The files at these paths, and everything in those that end with a slash. */
  async read(paths: string[]): Promise<ZipFile[]> {
    this.entries ??= this.directory();
    this.entries.catch(() => (this.entries = null)); // offline: the next click tries again
    const all = await this.entries;
    const wanted = all.map((e) => paths.some((p) => (p.endsWith("/") ? e.path.startsWith(p) : e.path === p)));
    const out: ZipFile[] = [];
    for (let i = 0; i < all.length; i++) {
      if (!wanted[i]) continue;
      let last = i;
      while (wanted[last + 1]) last++;
      const start = all[i].at;
      const stop = all[last + 1]?.at ?? Math.min(this.size, all[last].at + all[last].packed + 1024);
      const block = await this.range(`${start}-${stop - 1}`);
      const view = new DataView(block.buffer, block.byteOffset, block.length);
      for (; i <= last; i++) {
        const e = all[i];
        const p = e.at - start;
        const from = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
        let data = block.slice(from, from + e.packed);
        if (e.method === 8) {
          const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          data = new Uint8Array(await new Response(stream).arrayBuffer());
        }
        if (data.length !== e.size || crc32(data) !== e.crc) throw new Error(`${e.path} is damaged. Nothing was written.`);
        out.push({ path: e.path, data });
      }
    }
    if (!out.length) throw new Error("The file is not in sdcard.zip.");
    return out;
  }
}

export const saveFile = (name: string, data: Blob) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
