/**
 * Simple state management for the UI
 */
class UIState {
  constructor() {
    this.state = {
      connected: false,
      connecting: false,
      hostname: '',
      tunnelStatus: 'disconnected',
      rdpConnected: false
    };
    this.listeners = [];
  }

  /**
   * Update state
   * @param {Object} updates - State updates
   */
  setState(updates) {
    this.state = { ...this.state, ...updates };
    this.notifyListeners();
  }

  /**
   * Get current state
   * @returns {Object} Current state
   */
  getState() {
    return { ...this.state };
  }

  /**
   * Subscribe to state changes
   * @param {Function} listener - Callback function
   */
  subscribe(listener) {
    this.listeners.push(listener);
  }

  /**
   * Notify all listeners of state changes
   */
  notifyListeners() {
    this.listeners.forEach(listener => listener(this.state));
  }
}

// Create global app state
const appState = new UIState();
