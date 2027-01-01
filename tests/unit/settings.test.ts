import { describe, expect, it } from 'vitest';
import { ShareError } from '../../src/lib/errors';
import { parseSettings } from '../../src/lib/settings';

const good = {
  bucket: 'my-pages',
  region: 'us-east-1',
  accessKeyId: 'AKIA1',
  secretAccessKey: 'a/b+c',
};

describe('parseSettings', () => {
  it('trims pasted values', () => {
    const pasted = {
      bucket: ' my-pages\n',
      region: ' us-east-1 ',
      accessKeyId: '\tAKIA1',
      secretAccessKey: 'a/b+c ',
    };
    expect(parseSettings(pasted)).toEqual(good);
  });

  it.each([
    ['bucket', ''],
    ['bucket', 'My_Bucket'],
    ['bucket', 'evil.example/x'],
    ['region', 'nowhere'],
    ['region', 'us-east-1.evil.example/'],
    ['region', 'cn-north-1'],
    ['accessKeyId', ' '],
    ['secretAccessKey', ''],
  ])('refuses %s %j', (field, value) => {
    expect(() => parseSettings({ ...good, [field]: value })).toThrow(ShareError);
  });
});
