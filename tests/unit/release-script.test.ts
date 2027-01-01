// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let dir: string;
let repo: string;
let env: NodeJS.ProcessEnv;
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
const release = (version: string, extraEnv = {}) =>
  spawnSync('scripts/release.sh', [version], {
    cwd: repo,
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
  });
const pushedTags = () => git('ls-remote', '--tags', '--refs', 'origin');

// A real repository with a local remote. Only `make` is a stand-in.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'read-share-release-'));
  repo = join(dir, 'repo');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'make'), '#!/bin/sh\nexit ${FAKE_CHECK:-0}\n');
  chmodSync(join(bin, 'make'), 0o755);
  env = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  cpSync('scripts/release.sh', join(repo, 'scripts/release.sh'));
  writeFileSync(join(repo, 'package.json'), '{\n  "name": "x",\n  "version": "0.1.0"\n}\n');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(dir, 'remote.git')], { env });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'Start');
  git('remote', 'add', 'origin', join(dir, 'remote.git'));
  git('push', '-q', 'origin', 'main');
});
afterEach(() => rmSync(dir, { recursive: true }));

it('sets the version, tags it and pushes both', () => {
  const { status, stderr } = release('0.2.0');
  expect(status, stderr).toBe(0);
  expect(git('show', 'v0.2.0:package.json')).toContain('"version": "0.2.0"');
  expect(pushedTags()).toContain('refs/tags/v0.2.0');
  expect(git('rev-parse', 'origin/main')).toBe(git('rev-parse', 'v0.2.0^{commit}'));
});

it('can release the version that is already in package.json', () => {
  const { status, stderr } = release('0.1.0');
  expect(status, stderr).toBe(0);
  expect(git('rev-list', '--count', 'HEAD')).toBe('1');
  expect(pushedTags()).toContain('refs/tags/v0.1.0');
});

it.each([
  ['a bad version', 'v2', () => {}, /Usage/],
  ['no version', '', () => {}, /Usage/],
  ['unsaved changes', '0.2.0', () => writeFileSync(join(repo, 'new.txt'), 'x'), /Commit or remove/],
  ['another branch', '0.2.0', () => git('switch', '-qc', 'other'), /main branch/],
  ['a used version', '0.2.0', () => git('tag', 'v0.2.0'), /already exists/],
])('refuses %s and pushes nothing', (_name, version, prepare, message) => {
  prepare();
  const { status, stderr } = release(version);
  expect(status).not.toBe(0);
  expect(stderr).toMatch(message);
  expect(pushedTags()).toBe('');
});

it('changes nothing when a check fails', () => {
  expect(release('0.2.0', { FAKE_CHECK: '1' }).status).not.toBe(0);
  expect(git('status', '--porcelain')).toBe('');
  expect(git('tag')).toBe('');
  expect(pushedTags()).toBe('');
});
