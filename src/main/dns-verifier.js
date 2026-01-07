const dns = require('dns').promises;
const { CLOUDFLARE_IPV4_RANGES } = require('./constants');

/**
 * Check if an IP address is within a CIDR range
 * @param {string} ip - IP address to check
 * @param {string} cidr - CIDR range (e.g., "104.16.0.0/13")
 * @returns {boolean}
 */
function isIpInCidr(ip, cidr) {
  const [range, bits] = cidr.split('/');
  const mask = ~(2 ** (32 - parseInt(bits)) - 1);

  const ipToInt = (ipStr) => {
    return ipStr.split('.').reduce((int, octet) => (int << 8) + parseInt(octet), 0) >>> 0;
  };

  return (ipToInt(ip) & mask) === (ipToInt(range) & mask);
}

/**
 * Check if an IP is in any Cloudflare IP range
 * @param {string} ip - IP address to check
 * @returns {boolean}
 */
function isIpInCloudflareRanges(ip) {
  return CLOUDFLARE_IPV4_RANGES.some(range => isIpInCidr(ip, range));
}

/**
 * Perform DNS lookup and verify if hostname points to Cloudflare
 * @param {string} hostname - The hostname to lookup
 * @returns {Promise<{success: boolean, addresses?: string[], isCloudflare?: boolean, message: string, error?: string}>}
 */
async function verifyDns(hostname) {
  try {
    // Validate hostname
    if (!hostname || typeof hostname !== 'string') {
      throw new Error('Invalid hostname');
    }

    // Resolve hostname to IPv4 addresses
    const addresses = await dns.resolve4(hostname);

    // Check if any resolved IP is in Cloudflare ranges
    const cloudflareIPs = addresses.filter(ip => isIpInCloudflareRanges(ip));
    const isCloudflare = cloudflareIPs.length > 0;

    return {
      success: true,
      addresses,
      isCloudflare,
      cloudflareIPs,
      message: isCloudflare
        ? `Hostname resolves to Cloudflare (${cloudflareIPs.length}/${addresses.length} IPs)`
        : 'Hostname does not resolve to Cloudflare IP ranges'
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
      message: `DNS lookup failed: ${error.message}`
    };
  }
}

module.exports = { verifyDns, isIpInCloudflareRanges };
