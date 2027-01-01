import { AwsClient } from 'aws4fetch';
import bucketPolicy from '../../infra/bucket-policy.json';
import { ShareError } from './errors';
import type { Settings } from './settings';

const TIMEOUT_MS = 10_000;

/** New access settings take a few seconds to reach all of S3. */
const SETTLE_TRIES = 5;
const SETTLE_WAIT_MS = 2_000;

/** The key cannot delete, so every connection test writes this same object. */
const TEST_KEY = 'p/connection-test.html';
const TEST_PAGE =
  '<!doctype html><meta name="robots" content="noindex"><title>Read Share</title><p>Read Share can publish here.</p>\n';

const SETUP_ERRORS: Record<string, string> = {
  InvalidAccessKeyId: 'AWS does not know this access key ID. Check it in the settings.',
  SignatureDoesNotMatch: 'The secret access key is wrong. Check it in the settings.',
  AccessDenied:
    'This key is not allowed to add files under p/ in this bucket. Check the IAM policy.',
  RequestTimeTooSkewed: "Your computer's clock is wrong. Correct it and try again.",
  NoSuchBucket: 'This bucket does not exist. Check the name in the settings, or create it there.',
  PermanentRedirect: 'The bucket is in a different region. Check the region in the settings.',
  AuthorizationHeaderMalformed:
    'The bucket is in a different region. Check the region in the settings.',
};

const CREATE_ERRORS: Record<string, string> = {
  ...SETUP_ERRORS,
  AccessDenied:
    'This key is not allowed to create and set up this bucket. Add the create-bucket policy from the README.',
  BucketAlreadyExists: 'Someone else already uses this bucket name. Choose a different name.',
};

/** The address that readers open. */
export function publicUrl(settings: Settings, key: string): string {
  return settings.domain ? `https://${settings.domain}/${key}` : s3Url(settings, key);
}

function s3Url({ bucket, region }: Settings, key: string): string {
  const host = `s3.${region}.amazonaws.com`;
  // The AWS certificate covers one label before the host, so a dotted bucket goes in the path.
  return bucket.includes('.')
    ? `https://${host}/${bucket}/${key}`
    : `https://${bucket}.${host}/${key}`;
}

/** Uploads a page and returns its public URL. */
export async function uploadPage(settings: Settings, key: string, html: string): Promise<string> {
  const headers = { 'content-type': 'text/html; charset=utf-8' };
  await put(settings, s3Url(settings, key), html, headers, SETUP_ERRORS);
  return publicUrl(settings, key);
}

const AS_VISITOR: RequestInit = { cache: 'no-store', credentials: 'omit' };

/** Checks that the key can write, and that a visitor without the key can read. */
export async function testConnection(settings: Settings): Promise<void> {
  await uploadPage(settings, TEST_KEY, TEST_PAGE);
  const response = await send(s3Url(settings, TEST_KEY), AS_VISITOR);
  if (!response.ok) {
    throw new ShareError(
      'The upload worked, but the page is not public. Check Block Public Access and the bucket policy.',
    );
  }
  if (settings.domain && !(await domainServesTestPage(settings))) {
    throw new ShareError(
      `The bucket works, but the page did not load from ${settings.domain}. Check the domain setup in the README. New DNS records can take an hour to work.`,
    );
  }
}

async function domainServesTestPage(settings: Settings): Promise<boolean> {
  try {
    const response = await send(publicUrl(settings, TEST_KEY), AS_VISITOR);
    return response.ok && (await response.text()) === TEST_PAGE;
  } catch {
    return false;
  }
}

/**
 * Creates the bucket, lets anyone read files under `p/`, and tests it. Safe to run again after a
 * partial failure. It replaces the bucket policy, so call it only for a bucket that is missing.
 * It does not test a custom domain, because that is set up after the bucket exists.
 */
export async function createBucket(settings: Settings): Promise<void> {
  const root = s3Url(settings, '');
  const xmlns = 'xmlns="http://s3.amazonaws.com/doc/2006-03-01/"';
  // S3 refuses us-east-1 as a location, because it is the default.
  const location =
    settings.region === 'us-east-1'
      ? ''
      : `<CreateBucketConfiguration ${xmlns}><LocationConstraint>${settings.region}</LocationConstraint></CreateBucketConfiguration>`;
  try {
    await put(settings, root, location, {}, CREATE_ERRORS);
  } catch (error) {
    if (!(error instanceof ShareError && error.code === 'BucketAlreadyOwnedByYou')) throw error;
  }

  await putChecked(
    settings,
    `${root}?publicAccessBlock`,
    `<PublicAccessBlockConfiguration ${xmlns}><BlockPublicAcls>true</BlockPublicAcls><IgnorePublicAcls>true</IgnorePublicAcls><BlockPublicPolicy>false</BlockPublicPolicy><RestrictPublicBuckets>false</RestrictPublicBuckets></PublicAccessBlockConfiguration>`,
  );
  const policy = JSON.stringify(bucketPolicy).replaceAll('BUCKET_NAME', settings.bucket);
  await untilSettled(() => putChecked(settings, `${root}?policy`, policy));
  await untilSettled(() => testConnection({ ...settings, domain: '' }));
}

async function untilSettled(action: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (attempt === SETTLE_TRIES) throw error;
      await new Promise((done) => setTimeout(done, SETTLE_WAIT_MS));
    }
  }
}

/** S3 requires a checksum on requests that change access settings. */
async function putChecked(settings: Settings, url: string, body: string): Promise<void> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const headers = {
    'x-amz-sdk-checksum-algorithm': 'SHA256',
    'x-amz-checksum-sha256': btoa(String.fromCharCode(...new Uint8Array(digest))),
  };
  await put(settings, url, body, headers, CREATE_ERRORS);
}

async function put(
  settings: Settings,
  url: string,
  body: string,
  headers: Record<string, string>,
  messages: Record<string, string>,
): Promise<void> {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: settings.region,
    service: 's3',
  });
  const response = await send(await client.sign(url, { method: 'PUT', headers, body }));
  if (response.ok) return;
  const code = /<Code>(\w+)<\/Code>/.exec(await response.text())?.[1] ?? '';
  throw new ShareError(
    messages[code] ?? `S3 refused the request (${response.status} ${code}). Please try again.`,
    code,
  );
}

async function send(input: string | Request, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ShareError('S3 took too long to answer. Please try again.');
    }
    throw new ShareError(
      'Could not reach S3. Check your connection, the bucket name and the region.',
    );
  }
}
