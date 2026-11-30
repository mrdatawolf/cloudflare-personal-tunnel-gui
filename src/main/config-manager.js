const { app } = require('electron');
const fs = require('fs').promises;
const path = require('path');

const DEFAULT_CONFIG = {
  lastHostname: '',
  theme: 'system' // 'system' | 'light' | 'dark'
};

class ConfigManager {
  constructor() {
    this.configPath = path.join(app.getPath('userData'), 'config.json');
  }

  /**
   * Load configuration from file, filling in defaults for missing keys
   * @returns {Promise<{lastHostname: string, theme: string}>}
   */
  async load() {
    try {
      const data = await fs.readFile(this.configPath, 'utf8');
      return { ...DEFAULT_CONFIG, ...JSON.parse(data) };
    } catch (error) {
      // Return default config if file doesn't exist
      if (error.code === 'ENOENT') {
        return { ...DEFAULT_CONFIG };
      }
      throw error;
    }
  }

  /**
   * Merge the given keys into the saved configuration
   * @param {Object} updates
   * @returns {Promise<Object>} the full saved config
   */
  async update(updates) {
    const config = {
      ...(await this.load().catch(() => ({ ...DEFAULT_CONFIG }))),
      ...updates,
      savedAt: new Date().toISOString()
    };

    try {
      await fs.mkdir(path.dirname(this.configPath), { recursive: true });
      await fs.writeFile(this.configPath, JSON.stringify(config, null, 2), 'utf8');
      return config;
    } catch (error) {
      console.error('[ConfigManager] Error saving config:', error);
      throw error;
    }
  }

  /**
   * Save the last used hostname
   * @param {string} hostname
   * @returns {Promise<Object>}
   */
  async save(hostname) {
    return this.update({ lastHostname: hostname });
  }
}

// Create singleton instance
const configManager = new ConfigManager();

module.exports = { configManager };
