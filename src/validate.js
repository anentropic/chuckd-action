import * as core from '@actions/core';
import { spawn } from 'node:child_process';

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

  // git-compare mode is not yet implemented
  if (mode === 'git-compare') {
    core.setFailed('git-compare mode (base-ref) is not yet implemented');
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

  // Set the exit-code output for downstream steps
  core.setOutput('exit-code', String(result.exitCode));

  // Handle exit codes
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
