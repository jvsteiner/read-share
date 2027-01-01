import { AwsClient } from 'aws4fetch';
import { ShareError } from './errors';
import type { Settings } from './settings';

const TIMEOUT_MS = 10_000;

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
  NoSuchBucket: 'This bucket does not exist. Check the bucket name in the settings.',
  PermanentRedirect: 'The bucket is in a different region. Check the region in the settings.',
  AuthorizationHeaderMalformed:
    'The bucket is in a different region. Check the region in the settings.',
};

export function publicUrl({ bucket, region }: Settings, key: string): string {
  const host = `s3.${region}.amazonaws.com`;
  // The AWS certificate covers one label before the host, so a dotted bucket goes in the path.
  return bucket.includes('.')
    ? `https://${host}/${bucket}/${key}`
    : `https://${bucket}.${host}/${key}`;
}

/** Uploads a page and returns its public URL. */
export async function uploadPage(settings: Settings, key: string, html: string): Promise<string> {
  const url = publicUrl(settings, key);
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: settings.region,
    service: 's3',
  });
  const request = await client.sign(url, {
    method: 'PUT',
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: html,
  });
  const response = await send(request);
  if (!response.ok) throw await uploadError(response);
  return url;
}

/** Checks that the key can write, and that a visitor without the key can read. */
export async function testConnection(settings: Settings): Promise<void> {
  const url = await uploadPage(settings, TEST_KEY, TEST_PAGE);
  const response = await send(url, { cache: 'no-store', credentials: 'omit' });
  if (!response.ok) {
    throw new ShareError(
      'The upload worked, but the page is not public. Check Block Public Access and the bucket policy.',
    );
  }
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

async function uploadError(response: Response): Promise<ShareError> {
  const code = /<Code>(\w+)<\/Code>/.exec(await response.text())?.[1] ?? '';
  return new ShareError(
    SETUP_ERRORS[code] ?? `S3 refused the upload (${response.status} ${code}). Please try again.`,
  );
}
