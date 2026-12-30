/**
 * Started by GRT as a plugin (through capture.bat or capture.sh) with `--ipcport N` under Wine or
 * `--ipcfile <path>` on the Linux build. GRT only accepts the connection
 * for a few seconds after launching a plugin, so this connects at once and then relays bytes between GRT
 * and one client on a fixed local port, where the capture tool connects whenever it is ready.
 *
 * See docs/grt-ipc.md.
 */
import { appendFileSync } from 'node:fs';
import net from 'node:net';

export const BRIDGE_PORT = 47321;
const LOG_FILE = '/tmp/gordons-legacy-grt-bridge.log';

function log(message: string): void {
  appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}\n`);
}

function main(): void {
  // Under Windows GRT passes a TCP port ("--ipcport N"); under Linux, a path to a Unix
  // domain socket ("--ipcfile /tmp/....ipc"), quoted and possibly fused into one argument.
  const match = /--ipc(?:port|file)[= ]+"?([^"\s]+)"?/.exec(process.argv.slice(2).join(' '));
  const address = match?.[1];
  if (!address) {
    log(`no --ipcport/--ipcfile in ${process.argv.slice(2).join(' ')}`);
    process.exit(1);
  }

  let client: net.Socket | undefined;
  const grt = /^\d+$/.test(address)
    ? net.connect(Number(address), '127.0.0.1', () => log(`connected to GRT on port ${address}`))
    : net.connect({ path: address }, () => log(`connected to GRT on socket ${address}`));
  grt.on('data', (data) => client?.write(data));
  grt.on('close', () => {
    log('GRT closed the connection');
    process.exit(0);
  });
  grt.on('error', (error) => {
    log(`GRT connection error: ${error.message}`);
    process.exit(1);
  });

  net
    .createServer((socket) => {
      client?.destroy();
      client = socket;
      log('capture client connected');
      socket.on('data', (data) => grt.write(data));
      socket.on('close', () => {
        if (client === socket) client = undefined;
      });
    })
    .listen(BRIDGE_PORT, '127.0.0.1');
}

if (import.meta.main) main();
