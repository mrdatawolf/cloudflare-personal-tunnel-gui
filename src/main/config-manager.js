const { app } = require('electron');
const fs = require('fs').promises;
const path = require('path');

const DEFAULT_CONFIG = {
  lastHostname: '',
  teleportHost: '',
  connectionType: null,
  theme: 'system' // 'system' | 'light' | 'dark'
};

class ConfigManager {
  constructor() {
    this.pendingUpdate = Promise.resolve();
    this.configPath = path.join(app.getPath('userData'), 'config.json');
  }

  /**
   * Load configuration from file, filling in defaults for missing keys
   * @returns {Promise<{lastHostname: string, teleportHost: string, connectionType: string|null, theme: string}>}
   */
  async load() {
    try {
      const data = await fs.readFile(this.configPath, 'utf8');
      const saved = JSON.parse(data);
      const config = { ...DEFAULT_CONFIG, ...saved };
      config.connectionType ??= config.lastHostname ? 'cloudflare' : null;
      return config;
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
  update(updates) {
    const update = this.pendingUpdate.then(() => this.writeUpdate(updates));
    this.pendingUpdate = update.catch(() => {});
    return update;
  }

  async writeUpdate(updates) {
    const config = {
      ...(await this.load()),
      ...updates,
      savedAt: new Date().toISOString()
    };

    try {
      await fs.mkdir(path.dirname(this.configPath), { recursive: true });
      const temporaryPath = this.configPath + '.tmp';
      await fs.writeFile(temporaryPath, JSON.stringify(config, null, 2), 'utf8');
      await fs.rename(temporaryPath, this.configPath);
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
