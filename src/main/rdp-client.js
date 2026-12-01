const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const { RDP_LOCAL_PORT } = require('./constants');

/**
 * Platform-specific RDP client definitions.
 *
 * Each client describes:
 *  - name:        friendly name shown to the user
 *  - command:     executable to spawn
 *  - args:        builds arguments for the RDP destination
 *  - processName: name used to detect whether the session is still running
 *
 * The session is tracked by polling for the process name rather than the
 * spawned child's exit, because some clients (mstsc, Remmina) can hand the
 * connection off to another instance and exit immediately.
 */
const WINDOWS_CLIENTS = [
  {
    name: 'Remote Desktop Connection',
    command: 'mstsc.exe',
    args: (destination) => [`/v:${destination}`],
    processName: 'mstsc.exe'
  }
];

// Checked in order: Remmina first, then FreeRDP. Debian 13+/newer distros
// ship FreeRDP 3 as "xfreerdp3", older ones as "xfreerdp".
const LINUX_CLIENTS = [
  {
    name: 'Remmina',
    command: 'remmina',
    args: (destination) => ['-c', `rdp://${destination}`],
    processName: 'remmina'
  },
  ...['xfreerdp', 'xfreerdp3'].map((command) => ({
    name: 'FreeRDP',
    command,
    // There is no terminal to answer FreeRDP's certificate prompt, so trust the
    // remote certificate on first use and verify it on later connections.
    args: (destination) => [`/v:${destination}`, '/cert:tofu', '/dynamic-resolution'],
    processName: command
  }))
];

/**
 * Find an executable on PATH without going through a shell.
 * @param {string} command
 * @returns {string|null} absolute path, or null if not found
 */
function findExecutable(command) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, command);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // not here, keep looking
    }
  }
  return null;
}

/**
 * Pick the RDP client to use on this machine.
 * @returns {{name: string, command: string, args: string[], processName: string}|null}
 */
function resolveRdpClient(destination = `localhost:${RDP_LOCAL_PORT}`) {
  if (process.platform === 'win32') {
    // mstsc.exe ships with Windows and lives in System32, always on PATH.
    const client = WINDOWS_CLIENTS[0];
    return { ...client, args: client.args(destination) };
  }

  for (const client of LINUX_CLIENTS) {
    const resolved = findExecutable(client.command);
    if (resolved) {
      return { ...client, command: resolved, args: client.args(destination) };
    }
  }
  return null;
}

/**
 * Message shown when no supported RDP client is installed.
 */
function noRdpClientMessage() {
  return 'No RDP client found. Install Remmina (e.g. "sudo apt install remmina") '
    + 'or FreeRDP (e.g. "sudo apt install freerdp3-x11"). The tunnel is still running - '
    + `you can connect manually to localhost:${RDP_LOCAL_PORT}.`;
}

/**
 * Check whether a process with the given name is running.
 * @param {string} processName
 * @param {(error: Error|null, isRunning: boolean) => void} callback
 */
function isProcessRunning(processName, callback) {
  if (process.platform === 'win32') {
    exec(`tasklist /FI "IMAGENAME eq ${processName}" /FO CSV /NH`, (error, stdout) => {
      if (error) {
        callback(error, false);
        return;
      }
      callback(null, stdout.includes(processName));
    });
    return;
  }

  // pgrep exits 1 when nothing matches - that is "not running", not an error.
  exec(`pgrep -x ${processName}`, (error) => {
    if (!error) {
      callback(null, true);
    } else if (error.code === 1) {
      callback(null, false);
    } else {
      callback(error, false);
    }
  });
}

function openRdpClient(client) {
  return new Promise((resolve, reject) => {
    const child = spawn(client.command, client.args, { detached: true, stdio: 'ignore' });
    child.on('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

module.exports = { openRdpClient, resolveRdpClient, noRdpClientMessage, isProcessRunning, findExecutable };
