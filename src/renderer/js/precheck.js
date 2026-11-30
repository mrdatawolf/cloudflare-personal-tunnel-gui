/**
 * Startup checks and first-run setup helper.
 *
 * Runs the main-process checks on launch. Any 'fail' opens the helper dialog
 * (which doubles as first-run setup, since a missing hostname is a failure);
 * 'warn' results only show a banner. The same results are mirrored in the
 * Diagnostics tab.
 *
 * On first run the dialog opens on an intro page reminding the user that the
 * Cloudflare (admin) side must exist; "Continue" moves on to the checks.
 */

const STATUS_ICON = { ok: 'check', fail: 'x', warn: 'alert', skip: 'minus', pending: 'refresh' };

let lastPrecheck = null;
let precheckRunning = null;
let precheckPage = 'checks';
let introAcknowledged = false;

function initPrechecks() {
  document.getElementById('run-checks-btn').addEventListener('click', () => {
    openPrecheckHelper();
    runPrechecks();
  });
  document.querySelectorAll('[data-intro-continue]').forEach(btn => {
    btn.addEventListener('click', () => {
      introAcknowledged = true;
      showPrecheckPage('checks');
    });
  });
  document.getElementById('precheck-rerun-btn').addEventListener('click', () => runPrechecks());
  document.getElementById('precheck-done-btn').addEventListener('click', () => {
    document.getElementById('precheck-modal').close();
  });
  document.getElementById('diag-run-checks-btn').addEventListener('click', () => runPrechecks());
  document.getElementById('diag-open-helper-btn').addEventListener('click', () => openPrecheckHelper());
  document.getElementById('check-banner-btn').addEventListener('click', () => openPrecheckHelper());

  runPrechecks({ openOnFail: true });
}

/**
 * Run all checks and update the helper, banner, badge and diagnostics list.
 * @param {{openOnFail?: boolean}} options
 */
async function runPrechecks({ openOnFail = false } = {}) {
  // Coalesce overlapping requests (e.g. button double-clicks)
  if (precheckRunning) return precheckRunning;

  precheckRunning = (async () => {
    setChecksPending(true);
    try {
      const hostname = document.getElementById('hostname').value.trim();
      const result = await window.electronAPI.runPrechecks(hostname);
      if (!result.success) {
        throw new Error(result.error);
      }
      lastPrecheck = result;
      renderPrechecks(result);

      if (openOnFail && countByStatus(result.checks, 'fail') > 0) {
        openPrecheckHelper();
      }
      return result;
    } catch (error) {
      console.error('Prechecks failed:', error);
      document.getElementById('precheck-summary').textContent = `Could not run checks: ${error.message}`;
      return null;
    } finally {
      setChecksPending(false);
      precheckRunning = null;
    }
  })();

  return precheckRunning;
}

/**
 * Called before connecting. Returns true (and opens the helper) when a
 * blocking problem from the last run is still present.
 */
async function prechecksBlockConnect() {
  if (!lastPrecheck) return false;

  const blocking = ['cloudflared', 'port'];
  const hadBlocker = lastPrecheck.checks.some(c => blocking.includes(c.id) && c.status === 'fail');
  if (!hadBlocker) return false;

  // Re-check in case the user fixed it in the meantime
  const result = await runPrechecks();
  const stillBlocked = result && result.checks.some(c => blocking.includes(c.id) && c.status === 'fail');
  if (stillBlocked) {
    openPrecheckHelper();
  }
  return Boolean(stillBlocked);
}

function isFirstRun() {
  return Boolean(lastPrecheck
    && lastPrecheck.checks.some(c => c.id === 'hostname' && c.status === 'fail'));
}

/**
 * Open the helper. First run starts on the intro page until the user has
 * continued past it once this session.
 * @param {{page?: 'intro'|'checks'}} options
 */
function openPrecheckHelper({ page } = {}) {
  if (page === 'checks') introAcknowledged = true;
  showPrecheckPage(page || (isFirstRun() && !introAcknowledged ? 'intro' : 'checks'));
  showModal('precheck-modal');
}

function showPrecheckPage(page) {
  precheckPage = page;
  document.querySelectorAll('#precheck-modal [data-precheck-page]').forEach(node => {
    node.hidden = node.dataset.precheckPage !== page;
  });

  if (page === 'intro') {
    document.getElementById('precheck-title').textContent = 'Welcome';
    document.getElementById('precheck-summary').textContent = 'Before setting up this computer';
  } else if (lastPrecheck) {
    renderPrechecks(lastPrecheck);
    // Put the cursor in the hostname field when that's what's left to do
    document.querySelector('#precheck-list input')?.focus();
  }
}

function countByStatus(checks, status) {
  return checks.filter(c => c.status === status).length;
}

function setChecksPending(pending) {
  const rerun = document.getElementById('precheck-rerun-btn');
  const diagRerun = document.getElementById('diag-run-checks-btn');
  rerun.disabled = pending;
  diagRerun.disabled = pending;

  if (pending && !lastPrecheck) {
    const placeholder = ['cloudflared', 'RDP client', 'Tunnel hostname', 'DNS', 'Local port'].map(label => ({
      id: label, label, status: 'pending', message: 'Checking…'
    }));
    renderCheckList(document.getElementById('precheck-list'), placeholder, false);
    renderCheckList(document.getElementById('diag-checks'), placeholder, false);
    if (precheckPage !== 'intro') {
      document.getElementById('precheck-summary').textContent = 'Checking your system…';
    }
  }
}

function renderPrechecks(result) {
  const { checks } = result;
  const fails = countByStatus(checks, 'fail');
  const warns = countByStatus(checks, 'warn');

  renderPrecheckStatus(checks, fails, warns);

  // The intro page keeps its own header; the checks list is rendered on demand
  if (precheckPage !== 'intro') {
    renderPrecheckDialog(checks, fails, warns);
  }
}

/**
 * Everything outside the dialog: diagnostics list, guide tab, badge, banner.
 */
function renderPrecheckStatus(checks, fails, warns) {
  renderCheckList(document.getElementById('diag-checks'), checks, false);
  document.getElementById('diag-open-helper-btn').hidden = fails + warns === 0;

  // Admin guide tab: only offered when setup looks incomplete
  setGuideAvailable(checks.some(c =>
    (c.id === 'hostname' && c.status === 'fail') || (c.id === 'dns' && c.status !== 'ok' && c.status !== 'skip')));

  // Header badge
  const badge = document.getElementById('checks-badge');
  badge.hidden = fails + warns === 0;
  badge.textContent = String(fails + warns);
  badge.classList.toggle('warn', fails === 0);

  // Banner on the main screen: the most important open issue
  const banner = document.getElementById('check-banner');
  const top = checks.find(c => c.status === 'fail') || checks.find(c => c.status === 'warn');
  banner.hidden = !top;
  if (top) {
    const others = fails + warns - 1;
    banner.classList.toggle('danger', top.status === 'fail');
    document.getElementById('check-banner-text').textContent =
      `${top.label}: ${top.message}` + (others > 0 ? ` (+${others} more)` : '');
    document.getElementById('check-banner-btn').textContent = top.status === 'fail' ? 'Fix' : 'Review';
  }
}

/**
 * The checks page of the helper dialog.
 */
function renderPrecheckDialog(checks, fails, warns) {
  const firstRun = checks.some(c => c.id === 'hostname' && c.status === 'fail');
  const title = document.getElementById('precheck-title');
  const summary = document.getElementById('precheck-summary');
  const done = document.getElementById('precheck-done-btn');

  if (firstRun) {
    title.textContent = 'Set up this computer';
  } else if (fails > 0) {
    title.textContent = 'A few things need attention';
  } else {
    title.textContent = 'Setup checks';
  }

  if (fails > 0) {
    summary.textContent = `${fails} ${fails === 1 ? 'item needs' : 'items need'} fixing before you can connect`
      + (warns > 0 ? `, plus ${warns} ${warns === 1 ? 'warning' : 'warnings'}.` : '.');
    done.textContent = 'Continue anyway';
    done.className = 'btn secondary';
  } else if (warns > 0) {
    summary.textContent = `Ready to connect, with ${warns} ${warns === 1 ? 'warning' : 'warnings'}.`;
    done.textContent = 'Done';
    done.className = 'btn primary';
  } else {
    summary.textContent = 'Everything looks good. You\'re ready to connect.';
    done.textContent = 'Done';
    done.className = 'btn primary';
  }

  renderCheckList(document.getElementById('precheck-list'), checks, true);
}

/**
 * Render a list of checks.
 * @param {HTMLElement} list
 * @param {Object[]} checks
 * @param {boolean} withFixes - include fix instructions/actions
 */
function renderCheckList(list, checks, withFixes) {
  list.replaceChildren(...checks.map(check => renderCheckItem(check, withFixes)));
}

function renderCheckItem(check, withFixes) {
  const item = el('li', { className: `check-item ${check.status}` }, [
    el('div', { className: 'check-row' }, [
      el('span', { className: 'check-icon' }, [icon(STATUS_ICON[check.status] || 'minus')]),
      el('div', { className: 'check-text' }, [
        el('div', { className: 'check-label', text: check.label }),
        el('div', { className: 'check-message', text: check.message })
      ])
    ])
  ]);

  if (withFixes && check.fix && (check.status === 'fail' || check.status === 'warn')) {
    item.appendChild(renderFix(check.fix));
  }
  return item;
}

function renderFix(fix) {
  const box = el('div', { className: 'check-fix' });

  if (fix.text) {
    box.appendChild(el('p', { text: fix.text }));
  }

  for (const command of fix.commands || []) {
    box.appendChild(renderCommand(command));
  }

  if (fix.action === 'hostname') {
    box.appendChild(renderHostnameForm());
  }

  if (fix.guide) {
    box.appendChild(el('p', {}, [
      document.createTextNode(fix.guideText || 'Setting up a new tunnel? '),
      el('button', {
        className: 'btn link inline',
        text: 'Open the admin setup guide',
        attrs: { type: 'button', 'data-open-guide': fix.guide }
      })
    ]));
  }

  if (fix.links && fix.links.length) {
    box.appendChild(el('div', { className: 'check-links' }, fix.links.map(link => {
      const a = el('a', { className: 'external-link', attrs: { href: link.url } }, [icon('external')]);
      a.appendChild(document.createTextNode(link.label));
      return a;
    })));
  }

  return box;
}

function renderCommand(command) {
  const copyBtn = el('button', {
    className: 'icon-btn',
    attrs: { type: 'button', title: 'Copy', 'aria-label': 'Copy command' }
  }, [icon('copy')]);

  copyBtn.addEventListener('click', async () => {
    const result = await window.electronAPI.copyText(command);
    if (result.success) {
      copyBtn.classList.add('copied');
      copyBtn.replaceChildren(icon('check'));
      setTimeout(() => {
        copyBtn.classList.remove('copied');
        copyBtn.replaceChildren(icon('copy'));
      }, 1500);
    }
  });

  return el('div', { className: 'command' }, [el('code', { text: command }), copyBtn]);
}

function renderHostnameForm() {
  const input = el('input', {
    attrs: {
      type: 'text',
      placeholder: 'username-business.yourdomain.com',
      autocomplete: 'off',
      spellcheck: 'false',
      autofocus: '',
      'aria-label': 'Tunnel hostname'
    }
  });
  input.value = document.getElementById('hostname').value.trim();

  const save = el('button', { className: 'btn primary', text: 'Save', attrs: { type: 'button' } });
  const error = el('p', { className: 'error', attrs: { hidden: '' } });

  const submit = async () => {
    const hostname = input.value.trim();
    if (!isValidHostname(hostname)) {
      input.classList.add('invalid');
      error.textContent = 'That doesn\'t look like a hostname (e.g. username-business.yourdomain.com).';
      error.hidden = false;
      input.focus();
      return;
    }

    save.disabled = true;
    const result = await window.electronAPI.saveConfig(hostname);
    save.disabled = false;

    if (!result.success) {
      error.textContent = result.error;
      error.hidden = false;
      return;
    }

    // Reflect in the main form, then re-check (DNS now has something to test)
    const mainInput = document.getElementById('hostname');
    mainInput.value = hostname;
    appState.setState({ hostname });
    runPrechecks();
  };

  save.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    input.classList.remove('invalid');
    error.hidden = true;
    if (e.key === 'Enter') submit();
  });

  return el('div', {}, [el('div', { className: 'input-row' }, [input, save]), error]);
}
