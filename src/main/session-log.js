/**
 * In-memory, timestamped log of everything that happens during tunnel
 * sessions (cloudflared stdout/stderr, spawn arguments, exit codes, app
 * decisions). Surfaced in the Troubleshoot dialog so users can see - and
 * send to an admin - exactly what happened, without opening DevTools.
 *
 * Nothing is written to disk unless the user explicitly saves a report.
 */

const MAX_ENTRIES = 2000;

// Cloudflare Access tokens are JWTs; never let one reach the UI, clipboard
// or a saved report, even if cloudflared prints it at debug level.
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const TOKEN_ASSIGNMENT_PATTERN = /((?:cf-access-token|cf_authorization|token)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi;

function redact(text) {
  return String(text)
    .replace(JWT_PATTERN, '[redacted-token]')
    .replace(TOKEN_ASSIGNMENT_PATTERN, '$1[redacted]');
}

class SessionLog {
  constructor() {
    this.entries = [];
  }

  /**
   * @param {'app'|'stdout'|'stderr'|'probe'} source
   * @param {string} text - may contain several lines; each becomes an entry
   */
  add(source, text) {
    const time = new Date().toISOString();
    for (const line of redact(text).split(/\r?\n/)) {
      if (!line.trim()) continue;
      this.entries.push({ time, source, line });
    }
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
  }

  clear() {
    this.entries = [];
  }

  toText() {
    return this.entries
      .map(({ time, source, line }) => `${time} [${source}] ${line}`)
      .join('\n');
  }
}

const sessionLog = new SessionLog();

module.exports = { sessionLog, redact };
