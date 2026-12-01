/**
 * Deep connection troubleshooting for Cloudflare Access RDP tunnels.
 *
 * cloudflared only reports `websocket: bad handshake` when Cloudflare's edge
 * answers the WebSocket upgrade with anything other than 101 - it throws away
 * the HTTP status, headers and body that say *why*. This module repeats the
 * same handshake itself (with the user's saved Access token, like cloudflared
 * does) and records the full response, then maps it to a likely cause.
 */

const https = require('https');
const crypto = require('crypto');
const fs = require('fs').promises;
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { shell } = require('electron');
const { verifyDns } = require('./dns-verifier');
const { sessionLog, redact } = require('./session-log');

const PROBE_TIMEOUT_MS = 12000;
const BODY_SNIPPET_MAX = 4096;
const LOGIN_TIMEOUT_MS = 3 * 60 * 1000;

// Issuers Cloudflare's edge certificates are normally signed by. Anything
// else in front of a Cloudflare hostname suggests TLS inspection (antivirus
// "web shield", corporate proxy) which commonly breaks WebSocket upgrades.
const EXPECTED_CERT_ISSUERS = /google trust|let's encrypt|isrg|digicert|sectigo|ssl\.com|ssl corporation|cloudflare|comodo|globalsign|baltimore|entrust|amazon/i;

const TLS_ERROR_CODES = new Set([
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_UNTRUSTED',
  'ERR_TLS_CERT_ALTNAME_INVALID'
]);

const INTERESTING_HEADERS = [
  'server', 'cf-ray', 'location', 'content-type', 'cf-mitigated',
  'cf-access-domain', 'cf-cache-status', 'www-authenticate', 'upgrade', 'connection'
];

function run(command, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function decodeJwtPayload(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

/** cloudflared versions are YYYY.M.P - flag builds older than ~3 months (Cloudflare releases frequently). */
async function checkCloudflaredVersion() {
  const { error, stdout, stderr } = await run('cloudflared', ['--version']);
  if (error && !stdout && !stderr) {
    return { id: 'version', label: 'cloudflared', status: 'fail', message: 'cloudflared could not be run from PATH.' };
  }
  const text = (stdout || stderr).trim();
  const match = text.match(/(\d{4})\.(\d{1,2})\.(\d+)/);
  if (!match) {
    return { id: 'version', label: 'cloudflared', status: 'warn', message: text || 'Unknown version' };
  }
  const built = new Date(Number(match[1]), Number(match[2]) - 1);
  const ageMonths = (Date.now() - built.getTime()) / (30 * 24 * 3600 * 1000);
  return {
    id: 'version',
    label: 'cloudflared',
    status: ageMonths > 3 ? 'warn' : 'ok',
    message: ageMonths > 3
      ? `Version ${match[0]} is over 3 months old. Old clients can fail the WebSocket handshake - update cloudflared.`
      : `Version ${match[0]}`,
    version: match[0]
  };
}

async function checkDns(hostname) {
  const result = await verifyDns(hostname);
  if (!result.success) {
    return { id: 'dns', label: 'DNS', status: 'fail', message: result.message };
  }
  return {
    id: 'dns',
    label: 'DNS',
    status: result.isCloudflare ? 'ok' : 'warn',
    message: `${result.message}: ${result.addresses.join(', ')}`
  };
}

/** Read the Access token cloudflared has saved for this hostname (if any). */
async function checkAccessToken(hostname) {
  const { stdout, stderr } = await run('cloudflared', ['access', 'token', `--app=https://${hostname}`]);
  const token = (stdout.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/) || [])[0];

  if (!token) {
    return {
      check: {
        id: 'token',
        label: 'Cloudflare Access sign-in',
        status: 'warn',
        message: 'No saved sign-in for this hostname. cloudflared should open a browser to sign in when you connect.',
        detail: redact((stderr || stdout).trim())
      },
      token: null
    };
  }

  const claims = decodeJwtPayload(token) || {};
  const expires = claims.exp ? new Date(claims.exp * 1000) : null;
  const expired = expires && expires.getTime() < Date.now();
  const who = claims.email || claims.common_name || claims.sub || 'unknown identity';

  return {
    check: {
      id: 'token',
      label: 'Cloudflare Access sign-in',
      status: expired ? 'fail' : 'ok',
      message: expired
        ? `Saved sign-in for ${who} expired ${expires.toLocaleString()}.`
        : `Signed in as ${who}${expires ? `, valid until ${expires.toLocaleString()}` : ''}.`,
      detail: claims.iss ? `Issuer: ${claims.iss}` : undefined
    },
    token: expired ? null : token,
    identity: who
  };
}

/**
 * Perform the same WebSocket upgrade request cloudflared makes.
 * @returns {Promise<object>} raw response facts
 */
function websocketProbe(hostname, { token, insecure = false } = {}) {
  return new Promise((resolve) => {
    const headers = {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      'User-Agent': 'cloudflared-tunnel-gui-diagnostics'
    };
    if (token) headers['cf-access-token'] = token;

    const started = Date.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({ elapsedMs: Date.now() - started, sentToken: Boolean(token), insecure, ...result });
    };

    const certInfo = (socket) => {
      try {
        const cert = socket.getPeerCertificate();
        return cert && cert.issuer ? { issuer: cert.issuer.O || cert.issuer.CN, subject: cert.subject?.CN } : null;
      } catch {
        return null;
      }
    };

    const pickHeaders = (raw) => Object.fromEntries(
      INTERESTING_HEADERS.filter((h) => raw[h] !== undefined).map((h) => [h, String(raw[h])])
    );

    const req = https.request({
      host: hostname,
      port: 443,
      path: '/',
      method: 'GET',
      headers,
      timeout: PROBE_TIMEOUT_MS,
      rejectUnauthorized: !insecure
    });

    req.on('upgrade', (res, socket) => {
      const cert = certInfo(socket);
      socket.destroy();
      finish({ status: res.statusCode, statusText: res.statusMessage, headers: pickHeaders(res.headers), cert, body: '' });
    });

    req.on('response', (res) => {
      const cert = certInfo(res.socket);
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < BODY_SNIPPET_MAX) body += chunk;
        else res.destroy();
      });
      const done = () => finish({
        status: res.statusCode,
        statusText: res.statusMessage,
        headers: pickHeaders(res.headers),
        cert,
        body: body.slice(0, BODY_SNIPPET_MAX)
      });
      res.on('end', done);
      res.on('close', done);
    });

    req.on('timeout', () => req.destroy(Object.assign(new Error('Timed out waiting for a response'), { code: 'ETIMEDOUT' })));
    req.on('error', (error) => finish({ error: error.message, errorCode: error.code }));
    req.end();
  });
}

/** Pull the Cloudflare error code / page title out of an HTML error page. */
function summarizeBody(body) {
  const title = (body.match(/<title>([^<]*)<\/title>/i) || [])[1]?.trim();
  const cfCode = (body.match(/error(?:\s+code)?[\s:]+(1\d{3})\b/i) || [])[1];
  return { title, cfCode };
}

/**
 * Map the probe + checks to the most likely cause and the fixes to offer.
 */
function diagnose(probe, { tokenCheck, insecureProbe }) {
  if (probe.errorCode && TLS_ERROR_CODES.has(probe.errorCode)) {
    const issuer = insecureProbe?.cert?.issuer;
    return {
      severity: 'fail',
      title: 'Secure connection is being intercepted',
      explanation: `The certificate presented for this hostname is not trusted${issuer ? ` (issued by "${issuer}")` : ''}. `
        + 'This usually means antivirus HTTPS scanning (e.g. a "web shield"), a corporate proxy or a firewall '
        + 'is inspecting traffic. These commonly break the WebSocket upgrade cloudflared needs.',
      fixes: [
        'Turn off HTTPS/SSL scanning in your antivirus, or add an exception for cloudflared.exe and *.cloudflareaccess.com.',
        'If on a work network or VPN, try another network (e.g. a phone hotspot) to confirm.',
        'Ask IT to bypass TLS inspection for this hostname.'
      ]
    };
  }

  if (probe.error) {
    return {
      severity: 'fail',
      title: 'Could not reach Cloudflare',
      explanation: `The request to Cloudflare failed: ${probe.error}${probe.errorCode ? ` (${probe.errorCode})` : ''}.`,
      fixes: [
        'Check this computer\'s internet connection.',
        'Check that a firewall or antivirus isn\'t blocking cloudflared.exe or outbound HTTPS (port 443).',
        'If a proxy is required on this network, set the HTTPS_PROXY environment variable.'
      ]
    };
  }

  const { status, headers } = probe;
  const location = headers.location || '';
  const { title, cfCode } = summarizeBody(probe.body || '');

  if (status === 101) {
    return {
      severity: 'ok',
      title: 'Handshake succeeds right now',
      explanation: 'Cloudflare accepted the WebSocket upgrade, so the tunnel and Access are working at the moment. '
        + 'The earlier failure was probably a sign-in that has since been refreshed, or a temporary outage of the remote PC.',
      fixes: ['Try connecting again.', 'If it keeps failing, turn on verbose logging below, reconnect, and send the report to your admin.'],
      actions: ['retry']
    };
  }

  if ([301, 302, 303, 307, 308].includes(status) && /cloudflareaccess\.com|\/cdn-cgi\/access/i.test(location)) {
    return {
      severity: 'fail',
      title: probe.sentToken ? 'Cloudflare Access rejected your saved sign-in' : 'Not signed in to Cloudflare Access',
      explanation: probe.sentToken
        ? 'cloudflared has a saved sign-in, but Cloudflare is redirecting to the login page instead of opening the tunnel. '
          + 'The session was likely revoked, the Access application was changed, or the token belongs to a different application.'
        : 'There is no valid Cloudflare Access sign-in for this hostname, so Cloudflare redirects to the login page '
          + 'and cloudflared reports "bad handshake".',
      fixes: ['Click "Sign in again" below, finish signing in in your browser, then reconnect.'],
      actions: ['reauth']
    };
  }

  if (status === 403 && headers['cf-mitigated']) {
    return {
      severity: 'fail',
      title: 'Blocked by a Cloudflare security challenge',
      explanation: `Cloudflare answered with a "${headers['cf-mitigated']}" challenge. cloudflared can't solve browser challenges, `
        + 'so the WebSocket upgrade fails.',
      fixes: [
        'Admin: in the Cloudflare dashboard, add a WAF skip rule for this hostname, or turn off Bot Fight Mode / "Under Attack" mode for it.',
        'Admin: check Security → Events for the Ray ID below.'
      ]
    };
  }

  if (status === 403 || status === 401) {
    return {
      severity: 'fail',
      title: 'Cloudflare Access denied this account',
      explanation: `Cloudflare returned ${status} ${title ? `("${title}") ` : ''}- you are signed in`
        + `${tokenCheck?.identity ? ` as ${tokenCheck.identity}` : ''}, but the Access policy does not allow that identity.`,
      fixes: [
        'Admin: add your email to the Access application\'s Allow policy.',
        'If you signed in with the wrong account, click "Sign in again" and choose the right one.'
      ],
      actions: ['reauth']
    };
  }

  if (cfCode === '1033' || status === 530) {
    return {
      severity: 'fail',
      title: 'The remote PC\'s tunnel is offline',
      explanation: `Cloudflare can't find a running tunnel for this hostname (${cfCode ? `error ${cfCode}` : `HTTP ${status}`}). `
        + 'The remote PC is off, asleep, offline, or its cloudflared service isn\'t running.',
      fixes: [
        'Make sure the remote PC is on and awake, and connected to the internet.',
        'On the remote PC, check the "Cloudflared agent" service is running (services.msc), or restart it.',
        'Admin: check the tunnel shows Healthy in Zero Trust → Networks → Tunnels.'
      ]
    };
  }

  if (status === 502 || status === 503 || status === 504) {
    return {
      severity: 'fail',
      title: 'The tunnel can\'t reach Remote Desktop on the remote PC',
      explanation: `Cloudflare reached the tunnel but got no answer from the RDP service (HTTP ${status}${title ? `, "${title}"` : ''}).`,
      fixes: [
        'On the remote PC, check Remote Desktop is enabled (Settings → System → Remote Desktop).',
        'Admin: check the public hostname\'s service is RDP → localhost:3389 (not HTTP/HTTPS).',
        'Make sure the remote PC\'s firewall allows Remote Desktop on port 3389.'
      ]
    };
  }

  if (status >= 200 && status < 300) {
    return {
      severity: 'fail',
      title: 'This hostname is not set up as an RDP service',
      explanation: `Cloudflare returned a normal web page (HTTP ${status}${title ? `, "${title}"` : ''}) instead of accepting the WebSocket upgrade. `
        + 'The public hostname is probably configured as an HTTP/HTTPS service, or points at something other than the RDP tunnel.',
      fixes: ['Admin: in the tunnel\'s Public Hostname settings, set Service Type to RDP and URL to localhost:3389.']
    };
  }

  if (status === 400 || status === 426) {
    return {
      severity: 'fail',
      title: 'Cloudflare refused the WebSocket upgrade',
      explanation: `HTTP ${status}${title ? ` ("${title}")` : ''}. WebSockets may be disabled for this domain, or something between this PC and Cloudflare is stripping the upgrade headers.`,
      fixes: [
        'Admin: in the Cloudflare dashboard for this domain, make sure Network → WebSockets is on.',
        'Check for antivirus HTTPS scanning or a proxy on this computer.'
      ]
    };
  }

  return {
    severity: 'fail',
    title: `Unexpected response from Cloudflare (HTTP ${status})`,
    explanation: `${title ? `"${title}". ` : ''}${cfCode ? `Cloudflare error ${cfCode}. ` : ''}Send the report below to your admin.`,
    fixes: ['Admin: look up the Ray ID below in the Cloudflare dashboard.']
  };
}

function probeToCheck(probe, diagnosis) {
  let message;
  if (probe.error) {
    message = `${probe.error}${probe.errorCode ? ` (${probe.errorCode})` : ''}`;
  } else {
    message = `HTTP ${probe.status} ${probe.statusText || ''}`.trim();
    if (probe.headers['cf-ray']) message += ` · Ray ID ${probe.headers['cf-ray']}`;
  }
  return {
    id: 'handshake',
    label: 'WebSocket handshake',
    status: probe.status === 101 ? 'ok' : (diagnosis.severity === 'ok' ? 'ok' : 'fail'),
    message
  };
}

/**
 * Run the full troubleshooting suite for a hostname.
 */
async function runConnectionDiagnostics(hostname) {
  sessionLog.add('probe', `--- Troubleshooting ${hostname} ---`);

  const [version, dnsCheck, tokenResult] = await Promise.all([
    checkCloudflaredVersion(),
    checkDns(hostname),
    checkAccessToken(hostname)
  ]);

  const probe = await websocketProbe(hostname, { token: tokenResult.token });

  // If the certificate was rejected, look again without verifying (and
  // without the token) purely to learn who issued the intercepting cert.
  let insecureProbe = null;
  if (probe.errorCode && TLS_ERROR_CODES.has(probe.errorCode)) {
    insecureProbe = await websocketProbe(hostname, { insecure: true });
  }

  const diagnosis = diagnose(probe, { tokenCheck: tokenResult, insecureProbe });

  const proxyVars = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'NO_PROXY']
    .filter((name) => process.env[name])
    .map((name) => `${name}=${process.env[name]}`);

  const checks = [version, dnsCheck, tokenResult.check, probeToCheck(probe, diagnosis)];

  const certIssuer = (probe.cert || insecureProbe?.cert)?.issuer;
  if (certIssuer) {
    const expected = EXPECTED_CERT_ISSUERS.test(certIssuer);
    checks.push({
      id: 'tls',
      label: 'TLS certificate',
      status: expected ? 'ok' : 'warn',
      message: expected
        ? `Issued by ${certIssuer}`
        : `Issued by "${certIssuer}" - not a usual Cloudflare issuer; HTTPS inspection may be active.`
    });
  }

  const environment = {
    platform: `${os.type()} ${os.release()} (${process.arch})`,
    proxy: proxyVars.length ? proxyVars.join(', ') : 'none set',
    probedAt: new Date().toISOString()
  };

  const probeSummary = {
    request: `GET https://${hostname}/ (Upgrade: websocket${probe.sentToken ? ', cf-access-token: [saved token]' : ', no token'})`,
    status: probe.status,
    statusText: probe.statusText,
    error: probe.error,
    errorCode: probe.errorCode,
    elapsedMs: probe.elapsedMs,
    headers: probe.headers,
    cert: probe.cert || insecureProbe?.cert || null,
    body: redact(probe.body || '').slice(0, 1500)
  };

  sessionLog.add('probe', `Handshake probe: ${probeToCheck(probe, diagnosis).message} -> ${diagnosis.title}`);
  for (const [key, value] of Object.entries(probe.headers || {})) {
    sessionLog.add('probe', `  ${key}: ${value}`);
  }

  return { hostname, diagnosis, checks, probe: probeSummary, environment };
}

/**
 * Delete cloudflared's saved Access token(s) for this hostname, then run
 * `cloudflared access login` so the user signs in fresh in their browser.
 */
async function reauthenticate(hostname) {
  const dir = path.join(os.homedir(), '.cloudflared');
  const removed = [];
  try {
    for (const name of await fs.readdir(dir)) {
      if (name.startsWith(`${hostname}-`) && name.endsWith('-token')) {
        await fs.unlink(path.join(dir, name));
        removed.push(name);
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') sessionLog.add('app', `Could not clear saved tokens: ${error.message}`);
  }
  sessionLog.add('app', removed.length
    ? `Cleared saved Access token(s): ${removed.join(', ')}`
    : 'No saved Access token files found for this hostname');

  return new Promise((resolve) => {
    const child = spawn('cloudflared', ['access', 'login', `https://${hostname}`], { windowsHide: true, shell: false });
    let output = '';
    let openedUrl = false;
    const timer = setTimeout(() => child.kill(), LOGIN_TIMEOUT_MS);

    const onData = (data) => {
      const text = data.toString();
      output += text;
      sessionLog.add('stderr', `[access login] ${text}`);
      // cloudflared tries to open the browser itself; open it from here too
      // in case that fails (common when launched without a console).
      const url = !openedUrl && (output.match(/https:\/\/\S+cdn-cgi\/access\/cli\S*/) || [])[0];
      if (url) {
        openedUrl = true;
        shell.openExternal(url).catch(() => {});
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);

    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ success: false, error: error.message });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      sessionLog.add('app', `cloudflared access login exited with code ${code}`);
      resolve(code === 0
        ? { success: true }
        : { success: false, error: code === null ? 'Sign-in timed out' : `Sign-in failed (code ${code})` });
    });
  });
}

module.exports = { runConnectionDiagnostics, reauthenticate };
