/**
 * Main application initialization: tabs, dialogs, theme switch
 */

// Tab switching
function initTabSwitching() {
  const tabButtons = document.querySelectorAll('.tab-button');

  tabButtons.forEach(button => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });
}

function showTab(tabName) {
  document.querySelectorAll('.tab-button').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.toggle('active', content.id === `${tabName}-tab`);
  });
}

// Dialogs (native <dialog>: backdrop, focus handling and Esc come for free)
function initModals() {
  document.getElementById('help-btn').addEventListener('click', () => {
    if (connectionType === 'cloudflare') openGuide();
    else openPrecheckHelper({ page: connectionType === 'teleport' ? 'teleport' : 'choice' });
  });

  document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', () => btn.closest('dialog').close());
  });

  // Click on the backdrop closes the dialog
  document.querySelectorAll('dialog.modal').forEach(dialog => {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) dialog.close();
    });
  });

  // External links anywhere in the page (including ones added later)
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a.external-link');
    if (!link) return;
    event.preventDefault();
    const url = link.getAttribute('href');
    if (url) {
      window.electronAPI.openExternal(url);
    }
  });
}

function showModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) {
    console.error('Modal not found with id:', modalId);
    return;
  }
  if (!modal.open) {
    // Only one dialog at a time
    closeAllModals();
    modal.showModal();
    // Don't start with a focus ring on the close button; real inputs
    // (autofocus) keep their focus.
    if (document.activeElement?.classList.contains('close-modal')) {
      document.activeElement.blur();
    }
  }
}

function closeAllModals() {
  document.querySelectorAll('dialog.modal[open]').forEach(modal => modal.close());
}

// Theme switch (System / Light / Dark). The main process applies it via
// nativeTheme, which drives prefers-color-scheme in the CSS.
async function initThemeSwitch() {
  const buttons = document.querySelectorAll('#theme-switch button');

  const markActive = (theme) => {
    buttons.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.theme === theme)));
  };

  buttons.forEach(btn => {
    btn.addEventListener('click', async () => {
      const result = await window.electronAPI.setTheme(btn.dataset.theme);
      if (result.success) markActive(result.theme);
    });
  });

  try {
    const { theme } = await window.electronAPI.getTheme();
    markActive(theme);
  } catch (error) {
    console.error('Failed to load theme:', error);
    markActive('system');
  }
}

// Make functions globally available
window.showModal = showModal;
window.showTab = showTab;

// Initialize app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  console.log('Initializing Cloudflare Tunnel Manager...');

  initTabSwitching();
  initModals();
  initThemeSwitch();
  initConnectionTab();
  initDiagnosticsTab();
  initGuideTab();
  initPrechecks();
  initTroubleshoot();
  loadSavedConfig();

  console.log('Application initialized successfully');
});
