import { describe, expect, test } from 'vitest';
import { formatMinutes, timeAgo, labelize } from '../utils/format';
import { validateActionItem, validateLogin, validateRegister, validateResolution } from '../utils/validation';

describe('format helpers', () => {
  test('formatMinutes', () => {
    expect(formatMinutes(null)).toBe('—');
    expect(formatMinutes(0.4)).toBe('<1m');
    expect(formatMinutes(34)).toBe('34m');
    expect(formatMinutes(95)).toBe('1h 35m');
    expect(formatMinutes(60 * 50)).toBe('2d 2h');
  });

  test('timeAgo', () => {
    const now = Date.parse('2026-12-19T10:00:00Z');
    expect(timeAgo('2026-12-19T09:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-19T09:55:00Z', now)).toBe('5m ago');
    expect(timeAgo('2026-12-19T07:00:00Z', now)).toBe('3h ago');
  });

  test('labelize', () => {
    expect(labelize('not_helpful')).toBe('Not helpful');
  });
});

describe('client-side validation mirrors the API rules', () => {
  test('login', () => {
    expect(validateLogin({ email: 'bad', password: '' })).toEqual({
      email: 'Enter a valid email address',
      password: 'Password is required',
    });
    expect(validateLogin({ email: 'a@b.co', password: 'x' })).toEqual({});
  });

  test('register password needs a letter and a number', () => {
    expect(validateRegister({ name: 'Ravi', email: 'r@x.io', password: 'abcdefgh' }).password).toMatch(/letter and one number/);
    expect(validateRegister({ name: 'Ravi', email: 'r@x.io', password: 'abcdefg1' })).toEqual({});
  });

  test('resolution note', () => {
    expect(validateResolution('  ok ')).toMatch(/at least 5/);
    expect(validateResolution('Rolled back')).toBeNull();
  });

  test('action item due date cannot be in the past', () => {
    expect(validateActionItem({ title: 'Add index', dueDate: '2026-12-01' }, '2026-12-19').dueDate).toBeDefined();
    expect(validateActionItem({ title: 'Add index', dueDate: '2026-12-19' }, '2026-12-19')).toEqual({});
    expect(validateActionItem({ title: 'x', dueDate: '' }).title).toBeDefined();
  });
});
