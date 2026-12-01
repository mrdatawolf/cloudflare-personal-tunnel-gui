const net = require('node:net');

const TELEPORT_RDP_PORT = 3389;
const TELEPORT_HELP = 'https://help.ui.com/hc/en-us/articles/5246403561495-UniFi-Gateway-Teleport-VPN';

function validateTeleportHost(host) {
  if (typeof host !== 'string' || host.length > 253) return false;
  if (/^[0-9.]+$/.test(host)) return net.isIPv4(host);
  return host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function canReachRdp(host) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port: TELEPORT_RDP_PORT });
    const finish = reachable => {
      socket.destroy();
      resolve(reachable);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(3000, () => finish(false));
  });
}

async function checkTeleportTarget(host) {
  const check = { id: 'hostname', label: 'Remote PC' };
  if (!validateTeleportHost(host)) {
    return {
      ...check, status: 'fail', message: 'Enter the remote PC’s IPv4 address or internal hostname.',
      fix: { action: 'hostname' }
    };
  }
  const destination = `${host}:${TELEPORT_RDP_PORT}`;
  if (await canReachRdp(host)) {
    return { ...check, status: 'ok', message: `${destination} is reachable.` };
  }
  return {
    ...check, status: 'fail', message: `Could not reach ${destination}.`,
    fix: {
      text: 'Connect to Teleport in WiFiman Desktop and verify the PC is online with Remote Desktop enabled.',
      action: 'hostname',
      links: [{ label: 'UniFi Teleport setup', url: TELEPORT_HELP }]
    }
  };
}

module.exports = { TELEPORT_RDP_PORT, validateTeleportHost, canReachRdp, checkTeleportTarget };
