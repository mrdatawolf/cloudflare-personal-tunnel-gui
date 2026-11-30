/**
 * Connection tab logic
 */

// UI Elements
let hostnameInput;
let connectBtn;
let disconnectBtn;
let connectionStatus;
let statusMessage;
let statusSub;

/**
 * Initialize connection tab
 */
function initConnectionTab() {
  hostnameInput = document.getElementById('hostname');
  connectBtn = document.getElementById('connect-btn');
  disconnectBtn = document.getElementById('disconnect-btn');
  connectionStatus = document.getElementById('connection-status');
  statusMessage = document.getElementById('status-message');
  statusSub = document.getElementById('status-sub');

  // Event listeners
  connectBtn.addEventListener('click', handleConnect);
  disconnectBtn.addEventListener('click', handleDisconnect);

  // Allow Enter key to connect
  hostnameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !connectBtn.disabled) {
      handleConnect();
    }
  });

  // Subscribe to state changes
  appState.subscribe(updateConnectionUI);

  // Load saved config
  loadSavedConfig();

  // Setup event listeners for main process events
  setupMainProcessListeners();
}

/**
 * Load saved configuration
 */
async function loadSavedConfig() {
  try {
    const result = await window.electronAPI.loadConfig();
    if (result.success && result.config.lastHostname) {
      // Don't clobber anything typed (or saved from the setup helper) meanwhile
      if (!hostnameInput.value.trim()) {
        hostnameInput.value = result.config.lastHostname;
        appState.setState({ hostname: result.config.lastHostname });
      }
    }
  } catch (error) {
    console.error('Failed to load config:', error);
  }
}

/**
 * Setup listeners for events from main process
 */
function setupMainProcessListeners() {
  // Tunnel status changes
  window.electronAPI.onTunnelStatusChanged((data) => {
    console.log('Tunnel status changed:', data);
    updateStatusDisplay(data.status, data.message);

    if (data.status === 'connected' || data.status === 'established') {
      appState.setState({ connected: true, connecting: false, tunnelStatus: data.status });
    } else if (data.status === 'disconnected') {
      appState.setState({ connected: false, connecting: false, tunnelStatus: 'disconnected' });
    } else if (data.status === 'reconnecting') {
      appState.setState({ connected: false, connecting: true, tunnelStatus: 'reconnecting' });
    } else if (data.status === 'error') {
      appState.setState({ connected: false, connecting: false, tunnelStatus: 'error' });
    }
  });

  // RDP disconnected
  window.electronAPI.onRdpDisconnected((data) => {
    console.log('RDP disconnected:', data);
    appState.setState({
      connected: false,
      connecting: false,
      rdpConnected: false,
      tunnelStatus: 'disconnected'
    });
    showStatus('RDP session ended, tunnel closed', 'info');
  });

  // Cloudflare Access requires browser authentication
  window.electronAPI.onAuthRequired((data) => {
    console.log('Authentication required:', data);
    showAuthPrompt(data.url);
  });

  // Errors
  window.electronAPI.onError((data) => {
    console.error('Error from main process:', data);
    showError(data.message);
  });
}

/**
 * Handle connect button click
 */
async function handleConnect() {
  const hostname = hostnameInput.value.trim();

  if (!hostname) {
    showError('Please enter a hostname');
    hostnameInput.focus();
    return;
  }

  if (!isValidHostname(hostname)) {
    showError('That doesn\'t look like a hostname (e.g. username-business.yourdomain.com).');
    hostnameInput.focus();
    return;
  }

  // Missing cloudflared / busy port: open the setup helper instead of failing
  if (await prechecksBlockConnect()) {
    return;
  }

  try {
    appState.setState({ connecting: true, hostname });
    updateButtonStates();
    showStatus('Connecting to tunnel...', 'info');

    const result = await window.electronAPI.startTunnel(hostname);

    if (result.success) {
      // Save config
      await window.electronAPI.saveConfig(hostname);
      appState.setState({ connected: true, connecting: false });
      if (result.warning) {
        showStatus(result.warning, 'warning');
      } else {
        showStatus('Tunnel started, launching RDP...', 'success');
      }
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    appState.setState({ connecting: false, connected: false });
    showError('Failed to start tunnel: ' + error.message);
  }

  updateButtonStates();
}

/**
 * Handle disconnect button click
 */
async function handleDisconnect() {
  try {
    showStatus('Disconnecting...', 'info');
    const result = await window.electronAPI.stopTunnel();

    if (result.success) {
      appState.setState({ connected: false, tunnelStatus: 'disconnected' });
      showStatus('Tunnel disconnected', 'info');
    } else {
      throw new Error(result.error);
    }
  } catch (error) {
    showError('Failed to stop tunnel: ' + error.message);
  }

  updateButtonStates();
}

/**
 * Update connection UI based on state
 */
function updateConnectionUI(state) {
  updateButtonStates();
  updateConnectionStatusIndicator(state);
}

/**
 * Update button states
 */
function updateButtonStates() {
  const state = appState.getState();

  const active = state.connected || state.connecting;

  connectBtn.hidden = active;
  disconnectBtn.hidden = !active;
  const cancelling = state.connecting && !state.connected;
  disconnectBtn.textContent = cancelling ? 'Cancel' : 'Disconnect';
  disconnectBtn.className = `btn large ${cancelling ? 'secondary' : 'danger'}`;
  hostnameInput.disabled = active;
}

/**
 * Update connection status indicator
 */
function updateConnectionStatusIndicator(state) {
  connectionStatus.className = 'status-hero';
  const statusText = connectionStatus.querySelector('.status-text');
  const hostname = state.hostname || hostnameInput.value.trim();

  if (state.connected) {
    connectionStatus.classList.add('status-connected');
    statusText.textContent = 'Connected';
    statusSub.textContent = hostname ? `Tunnel to ${hostname}` : 'Tunnel is up';
  } else if (state.connecting) {
    connectionStatus.classList.add('status-connecting');
    statusText.textContent = state.tunnelStatus === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
    statusSub.textContent = hostname ? `Opening a tunnel to ${hostname}` : 'Opening tunnel';
  } else {
    connectionStatus.classList.add('status-disconnected');
    statusText.textContent = 'Disconnected';
    statusSub.textContent = 'Ready when you are';
  }
}

/**
 * Update status display from main process events
 */
function updateStatusDisplay(status, message) {
  const statusClass = {
    'starting': 'info',
    'established': 'success',
    'connected': 'success',
    'disconnected': 'info',
    'error': 'error',
    'timeout': 'warning',
    'reconnecting': 'warning',
    'rdp-unavailable': 'warning'
  }[status] || 'info';

  showStatus(message, statusClass);
}

/**
 * Show status message
 */
function showStatus(message, type = 'info') {
  statusMessage.className = 'status-details ' + type;
  statusMessage.textContent = message;

  // Auto-clear info messages after 5 seconds
  if (type === 'info' || type === 'success') {
    setTimeout(() => {
      if (statusMessage.textContent === message) {
        statusMessage.textContent = '';
      }
    }, 5000);
  }
}

/**
 * Show error message
 */
function showError(message) {
  showStatus(message, 'error');
}

/**
 * Show the Cloudflare Access authentication prompt with a clickable link,
 * instead of dumping the raw auth URL as text.
 */
function showAuthPrompt(url) {
  statusMessage.className = 'status-details info';
  statusMessage.textContent = '';

  const text = document.createElement('p');
  text.textContent = 'Cloudflare Access requires authentication to continue.';

  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'btn helper';
  link.textContent = 'Open Authentication Page';
  link.addEventListener('click', () => {
    window.electronAPI.openExternal(url);
  });

  statusMessage.appendChild(text);
  statusMessage.appendChild(link);
}
