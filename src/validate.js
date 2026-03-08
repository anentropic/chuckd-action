import * as core from '@actions/core';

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
