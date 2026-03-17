import * as core from '@actions/core';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

/**
 * Reads all validation-related inputs from the GitHub Actions environment.
 * @returns {object} Plain object with camelCase input keys
 */
export function readInputs() {
  return {
    schemaPattern: core.getInput('schema-pattern'),
    schemaFile: core.getInput('schema-file'),
    previousSchemas: core.getInput('previous-schemas'),
    baseRef: core.getInput('base-ref'),
    format: core.getInput('format'),
    compatibility: core.getInput('compatibility'),
    logLevel: core.getInput('log-level'),
    outputFormat: core.getInput('output-format'),
  };
}

/**
 * Determines which validation mode to use based on the provided inputs.
 * @param {object} inputs - Object with schemaPattern, schemaFile, previousSchemas, baseRef
 * @returns {'glob'|'explicit'|'git-compare'} The detected mode
 * @throws {Error} If inputs are invalid or conflicting
 */
export function detectMode(inputs) {
  const { schemaPattern, schemaFile, previousSchemas, baseRef } = inputs;

  const hasPattern = !!(schemaPattern && schemaPattern.trim());
  const hasFile = !!(schemaFile && schemaFile.trim());
  const hasPrevious = !!(previousSchemas && previousSchemas.trim());
  const hasBaseRef = !!(baseRef && baseRef.trim());

  // Glob mode: schema-pattern only, no conflicting inputs
  if (hasPattern && !hasFile && !hasPrevious && !hasBaseRef) {
    return 'glob';
  }

  // Explicit mode: schema-file + previous-schemas, no conflicting inputs
  if (hasFile && hasPrevious && !hasPattern && !hasBaseRef) {
    return 'explicit';
  }

  // Git-compare mode: schema-file + base-ref, no conflicting inputs
  if (hasFile && hasBaseRef && !hasPattern && !hasPrevious) {
    return 'git-compare';
  }

  // Everything else is invalid
  throw new Error(
    'Invalid input combination. Use one of: ' +
    '(1) schema-pattern for glob mode, ' +
    '(2) schema-file + previous-schemas for explicit mode, ' +
    '(3) schema-file + base-ref for git-compare mode.'
  );
}

/**
 * Builds the CLI argument array for chuckd.
 * @param {'glob'|'explicit'|'git-compare'} mode - The validation mode
 * @param {object} inputs - Object with format, compatibility, logLevel, outputFormat, schemaPattern, schemaFile, previousSchemas
 * @returns {string[]} Array of CLI arguments
 */
export function buildArgs(mode, inputs) {
  const { format, compatibility, logLevel, outputFormat, schemaPattern, schemaFile, previousSchemas } = inputs;
  const args = [];

  if (format) {
    args.push('--format', format);
  }
  if (compatibility) {
    args.push('--compatibility', compatibility);
  }
  if (logLevel) {
    args.push('--log-level', logLevel);
  }
  if (outputFormat) {
    args.push('--output', outputFormat);
  }

  if (mode === 'glob') {
    args.push(schemaPattern);
  } else if (mode === 'explicit') {
    const prevFiles = previousSchemas.split(/\s+/).filter(Boolean);
    args.push(...prevFiles);
    args.push(schemaFile);
  }

  return args;
}

/**
 * Spawns the chuckd binary with the given arguments.
 * Always resolves — never rejects. Exit code -1 on spawn error.
 * @param {string[]} args - CLI arguments to pass to chuckd
 * @returns {Promise<{exitCode: number, stdout: string, stderr: string}>}
 */
function runChuckd(args) {
  return new Promise((resolve) => {
    const proc = spawn('chuckd', args);
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      resolve({ exitCode: code, stdout, stderr });
    });

    proc.on('error', (err) => {
      resolve({ exitCode: -1, stdout: '', stderr: err.message });
    });
  });
}

/**
 * Extracts the previous schema version from a base git ref using git show.
 * Detects shallow clones and fails with helpful advice.
 * Writes the file content to a temp file and returns the path.
 * @param {string} baseRef - The base git ref (e.g. 'main', 'origin/main')
 * @param {string} schemaFile - Relative path to the schema file in the repo
 * @returns {Promise<string>} Path to the written temp file
 */
export async function extractBaseRefSchema(baseRef, schemaFile) {
  // Step 1: Detect shallow clone
  const { stdout: shallowOut } = await execFileAsync('git', ['rev-parse', '--is-shallow-repository']);
  if (shallowOut.trim() === 'true') {
    throw new Error(
      'Shallow clone detected. Set fetch-depth: 0 in your actions/checkout step:\n' +
      '  - uses: actions/checkout@v4\n' +
      '    with:\n' +
      '      fetch-depth: 0'
    );
  }

  // Step 2: Extract file content from base ref
  const gitRef = `${baseRef}:${schemaFile}`;
  let fileContent;
  try {
    const result = await execFileAsync('git', ['show', gitRef]);
    fileContent = result.stdout;
  } catch (err) {
    throw new Error(`Failed to read ${schemaFile} from ref '${baseRef}': ${err.stderr || err.message}`);
  }

  // Step 3: Write to temp file
  const tmpDir = process.env.RUNNER_TEMP || os.tmpdir();
  const ext = path.extname(schemaFile);
  const basename = path.basename(schemaFile, ext);
  const tmpPath = path.join(tmpDir, `chuckd-base-${basename}-${Date.now()}${ext}`);
  await writeFile(tmpPath, fileContent);
  return tmpPath;
}

/**
 * Main validation function. Reads inputs, detects mode, spawns chuckd,
 * logs output inside a collapsible group, sets exit-code output, and
 * annotates the GHA log with the appropriate message.
 */
export async function runValidation() {
  const inputs = readInputs();

  // Detect mode — bail out on invalid input combinations
  let mode;
  try {
    mode = detectMode(inputs);
  } catch (err) {
    core.setFailed(err.message);
    return;
  }

  // For git-compare mode, extract previous schema from base ref
  // then treat as explicit mode with the temp file path
  if (mode === 'git-compare') {
    let tmpPath;
    try {
      tmpPath = await extractBaseRefSchema(inputs.baseRef, inputs.schemaFile);
    } catch (err) {
      core.setFailed(err.message);
      return;
    }
    // Reuse explicit mode args with the extracted temp file as previous schema
    const gitCompareInputs = { ...inputs, previousSchemas: tmpPath };
    const args = buildArgs('explicit', gitCompareInputs);

    core.startGroup('chuckd schema validation');
    let result;
    try {
      result = await runChuckd(args);
      if (result.stderr) {
        core.info(result.stderr);
      }
      if (result.stdout) {
        core.info(result.stdout);
      }
    } finally {
      core.endGroup();
    }

    handleExitCode(result, inputs);
    return;
  }

  const args = buildArgs(mode, inputs);

  core.startGroup('chuckd schema validation');
  let result;
  try {
    result = await runChuckd(args);
    if (result.stderr) {
      core.info(result.stderr);
    }
    if (result.stdout) {
      core.info(result.stdout);
    }
  } finally {
    core.endGroup();
  }

  handleExitCode(result, inputs);
}

/**
 * Handles chuckd exit codes, setting output and annotating the GHA log.
 * @param {{exitCode: number, stdout: string, stderr: string}} result
 * @param {object} inputs - Validated inputs (for schemaFile/schemaPattern/compatibility)
 */
function handleExitCode(result, inputs) {
  // Set the exit-code output for downstream steps
  core.setOutput('exit-code', String(result.exitCode));

  if (result.exitCode === 0) {
    // Success — no action needed
  } else if (result.exitCode === 1) {
    const schemaName = inputs.schemaFile || inputs.schemaPattern;
    core.error(`Schema incompatibility detected: ${schemaName} is not ${inputs.compatibility} compatible`);
    core.setFailed('Schema incompatibility detected');
  } else if (result.exitCode === 2) {
    core.error('Invalid arguments -- check action inputs');
    if (result.stderr) {
      core.error(result.stderr);
    }
    core.setFailed('Invalid arguments -- check action inputs');
  } else if (result.exitCode === 3) {
    core.error('Runtime error -- file not found or schema parse failure');
    if (result.stderr) {
      core.error(result.stderr);
    }
    core.setFailed('Runtime error -- file not found or schema parse failure');
  } else {
    core.error(`Unexpected exit code ${result.exitCode}`);
    core.setFailed(`Unexpected exit code ${result.exitCode}`);
  }
}
