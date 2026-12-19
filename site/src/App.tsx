import { useCallback, useEffect, useRef, useState } from "react";
import DotText from "./components/DotText";
import Drawing from "./components/Drawing";
import Logo from "./components/Logo";
import ThemePreview from "./components/ThemePreview";
import Stage, { type ScreenState } from "./device/Stage";
import { BOARDS, type Board } from "./devices";
import { flasher, PortChangedError, serialSupported, type PortEntry } from "./services/flasher";
import { fetchVerifiedFile, loadManifest } from "./services/releases";
import type { DeviceInfo, FlashFile, FlashState, LogEntry, Manifest, Release } from "./types";

const IDLE: FlashState = { phase: "idle", files: [], currentFile: 0, message: "" };
const RELEASES = `${import.meta.env.BASE_URL}releases/`;
const BAUD_RATES = [115200, 460800, 921600];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** What to do with the files on a board that keeps them in flash instead of on an SD card. */
type StorageMode = "auto" | "write" | "keep";

const savedBoard = () => {
  try {
    return BOARDS.find((b) => b.id === localStorage.getItem("board")) ?? BOARDS[0];
  } catch {
    return BOARDS[0]; // storage is blocked
  }
};
const newest = (m: Manifest | null, board: Board) => {
  const own = m?.releases.filter((r) => r.board === board.id) ?? [];
  return own.find((r) => r.channel === "stable") ?? own[0] ?? null;
};
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [board, setBoard] = useState(savedBoard);
  const [release, setRelease] = useState<Release | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>("auto");
  const [state, setState] = useState("disconnected");
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [portChanged, setPortChanged] = useState(false);
  const [flash, setFlash] = useState<FlashState>(IDLE);
  const [error, setError] = useState<string | null>(null);
  const [baudrate, setBaudrate] = useState(460800);
  const [eraseAll, setEraseAll] = useState(false);
  const [ports, setPorts] = useState<PortEntry[]>([]);
  const [portChoice, setPortChoice] = useState("auto");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const refreshPorts = useCallback(async () => {
    const found = await flasher.listPorts().catch(() => []);
    setPorts(found);
    setPortChoice((p) => (p !== "auto" && Number(p) < found.length ? p : "auto"));
  }, []);

  useEffect(() => {
    const offLog = flasher.onLog((e) => setLogs((p) => [...p.slice(-499), e]));
    const offState = flasher.onState(setState);
    loadManifest()
      .then((m) => {
        setManifest(m);
        setRelease(newest(m, savedBoard()));
      })
      .catch((e) => setManifestError(errorText(e)));
    refreshPorts();
    const serial = serialSupported() ? navigator.serial : null;
    serial?.addEventListener("connect", refreshPorts);
    serial?.addEventListener("disconnect", refreshPorts);
    return () => {
      offLog();
      offState();
      serial?.removeEventListener("connect", refreshPorts);
      serial?.removeEventListener("disconnect", refreshPorts);
    };
  }, [refreshPorts]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const supported = serialSupported();
  const installing = !["idle", "done", "failed"].includes(flash.phase);
  const busy = installing || ["connecting", "flashing", "verifying"].includes(state);

  // Closing the tab while writing leaves the device without a firmware.
  useEffect(() => {
    if (!installing) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [installing]);

  const chooseBoard = (next: Board) => {
    setBoard(next);
    setRelease(newest(manifest, next));
    setFlash(IDLE);
    setError(null);
    setPortChanged(false);
    try {
      localStorage.setItem("board", next.id);
    } catch {
      /* storage is blocked: the choice lasts until the page is closed */
    }
  };

  const chosenPort = () => (portChoice === "auto" ? null : (ports[Number(portChoice)]?.port ?? null));

  const fail = (e: unknown) => {
    if (e instanceof PortChangedError) setPortChanged(true);
    else setError(errorText(e));
    setDevice(null);
    setState("disconnected");
    refreshPorts();
  };

  const readDevice = async () => {
    setError(null);
    setFlash(IDLE);
    setPortChanged(false);
    try {
      setDevice(await flasher.connect(baudrate, chosenPort()));
      refreshPorts();
    } catch (e) {
      fail(e);
    }
  };

  const disconnect = async () => {
    await flasher.disconnect();
    setDevice(null);
    refreshPorts();
  };

  const install = async () => {
    if (!release) return;
    setError(null);
    setPortChanged(false);
    const entries = (files: FlashFile[]) => files.map((f) => ({ name: f.name, offset: f.offset, written: 0, total: f.size }));
    let files = release.files;
    setFlash({ phase: "downloading", files: entries(files), currentFile: 0, message: "Connecting to the device" });
    const progress = (index: number, written: number, patch: Partial<FlashState>) =>
      setFlash((p) => ({
        ...p,
        ...patch,
        currentFile: index,
        files: p.files.map((x, i) => (i === index ? { ...x, written } : x)),
      }));
    try {
      if (!device) setDevice(await flasher.connect(baudrate, chosenPort()));
      if (board.storage && files.some((f) => f.storage)) {
        const write =
          storageMode === "write" || (storageMode === "auto" && (eraseAll || !(await flasher.hasStorage(board.storage))));
        flasher.log("info", write ? "Storage files will be installed." : "Files on the device are kept.");
        if (!write) files = files.filter((f) => !f.storage);
        setFlash((p) => ({ ...p, files: entries(files) }));
      }
      const prepared: { file: Release["files"][number]; data: Uint8Array }[] = [];
      for (const [i, file] of files.entries()) {
        const message = `Downloading and checking ${file.name}`;
        const data = await fetchVerifiedFile(file, RELEASES, (received) =>
          progress(i, received, { phase: "downloading", message }),
        );
        prepared.push({ file, data });
      }
      setFlash({
        phase: "writing",
        files: entries(files),
        currentFile: 0,
        message: eraseAll ? "Erasing the flash, this takes a while" : "Writing to the device",
      });
      await flasher.flash(prepared, {
        eraseAll,
        baudrate,
        onProgress: (i, written, total) =>
          // esptool counts compressed bytes, the bar counts file bytes
          progress(i, total ? (written / total) * prepared[i].file.size : 0, {
            phase: "writing",
            message: `Writing ${prepared[i].file.name}`,
          }),
      });
      setFlash((p) => ({ ...p, phase: "done" }));
      setDevice(null);
      setState("disconnected");
      refreshPorts();
    } catch (e) {
      setFlash((p) => (e instanceof PortChangedError ? IDLE : { ...p, phase: "failed" }));
      await flasher.release();
      fail(e);
    }
  };

  const total = flash.files.reduce((a, f) => a + f.total, 0);
  const fraction = total ? flash.files.reduce((a, f) => a + f.written, 0) / total : 0;
  const percent = Math.floor(fraction * 100);

  const failed = flash.phase === "failed";
  const screen: ScreenState = {
    mode: failed ? "failed" : installing ? "progress" : "splash",
    version: release?.version ?? "",
    value: failed ? "FAILED" : `${percent}%`,
    label: failed ? "" : flash.phase === "writing" ? "WRITING" : "LOADING",
    fraction,
  };

  let status = "";
  if (!supported) status = "This browser cannot talk to USB devices. Open the page in Chrome or Edge on a computer.";
  else if (manifestError) status = manifestError;
  else if (error) status = error;
  else if (installing) status = `${flash.message}. Keep the cable plugged in.`;
  else if (flash.phase === "done") status = `Version ${release?.version} is installed. The device is restarting.`;
  else if (state === "connecting") status = "Connecting. Pick the device in the browser window if it asks.";
  else if (portChanged) status = "One more click: press Continue and pick USB JTAG/serial debug unit.";
  else if (device?.installedVersion) status = `Connected. The device has version ${device.installedVersion}.`;
  else if (device) status = "Connected. No known firmware found on the device.";
  const bad = !supported || Boolean(manifestError || error);

  const releases = manifest?.releases.filter((r) => r.board === board.id) ?? [];
  const help = [
    ["The browser shows no port", "The cable may only charge. Try another one, without a hub. Close other programs that use the board."],
    ["The board does not answer", board.boot],
    ["It does not start after an update", "Tick Erase everything first in Options and install again, or pick an older version there."],
    ["Writing stops halfway", "Set the speed to 115200 baud in Options."],
    [
      "qFlipper does not see the device",
      "It needs version 2.4.0-own.7. Close the app that runs on the device, unlock it if it has a PIN, and wait a few seconds. If PC Link in the menu of the device is off, turn it on.",
    ],
    ["qFlipper offers an update", "Skip it. That firmware is made for the original Flipper Zero. Updates for this device are on this page."],
  ];
  const storageFile = release?.files.find((f) => f.storage);

  return (
    <>
      <header className="top">
        <a href="#install" className="brand" aria-label="T-FLIPPER, to the top">
          <Logo />
          <DotText text="T-FLIPPER" className="wordmark" />
        </a>
        <nav>
          <a href="#controls">Controls</a>
          <a href="#theme">Theme</a>
          <a href="#help">Help</a>
        </nav>
      </header>

      <main>
        <section className="hero" id="install">
          <Stage board={board} screen={screen} panel={panelRef} />
          <div className="panel" ref={panelRef}>
            <h1>Flipper OS on your ESP32</h1>

            <fieldset disabled={busy}>
              <legend className="sr-only">Board</legend>
              <div className="switch">
                {BOARDS.map((b) => (
                  <label key={b.id}>
                    <input type="radio" name="board" checked={b === board} onChange={() => chooseBoard(b)} />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <ol className="steps">
              <li>
                <h2>Firmware</h2>
                <button className="button primary" onClick={install} disabled={!supported || !release || busy}>
                  {installing ? `Installing ${percent}%` : portChanged ? "Continue" : `Install ${release?.version ?? ""}`}
                </button>
                {installing && (
                  <div className="bar" role="progressbar" aria-label="Install progress" aria-valuenow={percent}>
                    <div style={{ transform: `scaleX(${fraction})` }} />
                  </div>
                )}
                <p className={bad ? "bad" : status ? "" : "dim"} role="status">
                  {status || "Plug the board in with a USB data cable first."}
                </p>
                {error && supported && <p className="dim">{board.boot}</p>}
              </li>
              <li>
                <h2>{board.storage ? "Files" : "SD card"}</h2>
                {board.storage ? (
                  <p className="dim">
                    Nothing to do: this board has no SD slot, its files{storageFile && ` (${megabytes(storageFile.size)})`} are
                    installed with the firmware.
                  </p>
                ) : (
                  <>
                    <a className="button" href={`${RELEASES}${release?.sdcard ?? "sdcard.zip"}`} download>
                      Download sdcard.zip{release?.sdcardSize ? `, ${megabytes(release.sdcardSize)}` : ""}
                    </a>
                    <p className="dim">Unpack it into the root of a FAT32 card and put the card in.</p>
                  </>
                )}
              </li>
              <li>
                <h2>qFlipper</h2>
                <p className="dim">Open it on this computer. The device shows up by itself.</p>
              </li>
            </ol>

            <details>
              <summary>Options</summary>
              <div className="options">
                <label>
                  <span>Version</span>
                  <select
                    value={release?.version ?? ""}
                    disabled={busy}
                    onChange={(e) => {
                      setRelease(releases.find((r) => r.version === e.target.value) ?? null);
                      setFlash(IDLE);
                      setError(null);
                    }}
                  >
                    {releases.map((r) => (
                      <option key={r.version} value={r.version}>
                        {r.version} ({r.channel})
                      </option>
                    ))}
                  </select>
                </label>
                {storageFile && (
                  <label>
                    <span>Files</span>
                    <select value={storageMode} disabled={busy} onChange={(e) => setStorageMode(e.target.value as StorageMode)}>
                      <option value="auto">Install if there are none</option>
                      <option value="write">Replace all files</option>
                      <option value="keep">Firmware only</option>
                    </select>
                  </label>
                )}
                <label>
                  <span>USB port</span>
                  <select value={portChoice} disabled={busy} onChange={(e) => setPortChoice(e.target.value)}>
                    <option value="auto">Ask every time</option>
                    {ports.map((p) => (
                      <option key={p.index} value={String(p.index)}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Speed</span>
                  <select value={baudrate} disabled={busy || Boolean(device)} onChange={(e) => setBaudrate(Number(e.target.value))}>
                    {BAUD_RATES.map((b) => (
                      <option key={b} value={b}>
                        {b} baud
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" checked={eraseAll} disabled={busy} onChange={(e) => setEraseAll(e.target.checked)} />
                  <span>
                    Erase everything first.{" "}
                    {board.storage ? "Settings and saved files are lost." : "Settings are lost, the SD card is not touched."}
                  </span>
                </label>
                <div className="links">
                  {device ? (
                    <button className="link" onClick={disconnect} disabled={busy}>
                      Disconnect
                    </button>
                  ) : (
                    <button className="link" onClick={readDevice} disabled={!supported || busy}>
                      Check the installed version
                    </button>
                  )}
                </div>
              </div>
            </details>
          </div>
        </section>

        <section className="band controls" id="controls">
          <h2>Controls</h2>
          <Drawing board={board.id} name={board.name} />
          <div className="groups">
            {board.controls.map((group) => (
              <dl key={group.part}>
                <h3>{group.part}</h3>
                {group.keys.map(([action, key]) => (
                  <div key={action}>
                    <dt>{action}</dt>
                    <dd>{key}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        </section>

        <section className="band" id="theme">
          <h2>Mr. Robot theme</h2>
          <ThemePreview />
          <div className="under">
            <p>
              Already in {board.storage ? "the installed files" : "sdcard.zip"}. Turn it on in Momentum &gt; Interface &gt;
              Graphics &gt; Asset Pack.
            </p>
            <a className="button" href={`${RELEASES}mrrobot-theme.zip`} download>
              Download the theme alone
            </a>
          </div>
        </section>

        <section className="band split" id="help">
          <div>
            <h2>Help</h2>
            {help.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <div>
            <h2>What's new</h2>
            {releases.slice(0, 4).map((r, i) => (
              <details key={r.version} open={i === 0}>
                <summary>
                  {r.version} <time>{r.date}</time>
                </summary>
                <ul>
                  {r.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </section>

        {logs.length > 0 && (
          <section className="band" id="log">
            <h2>Log</h2>
            {device && (
              <p>
                {device.chipDescription || device.chipName}, {device.mac}, {device.portLabel}
              </p>
            )}
            <div className="log" ref={logRef} tabIndex={0} aria-label="Log">
              {logs.map((l) => (
                <div key={l.id} className={l.level}>
                  <time>{l.time}</time>
                  {l.text}
                </div>
              ))}
            </div>
            <button
              className="link"
              onClick={() => navigator.clipboard.writeText(logs.map((l) => `${l.time} ${l.level} ${l.text}`).join("\n"))}
            >
              Copy log
            </button>
          </section>
        )}
      </main>

      <footer className="band">
        Based on Momentum for T-Embed by ElicoftZ and the ESP32 port by Sor3nt, GPLv3. Transmit only on frequencies and at power
        levels that are legal where you live.
      </footer>
    </>
  );
}
