import * as tc from '@actions/tool-cache';
import * as core from '@actions/core';
import { detectPlatform } from './platform.js';
import { resolveLatestVersion, validateVersion } from './version.js';
import { runValidation } from './validate.js';

const CHUCKD_COMPAT = '1.0';

export async function run() {
  try {
    // 1. Platform detection
    const platformName = detectPlatform({
      os: process.env.RUNNER_OS,
      arch: process.env.RUNNER_ARCH,
    });
    core.info(`Platform: ${platformName}`);

    // 2. Version resolution
    const token = core.getInput('github-token');
    let version = core.getInput('version');
    if (!version) {
      version = await resolveLatestVersion(CHUCKD_COMPAT, token);
      core.info(`Resolved latest compatible version: ${version}`);
    } else {
      validateVersion(version, CHUCKD_COMPAT);
      core.info(`Using specified version: ${version}`);
    }

    // 3. Check tool cache
    const toolName = 'chuckd';
    let cachedPath = tc.find(toolName, version);

    if (!cachedPath) {
      // 4. Download from GitHub releases
      const tarball = `chuckd-${platformName}-${version}.tar.gz`;
      const downloadUrl = `https://github.com/anentropic/chuckd/releases/download/${version}/${tarball}`;
      core.info(`Downloading chuckd ${version} for ${platformName}`);

      const downloadPath = await tc.downloadTool(
        downloadUrl,
        undefined,
        `token ${token}`
      );
      const extractedPath = await tc.extractTar(downloadPath);
      cachedPath = await tc.cacheDir(extractedPath, toolName, version);
    } else {
      core.info(`Using cached chuckd ${version}`);
    }

    // 5. Add to PATH
    core.addPath(cachedPath);
    core.info(`chuckd ${version} available on PATH`);

    // 6. Run validation
    await runValidation();

  } catch (error) {
    core.setFailed(error.message);
  }
}

run();
