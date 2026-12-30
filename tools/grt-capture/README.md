# grt-capture

Captures the results of the original Gordon's Reloading Tool (GRT) for load files, as reference data
for Gordon's Legacy's engine. Maintainer tool: it needs a GRT install, which can no longer be downloaded.

It runs a private copy of GRT headless (Xvfb), with a small plugin that gives access to GRT's
plugin IPC (see [docs/grt-ipc.md](../../docs/grt-ipc.md)), opens each load, and writes GRT's results and
curve to a JSON file. Either build runs: the 32-bit Linux build natively, the Windows build under Wine.

## Requirements

- The Linux build: an i386 compatibility stack (`glibc.i686`, `libstdc++.i686`, `gtk2.i686`,
  `libcurl.i686` on Fedora) and `Xvfb`. The Windows build: Wine with 32-bit support (`wine32`), `Xvfb`.
- On the Linux build, GRT talks to its plugins through a Unix domain socket (`--ipcfile <path>`), so the
  bridge connects by path when given one. Three of GRT's libraries (`confrmwrk.so`, `guifrmwrk.so`,
  `sslsocket.so`) declare an executable stack, which glibc ≥ 2.41 refuses; clear the flag once per
  private copy with `tools/grt-capture/clear-execstack.py` (setup.sh does this).
- An official Node.js 24 build, which runs TypeScript (Debian's doesn't; see
  [docs/development.md](../../docs/development.md)). Point `NODE` at it.

## Use

```sh
export NODE=~/.local/opt/node-v24.21.0-linux-x64/bin/node
tools/grt-capture/setup.sh ~/Documents/Reloading/GRT      # once
tools/grt-capture/run.sh capture --out <directory> <file.grtload>...
tools/grt-capture/run.sh sweep [--fields MaxPressure,MuzzleVelocity] <base.grtload> Ba=3.0,3.2 mc=0.38,0.40
```

`sweep` varies one input at a time around a base load and prints GRT's results as a table, to study the
model. `compare.ts` checks the GRT Traditional engine against captured references, for load files
that can't be committed:

```sh
tools/grt-capture/run.sh capture --out ~/.cache/gordons-legacy/references/mine my-loads/*.grtload
$NODE tools/grt-capture/compare.ts --references ~/.cache/gordons-legacy/references/mine my-loads/*.grtload
```

`setup.sh` copies GRT to `~/.cache/gordons-legacy/grt`, installs the plugin into the copy and creates a
Wine prefix in `~/.cache/gordons-legacy/wine` (Windows build only). The original install is never modified.

## First run of the Linux build

GRT shows two dialogs on its first start, and both block everything until dismissed (a bare Xvfb has
no window manager to focus them; run openbox alongside and click by absolute coordinates):

- the EULA — tick "Understood & accepted" and click OK; Return is *Cancel*, and cancelling exits GRT
  with 0;
- the window arrangement dialog — tick "do not display again" and click Skip.

On the CT 101 oracle (GRT 2040 under `/opt/grt`) the capture runs by hand: GRT under Xvfb `:91`, the
dialogs dismissed, then `capture.ts` against the bridge. GRT loads `./guifrmwrk.so` from its working
directory before `libs/`, so start it with the libraries symlinked into the directory and
`LD_LIBRARY_PATH` pointing at `libs/`.

## Files

| File | Role |
|---|---|
| `setup.sh` | One-time preparation. |
| `run.sh` | Starts GRT on a private X display, runs `capture.ts`, stops GRT. |
| `plugin/com.grt.plugin.xml` | Plugin manifest; GRT starts `capture.bat`, which `setup.sh` writes. |
| `bridge.ts` | Started by GRT through the plugin; holds the IPC connection and relays it on port 47321. |
| `grt-ipc-client.ts` | Typed client for GRT's IPC commands. |
| `simulate.ts` | Runs one load text through GRT; edits input values. |
| `capture.ts` | Loads each file in GRT and writes the reference JSON (`GrtReference`). |
| `sweep.ts` | Varies inputs one at a time and tabulates GRT's results. |
| `compare.ts` | Compares the engine with captured references (no GRT needed). |
| `curve-diff.ts` | Diffs the engine's curve against a captured reference point by point, for outliers `compare.ts` flags (no GRT needed). |

Each load is simulated from a working copy with the ladder disabled and the first curve selected, so the
results belong to the load's own charge; the reference file lists these changes.
