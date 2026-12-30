#!/bin/sh
# Prepares a private copy of GRT for capturing reference results. Never touches the original install.
#
#   tools/grt-capture/setup.sh [path to the GRT install]
#
# Creates, under ~/.cache/gordons-legacy:
#   grt/   a copy of GRT, with the capture plugin installed
#   wine/  a dedicated Wine prefix, when the install is the Windows build and Wine is present
#
# The install is recognised by its program: GordonsReloadingTool.exe runs under Wine, the 32-bit ELF
# runs natively on an i386 compatibility stack (glibc, libstdc++, gtk2; the manual's package list).
set -eu

GRT_SOURCE=${1:-$HOME/Documents/Reloading/GRT}
CACHE=$HOME/.cache/gordons-legacy
TOOL_DIR=$(cd "$(dirname "$0")" && pwd)
NODE=${NODE:-$(command -v node)}

if [ "$("$NODE" -p 'process.features.typescript')" = "false" ]; then
  echo "$NODE can't run TypeScript. Set NODE to an official Node.js 24 build (see docs/development.md)." >&2
  exit 1
fi

if [ -f "$GRT_SOURCE/GordonsReloadingTool.exe" ]; then
  PROGRAM=GordonsReloadingTool.exe
elif [ -f "$GRT_SOURCE/GordonsReloadingTool" ]; then
  PROGRAM=GordonsReloadingTool
else
  echo "Neither GordonsReloadingTool.exe nor GordonsReloadingTool in $GRT_SOURCE." >&2
  exit 1
fi

if [ ! -f "$CACHE/grt/$PROGRAM" ]; then
  echo "Copying $GRT_SOURCE to $CACHE/grt"
  cp -a "$GRT_SOURCE" "$CACHE/grt"
fi

# GRT starts the plugin at launch with its listening address ("ipcport N" under Wine, "ipcfile
# /tmp/…ipc" on Linux). Under Wine it runs a batch file, whose
# "start /unix" launches the bridge as a Linux process; natively, a shell script does the same
# by running the bridge directly. setup.sh writes the launcher with this machine's paths.
PLUGIN_DIR=$CACHE/grt/plugins/GLCapture
mkdir -p "$PLUGIN_DIR"
cp "$TOOL_DIR/plugin/com.grt.plugin.xml" "$PLUGIN_DIR/"
if [ "$PROGRAM" = "GordonsReloadingTool.exe" ]; then
  printf '@echo off\r\nstart /unix %s %s %%*\r\n' "$NODE" "$TOOL_DIR/bridge.ts" > "$PLUGIN_DIR/capture.bat"
  chmod +x "$PLUGIN_DIR/capture.bat"
else
  printf '#!/bin/sh\nexec %s %s "$@"\n' "$NODE" "$TOOL_DIR/bridge.ts" > "$PLUGIN_DIR/capture.sh"
  chmod +x "$PLUGIN_DIR/capture.sh"
  # Three of GRT's libraries declare an executable stack, which glibc >= 2.41 refuses.
  python3 "$TOOL_DIR/clear-execstack.py" "$CACHE"/grt/libs/*.so
fi

if [ "$PROGRAM" = "GordonsReloadingTool.exe" ]; then
  if ! [ -f "$CACHE/wine/system.reg" ]; then
    echo "Creating the Wine prefix $CACHE/wine"
    WINEPREFIX=$CACHE/wine WINEDEBUG=-all xvfb-run -a wineboot -i
  fi
fi
echo "Ready ($PROGRAM). Run tools/grt-capture/run.sh to capture reference results."
