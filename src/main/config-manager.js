const { app } = require('electron');
const fs = require('fs').promises;
const path = require('path');

// Settings folder used before the app was renamed from "Cloudflare Tunnel
// Manager" (Electron names the userData folder after the product).
const LEGACY_APP_NAMES = ['Cloudflare Tunnel Manager'];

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
      // No config yet: carry settings over from before the rename, else defaults
      if (error.code === 'ENOENT') {
        const legacy = await this.loadLegacy();
        return legacy ? { ...DEFAULT_CONFIG, ...legacy } : { ...DEFAULT_CONFIG };
      }
      throw error;
    }
  }

  /**
   * Read config.json from a pre-rename settings folder, if one exists.
   * It is only read here; the first save writes it to the new location.
   * @returns {Promise<Object|null>}
   */
  async loadLegacy() {
    for (const name of LEGACY_APP_NAMES) {
      const legacyPath = path.join(app.getPath('appData'), name, 'config.json');
      if (legacyPath === this.configPath) continue;
      try {
        const saved = JSON.parse(await fs.readFile(legacyPath, 'utf8'));
        saved.connectionType ??= saved.lastHostname ? 'cloudflare' : null;
        return saved;
      } catch {
        // missing or unreadable - try the next one
      }
    }
    return null;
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
