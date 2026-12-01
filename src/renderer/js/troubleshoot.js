/**
 * Connection troubleshooting dialog.
 *
 * Runs the main-process troubleshooter (which repeats cloudflared's WebSocket
 * handshake and records Cloudflare's real response), shows the likely cause
 * with fixes, and exposes the full connection log for copying / saving.
 */

let lastTroubleshoot = null;
let troubleshootRunning = false;
let logRefreshTimer = null;

function initTroubleshoot() {
  const modal = document.getElementById('troubleshoot-modal');

  document.getElementById('diag-troubleshoot-btn').addEventListener('click', () => openTroubleshoot());
  document.getElementById('ts-rerun-btn').addEventListener('click', () => runTroubleshoot());
  document.getElementById('ts-copy-btn').addEventListener('click', copyTroubleshootReport);
  document.getElementById('ts-save-btn').addEventListener('click', saveTroubleshootReport);
  modal.querySelector('[data-close-dialog]').addEventListener('click', () => modal.close());

  document.getElementById('ts-verbose').addEventListener('change', async (event) => {
    const result = await window.electronAPI.setVerboseLogging(event.target.checked);
    event.target.checked = result.verbose;
    footerMessage(result.verbose ? 'Verbose logging on - reconnect to capture detailed output.' : 'Verbose logging off.');
    refreshSessionLog();
  });

  document.getElementById('ts-clear-log-btn').addEventListener('click', async () => {
    await window.electronAPI.clearSessionLog();
    refreshSessionLog();
  });

  // Keep the log live while the dialog is open (e.g. while reconnecting)
  modal.addEventListener('close', () => {
    clearInterval(logRefreshTimer);
    logRefreshTimer = null;
  });
}

function troubleshootHostname() {
  return document.getElementById('hostname').value.trim();
}

/**
 * Open the dialog and start a diagnostic run.
 * @param {{showLog?: boolean}} options
 */
function openTroubleshoot({ showLog = false } = {}) {
  showModal('troubleshoot-modal');
  document.getElementById('ts-log-section').open = showLog;
  footerMessage('');
  refreshSessionLog();
  clearInterval(logRefreshTimer);
  logRefreshTimer = setInterval(refreshSessionLog, 2000);
  runTroubleshoot();
}

async function refreshSessionLog() {
  const { log, verbose } = await window.electronAPI.getSessionLog();
  const pre = document.getElementById('ts-log');
  const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
  pre.textContent = log || 'No connection activity yet. Connect, then come back here.';
  if (atBottom) pre.scrollTop = pre.scrollHeight;
  document.getElementById('ts-verbose').checked = verbose;
}

async function runTroubleshoot() {
  if (troubleshootRunning) return;
  const hostname = troubleshootHostname();
  const diagnosisBox = document.getElementById('ts-diagnosis');
  const checksList = document.getElementById('ts-checks');
  const rerunBtn = document.getElementById('ts-rerun-btn');

  document.getElementById('troubleshoot-sub').textContent = hostname || 'No hostname entered';

  if (!hostname || !isValidHostname(hostname)) {
    renderDiagnosis({
      severity: 'warn',
      title: 'Enter your tunnel hostname',
      explanation: 'Type the hostname on the Connection tab, then run the troubleshooter again.',
      fixes: []
    });
    checksList.replaceChildren();
    return;
  }

  troubleshootRunning = true;
  rerunBtn.disabled = true;
  diagnosisBox.replaceChildren(el('div', { className: 'callout info' }, [
    icon('refresh'),
    el('div', {}, [el('strong', { text: 'Testing the connection to Cloudflare…' }),
      el('p', { text: 'Checking cloudflared, DNS, your Access sign-in, and repeating the WebSocket handshake.' })])
  ]));
  checksList.replaceChildren();

  try {
    const result = await window.electronAPI.runTroubleshooter(hostname);
    if (!result.success) throw new Error(result.error);
    lastTroubleshoot = result;
    renderDiagnosis(result.diagnosis);
    checksList.replaceChildren(...result.checks.map(check => renderCheckItem(check, false)));
    document.getElementById('ts-probe').textContent = formatProbe(result);
  } catch (error) {
    renderDiagnosis({ severity: 'fail', title: 'Troubleshooter failed', explanation: error.message, fixes: [] });
  } finally {
    troubleshootRunning = false;
    rerunBtn.disabled = false;
    refreshSessionLog();
  }
}

function renderDiagnosis(diagnosis) {
  const variant = { ok: 'success', warn: 'warning', fail: 'danger' }[diagnosis.severity] || 'info';
  const body = el('div', { className: 'ts-diagnosis-body' }, [
    el('strong', { text: diagnosis.title }),
    el('p', { text: diagnosis.explanation })
  ]);

  if (diagnosis.fixes?.length) {
    body.appendChild(el('p', { className: 'ts-fix-heading', text: 'How to fix it' }));
    body.appendChild(el('ol', {}, diagnosis.fixes.map(fix => el('li', { text: fix }))));
  }

  const actions = el('div', { className: 'ts-actions' });
  if (diagnosis.actions?.includes('reauth')) {
    const btn = el('button', { className: 'btn primary small', text: 'Sign in again', attrs: { type: 'button' } });
    btn.addEventListener('click', () => signInAgain(btn));
    actions.appendChild(btn);
  }
  if (diagnosis.actions?.includes('retry')) {
    const btn = el('button', { className: 'btn primary small', text: 'Connect', attrs: { type: 'button' } });
    btn.addEventListener('click', () => {
      document.getElementById('troubleshoot-modal').close();
      document.getElementById('connect-btn').click();
    });
    actions.appendChild(btn);
  }
  if (actions.childElementCount) body.appendChild(actions);

  const iconName = { ok: 'check', warn: 'alert', fail: 'alert' }[diagnosis.severity] || 'help';
  document.getElementById('ts-diagnosis').replaceChildren(
    el('div', { className: `callout ${variant}` }, [icon(iconName), body])
  );
}

async function signInAgain(button) {
  button.disabled = true;
  button.textContent = 'Waiting for browser sign-in…';
  footerMessage('Finish signing in in your browser. This window updates when you are done.');
  const result = await window.electronAPI.reauthenticate(troubleshootHostname());
  footerMessage(result.success ? 'Signed in. Re-testing…' : `Sign-in did not complete: ${result.error}`);
  if (result.success) {
    await runTroubleshoot();
  } else {
    button.disabled = false;
    button.textContent = 'Sign in again';
  }
}

function formatProbe(result) {
  const p = result.probe;
  const lines = [p.request, ''];
  if (p.error) {
    lines.push(`Error: ${p.error}${p.errorCode ? ` (${p.errorCode})` : ''}`);
  } else {
    lines.push(`HTTP ${p.status} ${p.statusText || ''}  (${p.elapsedMs} ms)`);
    for (const [key, value] of Object.entries(p.headers || {})) lines.push(`${key}: ${value}`);
  }
  if (p.cert) lines.push('', `TLS certificate issuer: ${p.cert.issuer}${p.cert.subject ? ` (subject ${p.cert.subject})` : ''}`);
  if (p.body) lines.push('', '--- Response body (truncated) ---', p.body);
  return lines.join('\n');
}

async function buildTroubleshootReport() {
  const { log } = await window.electronAPI.getSessionLog();
  const sections = ['Cloudflare Tunnel Manager - troubleshooting report', `Generated: ${new Date().toISOString()}`];

  if (lastTroubleshoot) {
    const r = lastTroubleshoot;
    sections.push(
      `Hostname: ${r.hostname}`,
      `Platform: ${r.environment.platform}`,
      `Proxy environment: ${r.environment.proxy}`,
      '',
      `== Likely cause: ${r.diagnosis.title}`,
      r.diagnosis.explanation,
      ...(r.diagnosis.fixes || []).map((fix, i) => `  ${i + 1}. ${fix}`),
      '',
      '== Checks',
      ...r.checks.map(c => `[${c.status.toUpperCase()}] ${c.label}: ${c.message}${c.detail ? ` (${c.detail})` : ''}`),
      '',
      '== Handshake probe',
      formatProbe(r)
    );
  }
  sections.push('', '== Connection log', log || '(empty)');
  return sections.join('\n');
}

async function copyTroubleshootReport() {
  const result = await window.electronAPI.copyText(await buildTroubleshootReport());
  footerMessage(result.success ? 'Report copied to clipboard.' : `Copy failed: ${result.error}`);
}

async function saveTroubleshootReport() {
  const result = await window.electronAPI.saveReport(await buildTroubleshootReport());
  if (result.success) footerMessage(`Saved to ${result.filePath}`);
  else if (!result.canceled) footerMessage(`Save failed: ${result.error}`);
}

function footerMessage(text) {
  document.getElementById('ts-footer-msg').textContent = text;
}

window.openTroubleshoot = openTroubleshoot;
