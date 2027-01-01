import { describe, expect, it } from 'vitest';
import { objectKey } from '../../src/lib/key';

const SHAPE = /^p\/([a-z0-9]+(?:-[a-z0-9]+)*)-([0-9a-f]{32,})\.html$/;

describe('objectKey', () => {
  it('uses a readable slug of the title', () => {
    expect(SHAPE.exec(objectKey('Crème brûlée: the "best" way!'))?.[1]).toBe(
      'creme-brulee-the-best-way',
    );
  });

  it('makes a valid key from any title', () => {
    for (const title of [
      '',
      '東京の川',
      '---',
      '../../etc/passwd',
      'x'.repeat(5000),
      'word '.repeat(500),
    ]) {
      const key = objectKey(title);
      expect(key, title.slice(0, 20)).toMatch(SHAPE);
      expect(key.length, title.slice(0, 20)).toBeLessThan(200);
    }
  });

  it('never repeats for the same title', () => {
    expect(new Set(Array.from({ length: 500 }, () => objectKey('Same'))).size).toBe(500);
  });
});
