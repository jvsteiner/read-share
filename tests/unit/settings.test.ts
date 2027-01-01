import { describe, expect, it } from 'vitest';
import { ShareError } from '../../src/lib/errors';
import { parseSettings } from '../../src/lib/settings';

const good = {
  bucket: 'my-pages',
  region: 'us-east-1',
  accessKeyId: 'AKIA1',
  secretAccessKey: 'a/b+c',
  domain: 'share.example.com',
};

describe('parseSettings', () => {
  it('trims pasted values', () => {
    const pasted = {
      bucket: ' my-pages\n',
      region: ' us-east-1 ',
      accessKeyId: '\tAKIA1',
      secretAccessKey: 'a/b+c ',
      domain: ' share.example.com ',
    };
    expect(parseSettings(pasted)).toEqual(good);
  });

  it.each([
    ['', ''],
    ['  ', ''],
    [' https://Share.Example.com/ ', 'share.example.com'],
  ])('reads the domain %j as %j', (domain, expected) => {
    expect(parseSettings({ ...good, domain }).domain).toBe(expected);
  });

  it.each([
    ['domain', 'localhost'],
    ['domain', 'share.example.com/pages'],
    ['domain', 'user@share.example.com'],
    ['domain', 'share.example.com:8080'],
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
