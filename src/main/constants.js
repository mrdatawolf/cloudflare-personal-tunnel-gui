// Cloudflare IP ranges for DNS verification
// Source: https://www.cloudflare.com/ips/

const CLOUDFLARE_IPV4_RANGES = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22'
];

const CLOUDFLARED_DOWNLOAD_URL = 'https://github.com/cloudflare/cloudflared/releases';

const RDP_LOCAL_PORT = 3388;
const RDP_REMOTE_PORT = 3389;

// How long to wait for an explicit "tunnel established" signal from cloudflared
// before launching RDP anyway. The local proxy listener is normally ready almost
// immediately, so this is just a safety margin, not the typical wait.
const STARTUP_TIMEOUT_MS = 10000;

// Automatic reconnect settings for unexpected tunnel drops (e.g. sleep/wake,
// brief network blips). Does not apply to user-initiated disconnects.
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_DELAY_MS = 3000;

// Cap on how much cloudflared output is buffered for multi-line message matching
const OUTPUT_BUFFER_MAX_CHARS = 10000;

module.exports = {
  CLOUDFLARE_IPV4_RANGES,
  CLOUDFLARED_DOWNLOAD_URL,
  RDP_LOCAL_PORT,
  RDP_REMOTE_PORT,
  STARTUP_TIMEOUT_MS,
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_DELAY_MS,
  OUTPUT_BUFFER_MAX_CHARS
};
