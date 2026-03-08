'use strict';

const { detectPlatform, PLATFORM_MAP } = require('../src/platform');

describe('detectPlatform', () => {
  test('Linux/X64 maps to Linux-x86_64', () => {
    expect(detectPlatform({ os: 'Linux', arch: 'X64' })).toBe('Linux-x86_64');
  });

  test('Linux/ARM64 maps to Linux-aarch64', () => {
    expect(detectPlatform({ os: 'Linux', arch: 'ARM64' })).toBe('Linux-aarch64');
  });

  test('macOS/ARM64 throws with platform name and Docker hint', () => {
    expect(() => detectPlatform({ os: 'macOS', arch: 'ARM64' })).toThrow(/macOS\/ARM64/);
    expect(() => detectPlatform({ os: 'macOS', arch: 'ARM64' })).toThrow(/Docker/i);
  });

  test('Windows/X64 throws with platform name in message', () => {
    expect(() => detectPlatform({ os: 'Windows', arch: 'X64' })).toThrow(/Windows\/X64/);
  });

  test('PLATFORM_MAP exported for reference', () => {
    expect(PLATFORM_MAP['Linux/X64']).toBe('Linux-x86_64');
    expect(PLATFORM_MAP['Linux/ARM64']).toBe('Linux-aarch64');
  });
});
