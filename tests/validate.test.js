import { jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import { detectMode, buildArgs } from '../src/validate.js';
import os from 'node:os';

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

describe('extractBaseRefSchema', () => {
  let mockExecFile, mockWriteFile, extractBaseRefSchema;

  beforeEach(async () => {
    jest.resetModules();

    mockExecFile = jest.fn();
    mockWriteFile = jest.fn().mockResolvedValue(undefined);

    jest.unstable_mockModule('node:child_process', () => ({
      spawn: jest.fn(),
      execFile: mockExecFile,
    }));
    // promisify(execFile) -> returns mockExecFile directly (it already returns Promises)
    jest.unstable_mockModule('node:util', () => ({
      promisify: (fn) => fn,
    }));
    jest.unstable_mockModule('node:fs/promises', () => ({
      writeFile: mockWriteFile,
    }));
    jest.unstable_mockModule('node:os', () => ({
      default: { tmpdir: () => '/tmp/test' },
      tmpdir: () => '/tmp/test',
    }));
    jest.unstable_mockModule('@actions/core', () => ({
      getInput: jest.fn(() => ''),
      setOutput: jest.fn(),
      setFailed: jest.fn(),
      startGroup: jest.fn(),
      endGroup: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
    }));

    const mod = await import('../src/validate.js');
    extractBaseRefSchema = mod.extractBaseRefSchema;

    // Set RUNNER_TEMP for most tests
    process.env.RUNNER_TEMP = '/tmp/runner';
  });

  afterEach(() => {
    delete process.env.RUNNER_TEMP;
  });

  test('happy path: calls rev-parse, git show, writes temp file, returns path', async () => {
    mockExecFile
      .mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })
      .mockResolvedValueOnce({ stdout: '{"type":"object"}', stderr: '' });

    const result = await extractBaseRefSchema('main', 'schemas/person.json');

    expect(mockExecFile).toHaveBeenCalledWith('git', ['rev-parse', '--is-shallow-repository']);
    expect(mockExecFile).toHaveBeenCalledWith('git', ['show', 'main:schemas/person.json']);
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringMatching(/chuckd-base-person-\d+\.json$/),
      '{"type":"object"}'
    );
    expect(result).toMatch(/chuckd-base-person-\d+\.json$/);
  });

  test('shallow clone detected: throws Error with Shallow clone detected and fetch-depth: 0', async () => {
    mockExecFile.mockResolvedValueOnce({ stdout: 'true\n', stderr: '' });

    let thrown;
    try {
      await extractBaseRefSchema('main', 'schemas/person.json');
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeDefined();
    expect(thrown.message).toMatch(/Shallow clone detected/);
    expect(thrown.message).toMatch(/fetch-depth: 0/);
  });

  test('git show failure: throws Error containing ref, path, and Failed to read', async () => {
    mockExecFile
      .mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })
      .mockRejectedValueOnce({ stderr: 'fatal: no such path', message: 'Command failed' });

    let thrown;
    try {
      await extractBaseRefSchema('main', 'schemas/person.json');
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeDefined();
    expect(thrown.message).toMatch(/Failed to read/);
    expect(thrown.message).toMatch(/main/);
    expect(thrown.message).toMatch(/schemas\/person\.json/);
  });

  test('RUNNER_TEMP fallback: uses os.tmpdir() when RUNNER_TEMP not set', async () => {
    delete process.env.RUNNER_TEMP;
    mockExecFile
      .mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })
      .mockResolvedValueOnce({ stdout: '{"type":"string"}', stderr: '' });

    const result = await extractBaseRefSchema('origin/main', 'schemas/user.json');

    expect(result).toMatch(/^\/tmp\/test\//);
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringMatching(/^\/tmp\/test\//),
      '{"type":"string"}'
    );
  });

  test('temp file name contains schema basename and timestamp suffix', async () => {
    mockExecFile
      .mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })
      .mockResolvedValueOnce({ stdout: '{}', stderr: '' });

    const before = Date.now();
    const result = await extractBaseRefSchema('main', 'path/to/my-schema.json');
    const after = Date.now();

    // Path should be in RUNNER_TEMP
    expect(result).toMatch(/^\/tmp\/runner\//);
    // Basename should appear in file name
    expect(result).toMatch(/chuckd-base-my-schema-/);
    // Should end with .json
    expect(result).toMatch(/\.json$/);
    // Timestamp should be a number between before and after
    const tsMatch = result.match(/chuckd-base-my-schema-(\d+)\.json$/);
    expect(tsMatch).not.toBeNull();
    const ts = parseInt(tsMatch[1], 10);
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });
});

describe('runValidation', () => {
  let mockCore, mockSpawn, mockExecFileRV, runValidation;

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
    // execFile is only used in git-compare mode; default mock for non-git-compare tests
    mockExecFileRV = jest.fn();
    jest.unstable_mockModule('node:child_process', () => ({
      spawn: mockSpawn,
      execFile: mockExecFileRV,
    }));
    jest.unstable_mockModule('node:util', () => ({
      promisify: (fn) => fn,
    }));
    jest.unstable_mockModule('node:fs/promises', () => ({
      writeFile: jest.fn().mockResolvedValue(undefined),
    }));
    jest.unstable_mockModule('node:os', () => ({
      default: { tmpdir: () => '/tmp/test' },
      tmpdir: () => '/tmp/test',
    }));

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

  test('git-compare mode shallow clone -> setFailed, no spawn (existing tests)', async () => {
    setupInputs({ 'schema-file': 'v2.json', 'base-ref': 'main' });
    // Simulate shallow clone so extractBaseRefSchema throws early
    mockExecFileRV.mockResolvedValueOnce({ stdout: 'true\n', stderr: '' });
    await runValidation();
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Shallow clone detected')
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

  describe('git-compare mode', () => {
    function setupGitCompareExecFile(shallowOut = 'false\n', gitShowContent = '{"type":"object"}') {
      mockExecFileRV
        .mockResolvedValueOnce({ stdout: shallowOut, stderr: '' })
        .mockResolvedValueOnce({ stdout: gitShowContent, stderr: '' });
    }

    test('git-compare mode exit 0 -> no setFailed, setOutput called with 0', async () => {
      setupInputs({ 'schema-file': 'schemas/person.json', 'base-ref': 'main' });
      setupGitCompareExecFile();
      process.env.RUNNER_TEMP = '/tmp/runner';
      createMockProcess(0);
      await runValidation();
      expect(mockCore.setFailed).not.toHaveBeenCalled();
      expect(mockCore.setOutput).toHaveBeenCalledWith('exit-code', '0');
    });

    test('git-compare mode exit 1 -> setFailed with Schema incompatibility detected', async () => {
      setupInputs({ 'schema-file': 'schemas/person.json', 'base-ref': 'main', 'compatibility': 'BACKWARD' });
      setupGitCompareExecFile();
      process.env.RUNNER_TEMP = '/tmp/runner';
      createMockProcess(1);
      await runValidation();
      expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Schema incompatibility detected'));
    });

    test('git-compare mode shallow clone -> setFailed with shallow message, mockSpawn not called', async () => {
      setupInputs({ 'schema-file': 'schemas/person.json', 'base-ref': 'main' });
      mockExecFileRV.mockResolvedValueOnce({ stdout: 'true\n', stderr: '' });
      await runValidation();
      expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Shallow clone detected'));
      expect(mockSpawn).not.toHaveBeenCalled();
    });

    test('git-compare mode git show failure -> setFailed with Failed to read, mockSpawn not called', async () => {
      setupInputs({ 'schema-file': 'schemas/person.json', 'base-ref': 'main' });
      mockExecFileRV
        .mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })
        .mockRejectedValueOnce({ stderr: 'fatal: path not in ref', message: 'Command failed' });
      await runValidation();
      expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringContaining('Failed to read'));
      expect(mockSpawn).not.toHaveBeenCalled();
    });

    test('git-compare mode passes correct args: temp path as previous, schema-file as new', async () => {
      setupInputs({
        'schema-file': 'schemas/person.json',
        'base-ref': 'main',
        'compatibility': 'BACKWARD',
        'format': 'JSONSCHEMA',
      });
      setupGitCompareExecFile();
      process.env.RUNNER_TEMP = '/tmp/runner';
      createMockProcess(0);
      await runValidation();
      expect(mockSpawn).toHaveBeenCalledWith(
        'chuckd',
        expect.arrayContaining([
          '--format', 'JSONSCHEMA',
          '--compatibility', 'BACKWARD',
          'schemas/person.json',
        ])
      );
      // The temp file (previous schema) must appear in args before schema-file
      const spawnArgs = mockSpawn.mock.calls[0][1];
      const schemaFileIdx = spawnArgs.indexOf('schemas/person.json');
      const tmpFileIdx = spawnArgs.findIndex((a) => a.includes('chuckd-base-'));
      expect(tmpFileIdx).toBeGreaterThanOrEqual(0);
      expect(tmpFileIdx).toBeLessThan(schemaFileIdx);
    });
  });
});
