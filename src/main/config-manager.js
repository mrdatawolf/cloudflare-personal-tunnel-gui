const { app } = require('electron');
const fs = require('fs').promises;
const path = require('path');

class ConfigManager {
  constructor() {
    this.configPath = path.join(app.getPath('userData'), 'config.json');
  }

  /**
   * Load configuration from file
   * @returns {Promise<{lastHostname: string}>}
   */
  async load() {
    try {
      const data = await fs.readFile(this.configPath, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      // Return default config if file doesn't exist
      if (error.code === 'ENOENT') {
        return { lastHostname: '' };
      }
      throw error;
    }
  }

  /**
   * Save configuration to file
   * @param {string} hostname - The hostname to save
   * @returns {Promise<void>}
   */
  async save(hostname) {
    const config = {
      lastHostname: hostname,
      savedAt: new Date().toISOString()
    };

    try {
      // Ensure directory exists
      const dir = path.dirname(this.configPath);
      await fs.mkdir(dir, { recursive: true });

      // Write config
      await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), 'utf8');
    } catch (error) {
      console.error('[ConfigManager] Error saving config:', error);
      throw error;
    }
  }
}

// Create singleton instance
const configManager = new ConfigManager();

module.exports = { configManager };
