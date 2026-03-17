import { detectPlatform, PLATFORM_MAP } from '../src/platform.js';

describe('detectPlatform', () => {
  test('Linux/X64 maps to Linux-x86_64', () => {
    expect(detectPlatform({ os: 'Linux', arch: 'X64' })).toBe('Linux-x86_64');
  });

  test('Linux/ARM64 maps to Linux-aarch64', () => {
    expect(detectPlatform({ os: 'Linux', arch: 'ARM64' })).toBe('Linux-aarch64');
  });

  test('macOS/ARM64 maps to macOS-aarch64', () => {
    expect(detectPlatform({ os: 'macOS', arch: 'ARM64' })).toBe('macOS-aarch64');
  });

  test('Windows/X64 throws with platform name in message', () => {
    expect(() => detectPlatform({ os: 'Windows', arch: 'X64' })).toThrow(/Windows\/X64/);
  });

  test('PLATFORM_MAP exported for reference', () => {
    expect(PLATFORM_MAP['Linux/X64']).toBe('Linux-x86_64');
    expect(PLATFORM_MAP['Linux/ARM64']).toBe('Linux-aarch64');
    expect(PLATFORM_MAP['macOS/ARM64']).toBe('macOS-aarch64');
  });
});
