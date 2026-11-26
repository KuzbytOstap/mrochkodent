import { normalizePhone } from './phone.js';

describe('normalizePhone', () => {
  it.each([
    ['+380501234567', '+380501234567'],
    ['050 123 45 67', '+380501234567'],
    ['380501234567', '+380501234567'],
    ['+38 (050) 123-45-67', '+380501234567'],
    ['+48 601 234 567', '+48601234567'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '+38050123456',
    '+3805012345678',
    'abc',
    '+0501234567',
  ])('rejects %s', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});
