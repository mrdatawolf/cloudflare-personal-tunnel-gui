/**
 * Small DOM helpers shared by the renderer scripts.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an icon element referencing a symbol in the page's icon sprite.
 * @param {string} name - symbol id without the "i-" prefix
 */
function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

/**
 * Create an element with optional class, text and children.
 */
function el(tag, { className, text, attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, value);
    }
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Hostname format check (mirrors validateHostname in the main process)
 */
function isValidHostname(hostname) {
  return /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(hostname);
}
