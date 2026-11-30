/**
 * Diagnostics tab logic
 */

// UI Elements
let checkCloudflaredBtn;
let cloudflaredResult;
let dnsHostnameInput;
let dnsLookupBtn;
let dnsResult;
let refreshProcessesBtn;
let processInfo;
let cloudflaredStatus;
let rdpStatus;

/**
 * Initialize diagnostics tab
 */
function initDiagnosticsTab() {
  checkCloudflaredBtn = document.getElementById('check-cloudflared-btn');
  cloudflaredResult = document.getElementById('cloudflared-result');
  dnsHostnameInput = document.getElementById('dns-hostname');
  dnsLookupBtn = document.getElementById('dns-lookup-btn');
  dnsResult = document.getElementById('dns-result');
  refreshProcessesBtn = document.getElementById('refresh-processes-btn');
  processInfo = document.getElementById('process-info');
  cloudflaredStatus = document.getElementById('cloudflared-status');
  rdpStatus = document.getElementById('rdp-status');

  // Event listeners
  checkCloudflaredBtn.addEventListener('click', checkCloudflared);
  dnsLookupBtn.addEventListener('click', performDnsLookup);
  refreshProcessesBtn.addEventListener('click', refreshProcessInfo);

  // Allow Enter key in DNS hostname input
  dnsHostnameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      performDnsLookup();
    }
  });

  // Auto-check cloudflared on load
  checkCloudflared();

  // Auto-refresh process info periodically
  setInterval(refreshProcessInfo, 5000);
  refreshProcessInfo();
}

/**
 * Check if cloudflared is installed
 */
async function checkCloudflared() {
  cloudflaredResult.innerHTML = '<p class="loading">Checking...</p>';
  checkCloudflaredBtn.disabled = true;

  try {
    const result = await window.electronAPI.checkCloudflared();

    if (result.installed) {
      cloudflaredResult.innerHTML = `
        <div class="diagnostic-success">
          <p>✓ Cloudflared is installed</p>
          <p class="version-info">${escapeHtml(result.version)}</p>
        </div>
      `;
    } else {
      cloudflaredResult.innerHTML = `
        <div class="diagnostic-error">
          <p>✗ Cloudflared not found</p>
          <p>${escapeHtml(result.message)}</p>
          <p><a href="#" id="cloudflared-download-link">Download cloudflared</a></p>
          <button class="btn helper" id="show-install-guide-btn">
            Show Installation Guide
          </button>
        </div>
      `;

      // Attach event listeners to the dynamically created elements
      const downloadLink = document.getElementById('cloudflared-download-link');
      const installGuideBtn = document.getElementById('show-install-guide-btn');

      if (downloadLink) {
        downloadLink.addEventListener('click', (e) => {
          e.preventDefault();
          window.electronAPI.openExternal(result.downloadUrl);
        });
      }

      if (installGuideBtn) {
        installGuideBtn.addEventListener('click', () => {
          window.showModal('install-helper-modal');
        });
      }
    }
  } catch (error) {
    cloudflaredResult.innerHTML = `
      <div class="diagnostic-error">
        <p>Error checking cloudflared: ${escapeHtml(error.message)}</p>
      </div>
    `;
  } finally {
    checkCloudflaredBtn.disabled = false;
  }
}

/**
 * Perform DNS lookup
 */
async function performDnsLookup() {
  const hostname = dnsHostnameInput.value.trim();

  if (!hostname) {
    // If no hostname entered, try to use the one from connection tab
    const connectionHostname = document.getElementById('hostname').value.trim();
    if (connectionHostname) {
      dnsHostnameInput.value = connectionHostname;
      performDnsLookup();
      return;
    }
    dnsResult.innerHTML = '<p class="error">Please enter a hostname</p>';
    return;
  }

  dnsResult.innerHTML = '<p class="loading">Looking up...</p>';
  dnsLookupBtn.disabled = true;

  try {
    const result = await window.electronAPI.dnsLookup(hostname);

    if (result.success) {
      const resultClass = result.isCloudflare ? 'diagnostic-success' : 'diagnostic-warning';
      const icon = result.isCloudflare ? '✓' : '⚠';

      dnsResult.innerHTML = `
        <div class="${resultClass}">
          <p>${icon} ${escapeHtml(result.message)}</p>
          <p><strong>Resolved IP addresses:</strong></p>
          <ul>
            ${result.addresses.map(ip => {
              const isCloudflare = result.cloudflareIPs && result.cloudflareIPs.includes(ip);
              return `<li>${escapeHtml(ip)}${isCloudflare ? ' <span class="badge">Cloudflare</span>' : ''}</li>`;
            }).join('')}
          </ul>
        </div>
      `;
    } else {
      dnsResult.innerHTML = `
        <div class="diagnostic-error">
          <p>✗ DNS lookup failed</p>
          <p>${escapeHtml(result.error || result.message)}</p>
        </div>
      `;
    }
  } catch (error) {
    dnsResult.innerHTML = `
      <div class="diagnostic-error">
        <p>Error: ${escapeHtml(error.message)}</p>
      </div>
    `;
  } finally {
    dnsLookupBtn.disabled = false;
  }
}

/**
 * Refresh process information
 */
async function refreshProcessInfo() {
  try {
    const result = await window.electronAPI.getProcessInfo();

    if (result.success) {
      const info = result.info;

      // Update cloudflared status
      if (info.cloudflared.running) {
        const statusText = info.cloudflared.established ? 'Running (Established)' : 'Running (Connecting...)';
        cloudflaredStatus.textContent = `${statusText} - PID: ${info.cloudflared.pid}`;
        cloudflaredStatus.className = 'status-running';
      } else {
        cloudflaredStatus.textContent = 'Not Running';
        cloudflaredStatus.className = '';
      }

      // Update RDP status
      if (info.rdp.connected) {
        rdpStatus.textContent = info.rdp.client ? `Connected (${info.rdp.client})` : 'Connected';
        rdpStatus.className = 'status-running';
      } else {
        rdpStatus.textContent = 'Not Connected';
        rdpStatus.className = '';
      }
    }
  } catch (error) {
    console.error('Failed to refresh process info:', error);
  }
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
