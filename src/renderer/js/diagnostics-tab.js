/**
 * Diagnostics tab logic
 * (System checks in this tab are rendered by precheck.js.)
 */

// UI Elements
let dnsHostnameInput;
let dnsLookupBtn;
let dnsResult;
let refreshProcessesBtn;
let cloudflaredStatus;
let rdpStatus;

/**
 * Initialize diagnostics tab
 */
function initDiagnosticsTab() {
  dnsHostnameInput = document.getElementById('dns-hostname');
  dnsLookupBtn = document.getElementById('dns-lookup-btn');
  dnsResult = document.getElementById('dns-result');
  refreshProcessesBtn = document.getElementById('refresh-processes-btn');
  cloudflaredStatus = document.getElementById('cloudflared-status');
  rdpStatus = document.getElementById('rdp-status');

  // Event listeners
  dnsLookupBtn.addEventListener('click', performDnsLookup);
  refreshProcessesBtn.addEventListener('click', refreshProcessInfo);

  // Allow Enter key in DNS hostname input
  dnsHostnameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      performDnsLookup();
    }
  });

  // Auto-refresh process info periodically
  setInterval(refreshProcessInfo, 5000);
  refreshProcessInfo();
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
        const statusText = info.cloudflared.established ? 'Running, established' : 'Running, connecting…';
        cloudflaredStatus.textContent = `${statusText} · PID ${info.cloudflared.pid}`;
        cloudflaredStatus.className = 'status-running';
      } else {
        cloudflaredStatus.textContent = 'Not running';
        cloudflaredStatus.className = '';
      }

      // Update RDP status
      if (info.rdp.connected) {
        rdpStatus.textContent = info.rdp.client ? `Connected (${info.rdp.client})` : 'Connected';
        rdpStatus.className = 'status-running';
      } else {
        rdpStatus.textContent = 'Not connected';
        rdpStatus.className = '';
      }
    }
  } catch (error) {
    console.error('Failed to refresh process info:', error);
  }
}
