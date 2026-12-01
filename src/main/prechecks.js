const net = require('net');
const { checkTeleportTarget } = require('./teleport');
const { checkCloudflaredInstalled } = require('./cloudflared-checker');
const { verifyDns } = require('./dns-verifier');
const { resolveRdpClient, findExecutable } = require('./rdp-client');
const { configManager } = require('./config-manager');
const { processManager } = require('./process-manager');
const { RDP_LOCAL_PORT, CLOUDFLARED_DOWNLOAD_URL } = require('./constants');

/**
 * Startup / on-demand environment checks.
 *
 * Each check returns:
 *   {
 *     id:       stable identifier used by the UI
 *     label:    short title
 *     status:   'ok' | 'warn' | 'fail' | 'skip'
 *     message:  one-line result
 *     fix?:     { text?, commands?: string[], links?: {label, url}[], action?: 'hostname',
 *                 guide?: <admin guide step id>, guideText? }
 *   }
 *
 * 'fail' means the app cannot do its job until it is fixed and opens the setup
 * helper on launch. 'warn' is informational and only shows a banner.
 */

const CLOUDFLARE_DOCS_URL =
  'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/';

/**
 * Detect the Linux package manager so install commands can be tailored.
 * @returns {'apt'|'dnf'|'pacman'|'zypper'|null}
 */
function detectPackageManager() {
  if (process.platform !== 'linux') {
    return null;
  }
  for (const pm of ['apt', 'dnf', 'pacman', 'zypper']) {
    if (findExecutable(pm)) {
      return pm;
    }
  }
  return null;
}

function debArch() {
  return { x64: 'amd64', arm64: 'arm64', arm: 'arm', ia32: '386' }[process.arch] || 'amd64';
}

function rpmArch() {
  return { x64: 'x86_64', arm64: 'aarch64' }[process.arch] || 'x86_64';
}

/**
 * Install instructions for cloudflared on this platform.
 */
function cloudflaredFix(pm) {
  const links = [
    { label: 'cloudflared downloads', url: CLOUDFLARE_DOCS_URL },
    { label: 'GitHub releases', url: CLOUDFLARED_DOWNLOAD_URL }
  ];

  if (process.platform === 'win32') {
    return {
      text: 'Install cloudflared with winget, or download the MSI installer. Restart this app afterwards so it sees the updated PATH.',
      commands: ['winget install --id Cloudflare.cloudflared'],
      links
    };
  }

  const releaseBase = 'https://github.com/cloudflare/cloudflared/releases/latest/download';
  const byPm = {
    apt: [
      `curl -fL -o /tmp/cloudflared.deb ${releaseBase}/cloudflared-linux-${debArch()}.deb`,
      'sudo apt install /tmp/cloudflared.deb'
    ],
    dnf: [`sudo dnf install ${releaseBase}/cloudflared-linux-${rpmArch()}.rpm`],
    zypper: [`sudo zypper install ${releaseBase}/cloudflared-linux-${rpmArch()}.rpm`],
    pacman: ['sudo pacman -S cloudflared']
  };

  return {
    text: 'Install cloudflared from Cloudflare\'s release packages, then re-check.',
    commands: byPm[pm] || [],
    links
  };
}

/**
 * Install instructions for an RDP client on this platform.
 */
function rdpFix(pm, teleport) {
  if (process.platform === 'win32') {
    return {
      text: 'Remote Desktop Connection (mstsc.exe) normally ships with Windows. If it is missing, add it under Settings → System → Optional features.'
    };
  }

  const byPm = {
    apt: ['sudo apt install remmina remmina-plugin-rdp'],
    dnf: ['sudo dnf install remmina remmina-plugins-rdp'],
    zypper: ['sudo zypper install remmina remmina-plugin-rdp'],
    pacman: ['sudo pacman -S remmina freerdp']
  };

  return {
    text: teleport ? 'Install Remmina (preferred) or FreeRDP.'
      : `Install Remmina (preferred) or FreeRDP. You can also connect manually to localhost:${RDP_LOCAL_PORT}.`,
    commands: byPm[pm] || [],
    links: [{ label: 'Remmina website', url: 'https://remmina.org/how-to-install-remmina/' }]
  };
}

async function checkCloudflared(pm) {
  const result = await checkCloudflaredInstalled();
  if (result.installed) {
    return {
      id: 'cloudflared',
      label: 'cloudflared',
      status: 'ok',
      message: result.version
    };
  }
  return {
    id: 'cloudflared',
    label: 'cloudflared',
    status: 'fail',
    message: 'cloudflared was not found on your PATH.',
    fix: cloudflaredFix(pm)
  };
}

function checkRdpClient(pm, teleport) {
  const client = resolveRdpClient();
  if (client && (process.platform !== 'win32' || findExecutable(client.command))) {
    return {
      id: 'rdp',
      label: 'RDP client',
      status: 'ok',
      message: `${client.name} (${client.command})`
    };
  }
  return {
    id: 'rdp',
    label: 'RDP client',
    status: 'fail',
    message: process.platform === 'win32'
      ? 'Remote Desktop Connection (mstsc.exe) was not found.'
      : 'Neither Remmina nor FreeRDP (xfreerdp / xfreerdp3) was found.',
    fix: rdpFix(pm, teleport)
  };
}

function checkHostname(hostname) {
  if (hostname) {
    return {
      id: 'hostname',
      label: 'Tunnel hostname',
      status: 'ok',
      message: hostname
    };
  }
  return {
    id: 'hostname',
    label: 'Tunnel hostname',
    status: 'fail',
    message: 'No tunnel hostname has been set up yet.',
    fix: {
      text: 'Enter the public hostname of your Cloudflare tunnel (for example username-business.yourdomain.com). '
        + 'If someone set this up for you, use the hostname they gave you.',
      action: 'hostname',
      guide: 'overview',
      guideText: 'Tunnel not set up in Cloudflare yet? '
    }
  };
}

async function checkDns(hostname) {
  if (!hostname) {
    return {
      id: 'dns',
      label: 'DNS',
      status: 'skip',
      message: 'Waiting for a hostname.'
    };
  }

  const result = await verifyDns(hostname);

  if (result.success && result.isCloudflare) {
    return { id: 'dns', label: 'DNS', status: 'ok', message: result.message };
  }

  return {
    id: 'dns',
    label: 'DNS',
    status: 'warn',
    message: result.success
      ? `${hostname} does not resolve to Cloudflare (${result.addresses.join(', ')}).`
      : `Could not resolve ${hostname}: ${result.error}`,
    fix: {
      text: result.success
        ? 'Check the tunnel\'s public hostname in Cloudflare Zero Trust and that the DNS record is proxied. DNS changes can take a few minutes.'
        : 'Check the hostname spelling and your network connection. If the tunnel was just created, DNS may still be propagating.',
      links: [{ label: 'Cloudflare Zero Trust dashboard', url: 'https://one.dash.cloudflare.com/' }],
      guide: 'public-hostname',
      guideText: 'Admins: '
    }
  };
}

function checkPort() {
  const base = { id: 'port', label: `Local port ${RDP_LOCAL_PORT}` };

  if (processManager.getTunnelStatus().running) {
    return Promise.resolve({ ...base, status: 'ok', message: 'In use by this app\'s tunnel.' });
  }

  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error) => {
      resolve({
        ...base,
        status: error.code === 'EADDRINUSE' ? 'fail' : 'warn',
        message: error.code === 'EADDRINUSE'
          ? `Port ${RDP_LOCAL_PORT} is already in use by another program.`
          : `Could not test port ${RDP_LOCAL_PORT}: ${error.message}`,
        fix: {
          text: 'Close the other program (often a cloudflared process left running from an earlier session), then re-check.',
          commands: process.platform === 'win32'
            ? [`netstat -ano | findstr :${RDP_LOCAL_PORT}`]
            : [`ss -ltnp 'sport = :${RDP_LOCAL_PORT}'`]
        }
      });
    });
    server.once('listening', () => {
      server.close(() => resolve({ ...base, status: 'ok', message: 'Available.' }));
    });
    server.listen(RDP_LOCAL_PORT, '127.0.0.1');
  });
}

/**
 * Run every check.
 * @param {string} [hostnameOverride] hostname to check instead of the saved one
 * @returns {Promise<{checks: Object[], hostname: string, platform: string}>}
 */
async function runPrechecks(hostnameOverride, connectionType) {
  const config = await configManager.load().catch(() => ({ lastHostname: '' }));
  const teleport = connectionType === 'teleport';
  const saved = teleport ? config.teleportHost : config.lastHostname;
  const hostname = (hostnameOverride ?? saved ?? '').trim();
  const pm = detectPackageManager();

  const checks = teleport ? await Promise.all([
    checkRdpClient(pm, true),
    checkTeleportTarget(hostname)
  ]) : await Promise.all([
    checkCloudflared(pm),
    Promise.resolve(checkRdpClient(pm)),
    Promise.resolve(checkHostname(hostname)),
    checkDns(hostname),
    checkPort()
  ]);

  return { checks, hostname, platform: process.platform };
}

module.exports = { runPrechecks };
