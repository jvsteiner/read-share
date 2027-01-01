// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

// Stands in for the AWS CLI. Without a zone, the deployment waits until the record was looked up.
const FAKE_AWS = `#!/usr/bin/env bash
echo "$AWS_REGION $*" >> "$FAKE_DIR/calls"
case "$1 $2" in
  'cloudformation deploy')
    [[ -n \${FAKE_FAIL:-} ]] && exit 7
    [[ "$*" == *HostedZoneId=Z* ]] && exit 0
    for _ in {1..100}; do [[ -e "$FAKE_DIR/shown" ]] && exit 0; sleep 0.05; done; exit 9 ;;
  'acm list-certificates')
    [[ -e "$FAKE_DIR/asked" ]] && echo arn:cert || { touch "$FAKE_DIR/asked"; echo None; } ;;
  'acm describe-certificate') printf '_proof.share.example.com.\\t_value.acm.aws.\\n'; touch "$FAKE_DIR/shown" ;;
  'cloudformation describe-stacks') echo d123.cloudfront.net ;;
esac
`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'read-share-aws-'));
  writeFileSync(join(dir, 'aws'), FAKE_AWS);
  chmodSync(join(dir, 'aws'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true }));

function run(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync('scripts/domain.sh', args, {
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_DIR: dir,
      POLL_SECONDS: '0.05',
      ...env,
    },
  });
  const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8') : '';
  return { ...result, calls };
}

it('prints both DNS records when Route 53 does not run the DNS', () => {
  const { status, stdout, calls } = run(['share.example.com', 'my-pages', 'eu-west-1', '']);
  expect(status).toBe(0);
  for (const text of ['_proof.share.example.com.', '_value.acm.aws.', 'd123.cloudfront.net']) {
    expect(stdout, text).toContain(text);
  }
  expect(calls).toMatch(
    /^us-east-1 cloudformation deploy --stack-name read-share-share-example-com /m,
  );
  expect(calls).toContain('BucketRegion=eu-west-1');
});

it('asks for no DNS records when Route 53 adds them', () => {
  const { status, stdout, calls } = run(['share.example.com', 'my-pages', '', 'Z123']);
  expect(status).toBe(0);
  expect(stdout).not.toContain('Add this DNS record');
  expect(calls).toContain('BucketRegion=us-east-1 HostedZoneId=Z123');
});

it('fails when the deployment fails', () => {
  const { status, stdout } = run(['share.example.com', 'my-pages'], { FAKE_FAIL: '1' });
  expect(status).toBe(7);
  expect(stdout).not.toContain('Then enter');
});

it('explains itself and calls nothing without a domain and bucket', () => {
  const { status, stderr, calls } = run(['', '']);
  expect(status).toBe(1);
  expect(stderr).toContain('Usage: make domain');
  expect(calls).toBe('');
});
