'use strict';

const { validateVersion, filterCompatibleRelease } = require('../src/version');

describe('validateVersion', () => {
  test('returns version string when compatible (1.0.x with compat 1.0)', () => {
    expect(validateVersion('1.0.2', '1.0')).toBe('1.0.2');
  });

  test('returns version string for 1.0.0', () => {
    expect(validateVersion('1.0.0', '1.0')).toBe('1.0.0');
  });

  test('throws when major version incompatible (2.0.0)', () => {
    expect(() => validateVersion('2.0.0', '1.0')).toThrow(/not compatible/i);
    expect(() => validateVersion('2.0.0', '1.0')).toThrow(/Requires 1\.0\.x/);
  });

  test('throws when minor version incompatible (1.1.0)', () => {
    expect(() => validateVersion('1.1.0', '1.0')).toThrow(/not compatible/i);
  });

  test('throws for empty string', () => {
    expect(() => validateVersion('', '1.0')).toThrow();
  });
});

describe('filterCompatibleRelease', () => {
  test('returns latest compatible tag from release list', () => {
    const releases = [
      { tag_name: '1.0.2', draft: false, prerelease: false },
      { tag_name: '1.0.1', draft: false, prerelease: false },
      { tag_name: '0.9.0', draft: false, prerelease: false },
    ];
    expect(filterCompatibleRelease(releases, '1.0')).toBe('1.0.2');
  });

  test('throws when only draft 1.0.x releases exist', () => {
    const releases = [
      { tag_name: '1.0.3', draft: true, prerelease: false },
      { tag_name: '1.0.2', draft: true, prerelease: false },
    ];
    expect(() => filterCompatibleRelease(releases, '1.0')).toThrow(/No chuckd release found/);
  });

  test('throws when only prerelease 1.0.x releases exist', () => {
    const releases = [
      { tag_name: '1.0.3', draft: false, prerelease: true },
    ];
    expect(() => filterCompatibleRelease(releases, '1.0')).toThrow(/No chuckd release found/);
  });

  test('throws when no releases match compat range at all', () => {
    const releases = [
      { tag_name: '2.0.0', draft: false, prerelease: false },
      { tag_name: '0.9.0', draft: false, prerelease: false },
    ];
    expect(() => filterCompatibleRelease(releases, '1.0')).toThrow(/No chuckd release found/);
  });

  test('throws for empty release list', () => {
    expect(() => filterCompatibleRelease([], '1.0')).toThrow(/No chuckd release found/);
  });

  test('skips draft/prerelease and returns next valid release', () => {
    const releases = [
      { tag_name: '1.0.3', draft: true, prerelease: false },
      { tag_name: '1.0.2', draft: false, prerelease: false },
      { tag_name: '1.0.1', draft: false, prerelease: false },
    ];
    expect(filterCompatibleRelease(releases, '1.0')).toBe('1.0.2');
  });
});
