/**
 * Main application initialization
 */

// Tab switching
function initTabSwitching() {
  const tabButtons = document.querySelectorAll('.tab-button');
  const tabContents = document.querySelectorAll('.tab-content');

  tabButtons.forEach(button => {
    button.addEventListener('click', () => {
      const tabName = button.dataset.tab;

      // Remove active class from all buttons and contents
      tabButtons.forEach(btn => btn.classList.remove('active'));
      tabContents.forEach(content => content.classList.remove('active'));

      // Add active class to clicked button and corresponding content
      button.classList.add('active');
      document.getElementById(`${tabName}-tab`).classList.add('active');
    });
  });
}

// Modal management
function initModals() {
  const setupModal = document.getElementById('setup-modal');
  const installHelperModal = document.getElementById('install-helper-modal');
  const helpBtn = document.getElementById('help-btn');

  // Help button click - show setup guide
  helpBtn.addEventListener('click', () => {
    showModal('setup-modal');
  });

  // Close buttons
  const closeButtons = document.querySelectorAll('.close-modal');
  closeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      closeAllModals();
    });
  });

  // Click outside modal to close
  window.addEventListener('click', (event) => {
    if (event.target.classList.contains('modal')) {
      closeAllModals();
    }
  });

  // Handle external links in modals
  const externalLinks = document.querySelectorAll('.external-link');
  externalLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const url = link.getAttribute('href');
      if (url) {
        window.electronAPI.openExternal(url);
      }
    });
  });
}

function showModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('show');
  } else {
    console.error('Modal not found with id:', modalId);
  }
}

function closeAllModals() {
  const modals = document.querySelectorAll('.modal');
  modals.forEach(modal => modal.classList.remove('show'));
}

// Global function to open external URLs
function openExternal(url) {
  // This uses the shell module - need to expose it via preload
  window.electronAPI.openExternal?.(url) || console.log('Open:', url);
}

// Make functions globally available for onclick handlers
window.showModal = showModal;
window.openExternal = openExternal;

// Initialize app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  console.log('Initializing Cloudflare Tunnel Manager...');

  // Initialize tab switching
  initTabSwitching();

  // Initialize modals
  initModals();

  // Initialize connection tab
  initConnectionTab();

  // Initialize diagnostics tab
  initDiagnosticsTab();

  console.log('Application initialized successfully');
});
