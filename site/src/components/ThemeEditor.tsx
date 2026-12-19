import { useEffect, useMemo, useRef, useState } from "react";
import { lcdConsole } from "../flipper/console";
import { device } from "../services/device";
import { serialSupported } from "../services/flasher";
import { BOOT_H, BOOT_W, makeBootScreen, makePack, readClip, render, safeName, toPixels, type Clip, type Look } from "../services/theme";
import { makeZip, saveFile } from "../services/zip";
import { useDevice } from "./useDevice";

/** Your own pictures on the desktop of the device. What is being made shows on the 3D device. */
export default function ThemeEditor({ shown, busy, onWork }: { shown: boolean; busy: boolean; onWork: (working: boolean) => void }) {
  const { state, connect } = useDevice();
  const [clips, setClips] = useState<Clip[]>([]);
  const [chosen, setChosen] = useState(0);
  const [name, setName] = useState("MyTheme");
  const [boot, setBoot] = useState(false);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const bootRef = useRef<HTMLCanvasElement>(null);

  const clip = clips.find((c) => c.id === chosen) ?? clips[0];
  const animation = useMemo(() => clip && render(clip), [clip]);
  const bootPixels = useMemo(() => (clip && boot ? toPixels(clip.source[0].image, clip.look, BOOT_W, BOOT_H) : null), [clip, boot]);

  useEffect(() => {
    if (!shown || !animation) return;
    const { frames, order, rate } = animation;
    lcdConsole.guest = (time) => frames[order[Math.floor((time / 1000) * rate) % order.length]];
    return () => void (lcdConsole.guest = null);
  }, [shown, animation]);

  useEffect(() => {
    const ctx = bootRef.current?.getContext("2d");
    if (!ctx || !bootPixels) return;
    const image = ctx.createImageData(BOOT_W, BOOT_H);
    bootPixels.forEach((dark, i) => image.data.set(dark ? [0, 0, 0, 255] : [255, 130, 0, 255], i * 4));
    ctx.putImageData(image, 0, 0);
  }, [bootPixels]);

  const add = async (files: Iterable<File>) => {
    setMessage(null);
    for (const file of files) {
      try {
        const next = await readClip(file);
        setClips((c) => [...c, next]);
        setChosen(next.id);
      } catch (e) {
        setMessage({ text: (e as Error).message, bad: true });
      }
    }
  };
  const change = (look: Partial<Look>) =>
    setClips((all) => all.map((c) => (c === clip ? { ...c, look: { ...c.look, ...look } } : c)));

  const folder = safeName(name);
  const pack = () => makePack(folder, clips.map((c) => ({ name: c.name, animation: render(c) })));
  const send = async (files: () => { path: string; data: Uint8Array }[], done: string) => {
    setMessage(null);
    try {
      if (state !== "on") await connect();
      setProgress(0);
      onWork(true);
      await device.writeAll(files(), setProgress);
      setMessage({ text: done });
    } catch (e) {
      // NotFoundError: the list of ports was closed
      if ((e as Error).name !== "NotFoundError") setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setProgress(null);
      onWork(false);
    }
  };
  const sendTheme = () =>
    send(
      () => pack().map((f) => ({ path: `/ext/asset_packs/${f.path}`, data: f.data })),
      `${folder} is on the device. Turn it on in Momentum > Interface > Graphics > Asset Pack.`,
    );
  const bootFile = () => makeBootScreen(bootPixels!);
  const sendBoot = () =>
    send(() => [{ path: "/ext/boot_screen.bin", data: bootFile() }], "Now pick it on the device: Settings > Desktop > Boot Screen > Picture.");

  const blocked = busy || progress !== null || state === "starting";
  const serial = serialSupported();
  const slider = (label: string, key: "light" | "contrast" | "speed", min: number, max: number, step: number) => (
    <label>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={clip.look[key]} onChange={(e) => change({ [key]: Number(e.target.value) })} />
    </label>
  );
  const tick = (label: string, key: "dots" | "invert" | "fill") => (
    <label className="check">
      <input type="checkbox" checked={clip.look[key]} onChange={(e) => change({ [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );

  return (
    <div
      className="editor"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files);
      }}
    >
      <label className={`drop ${over ? "over" : ""} ${clips.length ? "small" : ""}`}>
        {clips.length ? "Add another animation" : "Drop a GIF or a picture here, or click to choose"}
        <input
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </label>

      {clip && animation && (
        <>
          <ul className="clips">
            {clips.map((c) => (
              <li key={c.id}>
                <button aria-pressed={c === clip} onClick={() => setChosen(c.id)}>
                  {c.name}
                </button>
                <button className="link quiet" aria-label={`Remove ${c.name}`} onClick={() => setClips((all) => all.filter((x) => x !== c))}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="options">
            {slider("Light", "light", -100, 100, 1)}
            {slider("Contrast", "contrast", -100, 100, 1)}
            {clip.source.length > 1 && slider("Speed", "speed", 0.25, 3, 0.25)}
            <div className="ticks">
              {tick("Dots", "dots")}
              {tick("Invert", "invert")}
              {tick("Fill the screen", "fill")}
            </div>
            <label>
              <span>Name</span>
              <input type="text" value={name} maxLength={24} spellCheck={false} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          {!folder && <p className="bad">The name needs Latin letters or digits.</p>}
          <div className="row">
            {serial && (
              <button className="button primary" disabled={blocked || !folder} onClick={sendTheme}>
                {progress === null ? "Put it on the device" : `Copying ${Math.floor(progress * 100)}%`}
              </button>
            )}
            <button className="button" disabled={!folder} onClick={() => saveFile(`${folder}.zip`, makeZip(pack()))}>
              Download zip
            </button>
          </div>
          <details open={boot} onToggle={(e) => setBoot(e.currentTarget.open)}>
            <summary>Use it as the boot screen</summary>
            <canvas ref={bootRef} width={BOOT_W} height={BOOT_H} role="img" aria-label="The boot screen with this picture" />
            <div className="row">
              {serial && (
                <button className="button" disabled={blocked || !bootPixels} onClick={sendBoot}>
                  Put it on the device
                </button>
              )}
              <button
                className="button"
                disabled={!bootPixels}
                onClick={() => saveFile("boot_screen.bin", new Blob([bootFile() as BlobPart]))}
              >
                Download the file
              </button>
            </div>
          </details>
        </>
      )}
      <p className={message?.bad ? "note bad" : "note dim"} role="status">
        {message
          ? message.text
          : clip
            ? `${animation!.order.length} ${animation!.order.length === 1 ? "frame" : "frames"}${animation!.cut ? ", the beginning of it: more does not fit" : ""}. A downloaded zip goes into asset_packs on the SD card, unpacked.`
            : "It shows on the device next to this as you change it. Nothing is uploaded."}
      </p>
    </div>
  );
}
