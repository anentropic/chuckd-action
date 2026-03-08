'use strict';

const https = require('https');

/**
 * Validate that a user-specified version is compatible with this action's supported range.
 *
 * @param {string} version - Version string to validate (e.g. "1.0.2")
 * @param {string} compatRange - Compatible range prefix (e.g. "1.0")
 * @returns {string} The validated version string (for chaining)
 * @throws {Error} If the version is not compatible
 */
function validateVersion(version, compatRange) {
  if (!version || !version.startsWith(compatRange + '.')) {
    throw new Error(
      `Version "${version}" is not compatible with this action. ` +
      `Requires ${compatRange}.x but got "${version}".`
    );
  }
  return version;
}

/**
 * Filter a releases array for the latest compatible, non-draft, non-prerelease release.
 *
 * @param {Array<{tag_name: string, draft: boolean, prerelease: boolean}>} releases
 * @param {string} compatRange - Compatible range prefix (e.g. "1.0")
 * @returns {string} The tag_name of the latest compatible release
 * @throws {Error} If no compatible release is found
 */
function filterCompatibleRelease(releases, compatRange) {
  const prefix = compatRange + '.';
  const compatible = releases.filter(
    (r) => !r.draft && !r.prerelease && r.tag_name.startsWith(prefix)
  );
  if (compatible.length === 0) {
    throw new Error(
      `No chuckd release found matching ${compatRange}.x. ` +
      `Check https://github.com/anentropic/chuckd/releases for available releases.`
    );
  }
  // GitHub API returns releases in reverse-chronological order, so first match is newest
  return compatible[0].tag_name;
}

/**
 * Fetch all releases from the chuckd GitHub repository.
 *
 * @param {string} token - GitHub token for authenticated requests (higher rate limit)
 * @returns {Promise<Array>} Parsed JSON array of release objects
 */
function fetchReleases(token) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.github.com',
      path: '/repos/anentropic/chuckd/releases?per_page=100',
      method: 'GET',
      headers: {
        'User-Agent': 'chuckd-action',
        'Accept': 'application/vnd.github+json',
        ...(token ? { 'Authorization': `token ${token}` } : {}),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error(
            `GitHub API request failed with status ${res.statusCode}: ${data}`
          ));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Failed to parse GitHub API response: ${e.message}`));
        }
      });
    });

    req.on('error', (err) => {
      reject(new Error(`GitHub API request failed: ${err.message}`));
    });

    req.end();
  });
}

/**
 * Query GitHub API and resolve the latest compatible chuckd release version.
 *
 * @param {string} compatRange - Compatible range prefix (e.g. "1.0")
 * @param {string} token - GitHub token for authenticated requests
 * @returns {Promise<string>} The resolved version tag (e.g. "1.0.2")
 * @throws {Error} If no compatible release is found
 */
async function resolveLatestVersion(compatRange, token) {
  const releases = await fetchReleases(token);
  return filterCompatibleRelease(releases, compatRange);
}

module.exports = { validateVersion, filterCompatibleRelease, fetchReleases, resolveLatestVersion };
