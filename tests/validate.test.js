import { jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { detectMode, buildArgs } from '../src/validate.js';

describe('detectMode', () => {
  const base = { schemaPattern: '', schemaFile: '', previousSchemas: '', baseRef: '' };

  test('schema-pattern only -> glob mode', () => {
    expect(detectMode({ ...base, schemaPattern: 'schemas/*.json' })).toBe('glob');
  });

  test('schema-file + previous-schemas -> explicit mode', () => {
    expect(detectMode({ ...base, schemaFile: 'v2.json', previousSchemas: 'v1.json' })).toBe('explicit');
  });

  test('schema-file + base-ref -> git-compare mode', () => {
    expect(detectMode({ ...base, schemaFile: 'v2.json', baseRef: 'main' })).toBe('git-compare');
  });

  test('no inputs -> throws with guidance', () => {
    expect(() => detectMode(base)).toThrow(/schema-pattern/);
    expect(() => detectMode(base)).toThrow(/explicit/);
    expect(() => detectMode(base)).toThrow(/git-compare/);
  });

  test('schema-pattern + schema-file -> throws (conflicting)', () => {
    expect(() => detectMode({ ...base, schemaPattern: 'schemas/*.json', schemaFile: 'v2.json' })).toThrow();
  });

  test('previous-schemas + base-ref -> throws (conflicting)', () => {
    expect(() => detectMode({ ...base, schemaFile: 'v2.json', previousSchemas: 'v1.json', baseRef: 'main' })).toThrow();
  });

  test('whitespace-only schema-pattern treated as empty', () => {
    expect(() => detectMode({ ...base, schemaPattern: '   ' })).toThrow();
  });
});

describe('buildArgs', () => {
  const fullFlags = {
    format: 'JSONSCHEMA',
    compatibility: 'BACKWARD',
    logLevel: 'WARN',
    outputFormat: 'JSON',
    schemaPattern: 'schemas/*.json',
    schemaFile: 'v2.json',
    previousSchemas: 'v1.json v0.json',
  };

  test('glob mode with all flags', () => {
    const args = buildArgs('glob', { ...fullFlags });
    expect(args).toEqual([
      '--format', 'JSONSCHEMA',
      '--compatibility', 'BACKWARD',
      '--log-level', 'WARN',
      '--output', 'JSON',
      'schemas/*.json',
    ]);
  });

  test('explicit mode splits previous-schemas on spaces', () => {
    const args = buildArgs('explicit', { ...fullFlags, schemaFile: 'v2.json', previousSchemas: 'v1.json v0.json' });
    expect(args).toContain('v1.json');
    expect(args).toContain('v0.json');
    expect(args).toContain('v2.json');
    // v2.json must be last
    expect(args[args.length - 1]).toBe('v2.json');
  });

  test('explicit mode splits previous-schemas on newlines', () => {
    const args = buildArgs('explicit', { ...fullFlags, schemaFile: 'v2.json', previousSchemas: 'v1.json\nv0.json' });
    expect(args).toContain('v1.json');
    expect(args).toContain('v0.json');
    expect(args[args.length - 1]).toBe('v2.json');
  });

  test('omits flags when inputs are empty strings', () => {
    const args = buildArgs('glob', {
      format: '',
      compatibility: '',
      logLevel: '',
      outputFormat: '',
      schemaPattern: 'schemas/*.json',
    });
    expect(args).toEqual(['schemas/*.json']);
  });

  test('explicit mode orders: previous files then schema-file last', () => {
    const args = buildArgs('explicit', {
      format: '',
      compatibility: '',
      logLevel: '',
      outputFormat: '',
      schemaFile: 'new.json',
      previousSchemas: 'old1.json old2.json old3.json',
    });
    expect(args).toEqual(['old1.json', 'old2.json', 'old3.json', 'new.json']);
  });
});

describe('runValidation', () => {
  let mockCore, mockSpawn, runValidation;

  beforeEach(async () => {
    jest.resetModules();

    mockCore = {
      getInput: jest.fn(() => ''),
      setOutput: jest.fn(),
      setFailed: jest.fn(),
      startGroup: jest.fn(),
      endGroup: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
    };
    jest.unstable_mockModule('@actions/core', () => mockCore);

    mockSpawn = jest.fn();
    jest.unstable_mockModule('node:child_process', () => ({ spawn: mockSpawn }));

    const mod = await import('../src/validate.js');
    runValidation = mod.runValidation;
  });

  function createMockProcess(exitCode, stdout = '', stderr = '') {
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    mockSpawn.mockReturnValue(proc);
    setTimeout(() => {
      if (stderr) proc.stderr.emit('data', stderr);
      if (stdout) proc.stdout.emit('data', stdout);
      proc.emit('close', exitCode);
    }, 0);
    return proc;
  }

  function setupInputs(overrides = {}) {
    const defaults = {
      'schema-file': '',
      'schema-pattern': '',
      'previous-schemas': '',
      'base-ref': '',
      'format': '',
      'compatibility': 'BACKWARD',
      'log-level': '',
      'output-format': '',
    };
    const merged = { ...defaults, ...overrides };
    mockCore.getInput.mockImplementation((key) => merged[key] ?? '');
  }

  test('exit 0 -> success, no setFailed', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(0);
    await runValidation();
    expect(mockCore.setFailed).not.toHaveBeenCalled();
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '0');
  });

  test('exit 1 -> incompatibility error annotation + setFailed', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json', 'compatibility': 'BACKWARD' });
    createMockProcess(1);
    await runValidation();
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('Schema incompatibility detected'));
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('v2.json'));
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('BACKWARD'));
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Schema incompatibility detected'));
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '1');
  });

  test('exit 2 -> usage error annotation + setFailed', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(2, '', 'Unknown option: --bad');
    await runValidation();
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('Invalid arguments'));
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Invalid arguments'));
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '2');
  });

  test('exit 3 -> runtime error annotation + setFailed', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(3, '', 'File not found: missing.json');
    await runValidation();
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('Runtime error'));
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Runtime error'));
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '3');
  });

  test('unexpected exit -> error annotation + setFailed', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(42);
    await runValidation();
    expect(mockCore.error).toHaveBeenCalledWith(expect.stringContaining('Unexpected exit code 42'));
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Unexpected exit code 42'));
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '42');
  });

  test('startGroup/endGroup always called (even on exit 1)', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(1);
    await runValidation();
    expect(mockCore.startGroup).toHaveBeenCalledWith('chuckd schema validation');
    expect(mockCore.endGroup).toHaveBeenCalled();
  });

  test('setOutput called with exit-code string', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(0, 'Compatible', '');
    await runValidation();
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '0');
  });

  test('git-compare mode -> not yet implemented', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'base-ref': 'main' });
    // No spawn needed — should return before spawning
    await runValidation();
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('git-compare mode')
    );
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('not yet implemented')
    );
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  test('invalid mode -> setFailed with guidance message', async () => {
    // No inputs = invalid combination
    setupInputs({});
    await runValidation();
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Invalid input combination'));
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  test('spawn error (binary not found) -> unexpected exit code', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    mockSpawn.mockReturnValue(proc);
    setTimeout(() => {
      proc.emit('error', new Error('spawn chuckd ENOENT'));
    }, 0);
    await runValidation();
    expect(mockCore.setFailed).toHaveBeenCalled();
    expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '-1');
  });

  test('stdout and stderr logged inside group via core.info', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'previous-schemas': 'v1.json' });
    createMockProcess(0, 'Schema is compatible', 'Checking schema...');
    await runValidation();
    expect(mockCore.info).toHaveBeenCalledWith(expect.stringContaining('Checking schema...'));
    expect(mockCore.info).toHaveBeenCalledWith(expect.stringContaining('Schema is compatible'));
  });
});
