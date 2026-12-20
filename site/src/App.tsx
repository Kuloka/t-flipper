import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Check from "./components/Check";
import DotText from "./components/DotText";
import Features from "./components/Features";
import Front, { LiveScreen } from "./components/Front";
import Lights from "./components/Lights";
import Logo from "./components/Logo";
import Pad from "./components/Pad";
import PcDeck from "./components/PcDeck";
import Screens from "./components/Screens";
import Store from "./components/Store";
import ThemeEditor from "./components/ThemeEditor";
import ThemePreview from "./components/ThemePreview";
import Wave from "./components/Wave";
import Wiring from "./components/Wiring";
import Stage, { type ScreenState } from "./device/Stage";
import { BOARDS, customBoard, type Board } from "./devices";
import { world } from "./flipper/demo";
import { BOARD_CONFIG_OFFSET, buildBoardConfig, checkConfig, DEFAULT_CONFIG, PANELS, type BoardConfig } from "./services/boardConfig";
import { device as link } from "./services/device";
import { flasher, PortChangedError, serialSupported, type PortEntry } from "./services/flasher";
import { fetchVerifiedFile, loadManifest } from "./services/releases";
import { PACKS, type Pack } from "./themes";
import { useXmas, xmas } from "./xmas";
import type { DeviceInfo, FlashFile, FlashState, LogEntry, Manifest, Release } from "./types";

const IDLE: FlashState = { phase: "idle", files: [], currentFile: 0, message: "" };
const RELEASES = `${import.meta.env.BASE_URL}releases/`;
const BAUD_RATES = [115200, 460800, 921600];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** What to do with the files on a board that keeps them in flash instead of on an SD card. */
type StorageMode = "auto" | "write" | "keep";

/** Choices that survive a reload, unless storage is blocked. */
const saved = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* lasts until the page is closed */
  }
};
const savedConfig = (): BoardConfig => {
  try {
    const config = { ...DEFAULT_CONFIG, ...JSON.parse(saved("screen") ?? "{}") };
    return PANELS[config.panel] ? config : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG;
  }
};
/** The record that describes the screen, as one more file to write. */
const configFile = (config: BoardConfig | null): { file: FlashFile; data: Uint8Array } => {
  const data = buildBoardConfig(config);
  return { file: { name: "screen settings", offset: BOARD_CONFIG_OFFSET, url: "", sha256: "", size: data.length }, data };
};
/** The first version that reads it. */
const READS_CONFIG = 8;
const ownNumber = (version: string) => Number(/own\.(\d+)/.exec(version)?.[1] ?? 0);
const releasesFor = (m: Manifest | null, board: Board) =>
  m?.releases.filter((r) => r.board === (board.files ?? board.id) && (!board.custom || ownNumber(r.version) >= READS_CONFIG)) ?? [];
const newest = (m: Manifest | null, board: Board) => {
  const own = releasesFor(m, board);
  return own.find((r) => r.channel === "stable") ?? own[0] ?? null;
};
const TABS = [
  ["install", "Install", "Plug in, click, done"],
  ["apps", "Apps", "Apps without taking the card out"],
  ["theme", "Your theme", "Your own theme from any GIF"],
] as const;
type Tab = (typeof TABS)[number][0];
/** The start of a note, up to the first stop. */
const headline = (note: string) => note.split(/(?<=\w)(?:: |\. |, )/)[0];
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [config, setConfig] = useState(savedConfig);
  const custom = useMemo(() => customBoard(PANELS[config.panel]), [config.panel]);
  const boards = [...BOARDS, custom];
  const [boardId, setBoardId] = useState(() => saved("board") ?? BOARDS[0].id);
  const board = boards.find((b) => b.id === boardId) ?? BOARDS[0];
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
  const christmas = useXmas();
  const [chosenPack, setPack] = useState<Pack | null>(null);
  const pack = chosenPack ?? (christmas ? "christmas" : "robot");
  const [tab, setTab] = useState<Tab>("install");
  /** Files are on their way to a device. */
  const [copying, setCopying] = useState(false);
  /** The group of controls under the pointer. */
  const [group, setGroup] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);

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
        setRelease(newest(m, board));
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
    // Runs once; `board` is the saved choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshPorts]);

  // The colour chosen on the device is the colour of the page.
  useEffect(() => {
    world.onColor = (hex) => document.documentElement.style.setProperty("--accent", hex);
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  const supported = serialSupported();
  const installing = !["idle", "done", "failed"].includes(flash.phase);
  const busy = installing || copying || ["connecting", "flashing", "verifying"].includes(state);

  // Closing the tab while writing leaves the device without a firmware, or with half a file.
  useEffect(() => {
    if (!installing && !copying) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [installing, copying]);

  const chooseBoard = (next: Board) => {
    setBoardId(next.id);
    setRelease(newest(manifest, next));
    setFlash(IDLE);
    setError(null);
    setPortChanged(false);
    save("board", next.id);
  };
  const changeConfig = (next: BoardConfig) => {
    setConfig(next);
    save("screen", JSON.stringify(next));
  };
  const choosePanel = (panel: number) => {
    changeConfig({ ...config, panel, invert: PANELS[panel].invert, bgr: PANELS[panel].bgr });
    chooseBoard(custom);
    document.querySelector("#install")!.scrollIntoView();
  };

  const openTab = (next: Tab) => {
    setTab(next);
    document.querySelector("#install")!.scrollIntoView();
  };

  const chosenPort = () => (portChoice === "auto" ? null : (ports[Number(portChoice)]?.port ?? null));

  const fail = (e: unknown) => {
    if (e instanceof PortChangedError) setPortChanged(true);
    else setError(errorText(e));
    setDevice(null);
    setState("disconnected");
    refreshPorts();
  };

  /** Connects and turns the page to the board that answered. @returns whether another one was chosen. */
  const connect = async () => {
    const info = await flasher.connect(baudrate, chosenPort());
    setDevice(info);
    const found = boards.find((b) => b.id === info.board);
    if (!found || found === board) return false;
    chooseBoard(found);
    return true;
  };

  const readDevice = async () => {
    setError(null);
    setFlash(IDLE);
    setPortChanged(false);
    try {
      await link.disconnect();
      await connect();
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
    // A board that was home-made before has to forget its screen, so the blank record is written too.
    const settings = board.files || board.readsScreen ? configFile(board.custom ? config : null) : null;
    const extra = settings && ownNumber(release.version) >= READS_CONFIG ? [settings] : [];
    setFlash({ phase: "downloading", files: entries(files), currentFile: 0, message: "Connecting to the device" });
    const progress = (index: number, written: number, patch: Partial<FlashState>) =>
      setFlash((p) => ({
        ...p,
        ...patch,
        currentFile: index,
        files: p.files.map((x, i) => (i === index ? { ...x, written } : x)),
      }));
    try {
      await link.disconnect(); // it may hold the port
      let info = device;
      if (!info) {
        if (await connect()) return; // the wrong board was chosen: a second click installs on the right one
        info = flasher.info;
      }
      const needed = board.flashMB ?? 16;
      if (info?.flashSizeBytes && info.flashSizeBytes !== needed * 1048576)
        throw new Error(`This board has ${info.flashSizeBytes / 1048576} MB of flash, the files for the ${board.name} need ${needed} MB.`);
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
      prepared.push(...extra);
      prepared.sort((a, b) => Number(a.file.offset) - Number(b.file.offset)); // the order of writing, for the progress
      setFlash({
        phase: "writing",
        files: entries(prepared.map((p) => p.file)),
        currentFile: 0,
        message: eraseAll ? "Erasing the flash, this takes a while" : "Writing to the device",
      });
      await flasher.flash(prepared, {
        eraseAll,
        baudrate,
        flashMB: board.flashMB ?? 16,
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
  else if (device && device.board === board.id) status = `Found a ${board.name}${device.installedVersion ? ` with version ${device.installedVersion}` : ""}.${release ? " Press Install." : ""}`;
  else if (device?.installedVersion) status = `Connected. The device has version ${device.installedVersion}.`;
  else if (device) status = "Connected, but nothing on the board tells its type. Choose it in the list.";
  else if (manifest && !release) status = `No release for the ${board.name} yet. The firmware builds, but has not run on a real one.`;
  else if (ports.length) status = "A board is plugged in.";
  const bad = !supported || Boolean(manifestError || error);

  const releases = releasesFor(manifest, board);
  const wrongPins = board.custom && checkConfig(config);
  const help = [
    ["The browser shows no port", "The cable may only charge. Try another one, without a hub. Close other programs that use the board."],
    ["The board does not answer", board.boot],
    ["It does not start after an update", "Tick Erase everything first in Options and install again, or pick an older version there."],
    ["Writing stops halfway", "Set the speed to 115200 baud in Options."],
    [
      "qFlipper does not see the device",
      "Install 2.4.0-own.8: in own.7 the automatic switch did not work. Close the app that runs on the device, unlock it if it has a PIN, and wait a few seconds. If PC Link in the menu of the device is off, turn it on.",
    ],
    [
      "The device restarts by itself",
      "Since own.8 it says so after the restart and writes the reason to crash_log.txt. Send that file with a bug report, then the cause can be found.",
    ],
    ["The Mr. Robot theme does not show up", "Before own.8 the firmware could not read it. Update, and replace the MrRobot folder in asset_packs on the SD card with the new one."],
    [
      "Apps or a theme cannot be copied",
      "The port belongs to one program at a time: close qFlipper and t-flipper-pc, then press Connect the device. It has to run T-FLIPPER, be unlocked and have a card in.",
    ],
    ["qFlipper offers an update", "Skip it. That firmware is made for the original Flipper Zero. Updates for this device are on this page."],
  ];
  const storageFile = release?.files.find((f) => f.storage);

  return (
    <>
      <header className="top" id="top">
        <a href="#top" className="brand" aria-label="T-FLIPPER, to the top">
          <Logo />
          <DotText text="T-FLIPPER" className="wordmark" />
        </a>
        <nav>
          <a href="#install">Install</a>
          <a href="#inside">Inside</a>
          <a href="#features">Features</a>
          <a href="#screens">Screens</a>
          <a href="#controls">Controls</a>
          <a href="#theme">Theme</a>
          <a href="#pc">PC Deck</a>
          <a href="#help">Help</a>
          <a href="https://github.com/Kuloka/t-flipper">GitHub</a>
          <button className="snow" aria-pressed={christmas} aria-label="Christmas look" title="Christmas look" onClick={() => xmas.set(!christmas)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <path key={a} d="M12 12V2M9 3.5L12 6.5L15 3.5" transform={`rotate(${a} 12 12)`} />
              ))}
            </svg>
          </button>
        </nav>
      </header>

      <main>
        <div className="show">
          <div className="track">
            <Stage board={board} screen={screen} panel={panelRef} steps={stepsRef} />
          </div>
          {christmas && <Lights />}
          <section className="hero">
            <div className="intro" ref={panelRef}>
              <h1>
                Flipper OS
                <br />
                on your ESP32
              </h1>
              <div>
                <button
                  className="button primary"
                  disabled={!supported || !release || busy || Boolean(wrongPins)}
                  onClick={() => {
                    setTab("install");
                    document.querySelector("#install")!.scrollIntoView();
                    install();
                  }}
                >
                  {installing ? `Installing ${percent}%` : release || !manifest ? `Install on ${board.name}` : "Not released yet"}
                </button>
                <a className="button" href="#install">
                  Other board
                </a>
              </div>
            </div>
          </section>
          <section id="install">
          <div className="panel">
            <div className="bar-top">
              <h2>{TABS.find(([id]) => id === tab)![2]}</h2>
              <div className="tabs" role="group" aria-label="What to do">
                {TABS.map(([id, label]) => (
                  <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              <Pad busy={busy} />
            </div>

            <div hidden={tab !== "apps"}>
              <Store zipUrl={`${RELEASES}${release?.sdcard ?? "sdcard.zip"}`} busy={busy} onWork={setCopying} />
            </div>
            <div hidden={tab !== "theme"}>
              <ThemeEditor shown={tab === "theme"} busy={busy} onWork={setCopying} />
            </div>

            <div className="install" hidden={tab !== "install"}>
            <fieldset className="boards" disabled={busy}>
              <legend>Board</legend>
              <div className="switch">
                {boards.map((b) => (
                  <label key={b.id}>
                    <input type="radio" name="board" checked={b === board} onChange={() => chooseBoard(b)} />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
              {supported && (
                <button type="button" className="link" onClick={readDevice}>
                  Find out by USB
                </button>
              )}
            </fieldset>

            {board.custom && (
              <fieldset className="own-screen" disabled={busy}>
                <Wiring config={config} onChange={changeConfig} />
              </fieldset>
            )}

            <ol className="steps">
              <li>
                <h2>Firmware</h2>
                <button className="button primary" onClick={install} disabled={!supported || !release || busy || Boolean(wrongPins)}>
                  {installing ? `Installing ${percent}%` : portChanged ? "Continue" : release || !manifest ? `Install ${release?.version ?? ""}` : "Not released yet"}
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
                {flash.phase === "done" && (
                  <Check board={board.files ?? board.id} name={board.name} version={release?.version} inFlash={Boolean(board.storage)} busy={busy} onWork={setCopying} />
                )}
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
                      sdcard.zip{release?.sdcardSize ? `, ${megabytes(release.sdcardSize)}` : ""}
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

            {release && flash.phase !== "done" && (
              <div className="fresh">
                <h2>New in {release.version}</h2>
                <ul>
                  {release.notes.slice(0, 3).map((n) => (
                    <li key={n} title={n}>
                      {headline(n)}
                    </li>
                  ))}
                </ul>
                <a className="link" href="#help">
                  All changes
                </a>
              </div>
            )}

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
                  {supported && flash.phase !== "done" && (
                    <Check board={board.files ?? board.id} name={board.name} inFlash={Boolean(board.storage)} busy={busy} onWork={setCopying} />
                  )}
                </div>
              </div>
            </details>
            </div>
          </div>
          </section>

          <section id="inside" aria-label={`Inside the ${board.name}`} ref={stepsRef}>
            {board.parts.map((p) => (
              <div className="step" key={p.title}>
                <div className="caption">
                  <h2>{p.title}</h2>
                  <p className="chip">{p.chip}</p>
                  <p>{p.text}</p>
                </div>
              </div>
            ))}
          </section>
        </div>

        <section className="band lit" id="features">
          <h2>What it does</h2>
          <Features board={board.id} onStart={() => window.scrollTo({ top: 0 })} />
          <p className="under">Click one to try it on the device at the top. These are demos made for this page.</p>
        </section>

        <section className="band" id="screens">
          <h2>One firmware, any screen</h2>
          <Screens chosen={board.custom ? config.panel : null} onChoose={choosePanel} />
          <p className="under">
            For an ESP32-S3 with your own screen: pick the panel, type the pins, install. The size is not compiled in, the firmware
            reads it when it starts.
          </p>
        </section>

        <section className={`band controls ${board.custom ? "no-drawing" : ""}`} id="controls">
          <h2>Controls</h2>
          {!board.custom && (
            <Front board={board.id} name={board.name} active={group}>
              <LiveScreen key={board.id} {...board.screen} />
            </Front>
          )}
          <div className="groups">
            {board.controls.map((g) => (
              <dl key={g.part} onPointerEnter={() => setGroup(g.part)} onPointerLeave={() => setGroup("")}>
                <h3>{g.part}</h3>
                {g.keys.map(([action, key]) => (
                  <div key={action}>
                    <dt>{action}</dt>
                    <dd>{key}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        </section>

        <section className="band lit" id="theme">
          <div className="bar-top">
            <h2>{PACKS[pack].name} theme</h2>
            <div className="tabs" role="group" aria-label="Themes">
              {(Object.keys(PACKS) as Pack[]).map((p) => (
                <button key={p} aria-pressed={p === pack} onClick={() => setPack(p)}>
                  {PACKS[p].name}
                </button>
              ))}
            </div>
          </div>
          <ThemePreview key={pack} pack={pack} />
          <div className="under">
            <p>
              Already in {board.storage ? "the installed files" : "sdcard.zip"}. Turn it on in Momentum &gt; Interface &gt;
              Graphics &gt; Asset Pack.
            </p>
            <div className="row">
              <button className="button" onClick={() => openTab("theme")}>
                Make your own
              </button>
              <a className="button" href={`${RELEASES}${PACKS[pack].file}`} download>
                Download this one
              </a>
            </div>
          </div>
        </section>

        <section className="band pc" id="pc">
          <Front board={board.custom ? "t-display-s3" : board.id} name={board.name}>
            <PcDeck />
          </Front>
          <div>
            <h2>PC Deck</h2>
            <p>
              Plug the device into a computer and open PC Deck in its menu. {board.id === "t-embed-cc1101" ? "The wheel" : "Up and down"} changes the
              volume, OK pauses, holding OK skips the track. This needs nothing on the computer.
            </p>
            <p>
              For the track and the load, start t-flipper-pc on Windows. It is one readable script, installs nothing and sends nothing to the
              network.
            </p>
            <a className="button" href={`${import.meta.env.BASE_URL}t-flipper-pc.cmd`} download>
              Download t-flipper-pc
            </a>
            <p className="dim">
              Close qFlipper first: only one program can hold the port. The temperature of the processor shows on the PCs that tell it.
            </p>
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

      <footer>
        <Wave text="T-FLIPPER" />
        <p>
        Based on Momentum for T-Embed by ElicoftZ and the ESP32 port by Sor3nt, GPLv3. Transmit only on frequencies and at power
        levels that are legal where you live.
        </p>
        <p className="row">
          <a href="https://github.com/Kuloka/t-flipper">Source on GitHub</a>
          <a href="https://github.com/Kuloka/t-flipper/issues">Report a bug</a>
        </p>
      </footer>
    </>
  );
}
