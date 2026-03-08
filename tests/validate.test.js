import { jest } from '@jest/globals';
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
