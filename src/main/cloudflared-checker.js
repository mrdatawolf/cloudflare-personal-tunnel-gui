const { exec } = require('child_process');
const { CLOUDFLARED_DOWNLOAD_URL } = require('./constants');

/**
 * Check if cloudflared is installed
 * @returns {Promise<{installed: boolean, version?: string, message: string, downloadUrl?: string}>}
 */
async function checkCloudflaredInstalled() {
  return new Promise((resolve) => {
    exec('cloudflared --version', (error, stdout, stderr) => {
      if (error) {
        resolve({
          installed: false,
          message: 'cloudflared not found in PATH. Please install cloudflared.',
          downloadUrl: CLOUDFLARED_DOWNLOAD_URL
        });
      } else {
        const output = stdout || stderr;
        const version = output.trim();
        resolve({
          installed: true,
          version,
          message: `cloudflared is installed (${version})`
        });
      }
    });
  });
}

module.exports = { checkCloudflaredInstalled };
