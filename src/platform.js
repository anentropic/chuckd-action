'use strict';

/**
 * Map of GitHub Actions runner OS/arch combinations to chuckd artifact platform names.
 * RUNNER_OS values: "Linux" | "Windows" | "macOS"
 * RUNNER_ARCH values: "X86" | "X64" | "ARM" | "ARM64"
 */
const PLATFORM_MAP = {
  'Linux/X64':   'Linux-x86_64',
  'Linux/ARM64': 'Linux-aarch64',
};

/**
 * Detect the runner platform and return the corresponding artifact platform name.
 *
 * @param {object} runner - Runner environment info
 * @param {string} runner.os - Value of RUNNER_OS env var
 * @param {string} runner.arch - Value of RUNNER_ARCH env var
 * @returns {string} Platform name used in chuckd artifact filenames (e.g. "Linux-x86_64")
 * @throws {Error} If the platform is not supported
 */
function detectPlatform(runner) {
  const key = `${runner.os}/${runner.arch}`;
  const platformName = PLATFORM_MAP[key];
  if (!platformName) {
    throw new Error(
      `Unsupported platform: ${runner.os}/${runner.arch}. ` +
      `Consider using the Docker image instead: docker pull anentropic/chuckd`
    );
  }
  return platformName;
}

module.exports = { detectPlatform, PLATFORM_MAP };
