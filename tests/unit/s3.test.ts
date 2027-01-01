import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShareError } from '../../src/lib/errors';
import { createBucket, publicUrl, testConnection, uploadPage } from '../../src/lib/s3';

const settings = {
  bucket: 'my-pages',
  region: 'eu-west-1',
  accessKeyId: 'AKIAEXAMPLE',
  secretAccessKey: 'secret-value',
  domain: '',
};
const fetchMock = vi.fn<typeof fetch>();
const s3Error = (status: number, code: string) =>
  new Response(`<Error><Code>${code}</Code></Error>`, { status });
const sent = (call: number) => new Request(...fetchMock.mock.calls[call]!);

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('publicUrl', () => {
  it('uses the HTTPS object address', () => {
    expect(publicUrl(settings, 'p/a.html')).toBe(
      'https://my-pages.s3.eu-west-1.amazonaws.com/p/a.html',
    );
  });

  it('puts a dotted bucket in the path so the certificate matches', () => {
    expect(publicUrl({ ...settings, bucket: 'pages.example.com' }, 'p/a.html')).toBe(
      'https://s3.eu-west-1.amazonaws.com/pages.example.com/p/a.html',
    );
  });
});

describe('with a custom domain', () => {
  const custom = { ...settings, domain: 'share.example.com' };
  const answer = (domainResponse: () => Response) => {
    fetchMock.mockImplementation((input) => {
      const url = input instanceof Request ? input.url : String(input);
      return Promise.resolve(
        url.startsWith('https://share.example.com/') ? domainResponse() : new Response(),
      );
    });
  };

  it('uploads to S3 and returns a link on the domain', async () => {
    fetchMock.mockResolvedValue(new Response());
    expect(await uploadPage(custom, 'p/a.html', 'x')).toBe('https://share.example.com/p/a.html');
    expect(sent(0).url).toBe('https://my-pages.s3.eu-west-1.amazonaws.com/p/a.html');
  });

  it('tests that the domain serves the page that was uploaded', async () => {
    let uploaded = '';
    fetchMock.mockImplementation(async (input) => {
      if (input instanceof Request) uploaded = await input.text();
      return new Response(uploaded);
    });
    await testConnection(custom);
    expect(fetchMock.mock.calls.at(-1)![0]).toBe(
      'https://share.example.com/p/connection-test.html',
    );
  });

  it.each([
    ['a parking page', () => new Response('Buy this domain')],
    ['an error', () => new Response('', { status: 403 })],
    [
      'no answer',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('says the domain is the problem when it gives %s', async (_name, domainResponse) => {
    answer(domainResponse);
    await expect(testConnection(custom)).rejects.toThrow(/bucket works.*share\.example\.com/i);
  });

  it('creates the bucket without waiting for the domain', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(new ArrayBuffer(32));
    answer(() => new Response('', { status: 403 }));
    await createBucket(custom);
    const urls = fetchMock.mock.calls.map((call) => new Request(...call).url);
    expect(urls.filter((url) => !url.startsWith('https://my-pages.s3.'))).toEqual([]);
  });
});

describe('uploadPage', () => {
  it('sends one signed HTML upload and returns the public URL', async () => {
    fetchMock.mockResolvedValue(new Response());
    const url = await uploadPage(settings, 'p/a.html', '<p>é</p>');
    expect(url).toBe(publicUrl(settings, 'p/a.html'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = sent(0);
    expect(request.method).toBe('PUT');
    expect(request.url).toBe(url);
    expect(request.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(request.headers.get('authorization')).toContain('AKIAEXAMPLE');
    expect(request.headers.get('authorization')).toContain('/eu-west-1/s3/aws4_request');
    expect(request.headers.get('authorization')).not.toContain('secret-value');
    expect(await request.text()).toBe('<p>é</p>');
  });

  it.each([
    [403, 'InvalidAccessKeyId', /access key ID/i],
    [403, 'SignatureDoesNotMatch', /secret access key/i],
    [403, 'AccessDenied', /not allowed/i],
    [403, 'RequestTimeTooSkewed', /clock/i],
    [404, 'NoSuchBucket', /bucket/i],
    [301, 'PermanentRedirect', /region/i],
    [400, 'AuthorizationHeaderMalformed', /region/i],
    [503, 'SlowDown', /503/],
  ])('explains S3 error %i %s', async (status, code, message) => {
    fetchMock.mockResolvedValue(s3Error(status, code));
    const failure = uploadPage(settings, 'p/a.html', 'x');
    await expect(failure).rejects.toThrow(ShareError);
    await expect(failure).rejects.toThrow(message);
  });

  it('explains a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(uploadPage(settings, 'p/a.html', 'x')).rejects.toThrow(/reach S3/);
  });

  it('stops when the time limit ends', async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error));
        }),
    );
    const upload = uploadPage(settings, 'p/a.html', 'x');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    limit.abort(new DOMException('timed out', 'TimeoutError'));
    await expect(upload).rejects.toThrow(/too long/);
  });
});

describe('testConnection', () => {
  it('writes a page, then reads it without the key', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response()));
    await testConnection(settings);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [write, read] = [sent(0), sent(1)];
    expect(write.method).toBe('PUT');
    expect(read.method).toBe('GET');
    expect(read.url).toBe(write.url);
    expect(read.headers.has('authorization')).toBe(false);
  });

  it('says when writing fails', async () => {
    fetchMock.mockResolvedValue(s3Error(403, 'AccessDenied'));
    await expect(testConnection(settings)).rejects.toThrow(/not allowed/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says when the page is saved but not public', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(s3Error(403, 'AccessDenied'));
    await expect(testConnection(settings)).rejects.toThrow(/public/i);
  });
});

describe('createBucket', () => {
  const ok = () => Promise.resolve(new Response());
  const requests = () => fetchMock.mock.calls.map((call) => new Request(...call));

  beforeEach(() => {
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((done: () => void) => {
      queueMicrotask(done);
    }) as unknown as typeof setTimeout);
  });

  it('creates the bucket, opens only p/ to readers, then tests it', async () => {
    fetchMock.mockImplementation(ok);
    await createBucket(settings);
    const [create, access, policy, write, read] = requests();
    const root = 'https://my-pages.s3.eu-west-1.amazonaws.com/';

    expect([create!.method, create!.url]).toEqual(['PUT', root]);
    expect(await create!.text()).toContain('<LocationConstraint>eu-west-1</LocationConstraint>');

    expect([access!.method, access!.url]).toEqual(['PUT', `${root}?publicAccessBlock`]);
    const accessXml = await access!.text();
    for (const [name, value] of [
      ['BlockPublicAcls', true],
      ['IgnorePublicAcls', true],
      ['BlockPublicPolicy', false],
      ['RestrictPublicBuckets', false],
    ] as const) {
      expect(accessXml, name).toContain(`<${name}>${value}</${name}>`);
    }

    expect([policy!.method, policy!.url]).toEqual(['PUT', `${root}?policy`]);
    const { Statement } = (await policy!.json()) as { Statement: object[] };
    expect(Statement).toEqual([
      expect.objectContaining({
        Effect: 'Allow',
        Action: 's3:GetObject',
        Resource: 'arn:aws:s3:::my-pages/p/*',
      }),
    ]);

    expect(write!.method).toBe('PUT');
    expect(read!.method).toBe('GET');
  });

  it('sends a correct checksum, which S3 requires for access settings', async () => {
    fetchMock.mockImplementation(ok);
    await createBucket(settings);
    for (const request of requests().slice(1, 3)) {
      const sent = request.headers.get('x-amz-checksum-sha256');
      const digest = await crypto.subtle.digest('SHA-256', await request.arrayBuffer());
      expect(sent, request.url).toBe(Buffer.from(digest).toString('base64'));
    }
  });

  it('names no location in us-east-1, because S3 refuses it there', async () => {
    fetchMock.mockImplementation(ok);
    await createBucket({ ...settings, region: 'us-east-1' });
    expect(await requests()[0]!.text()).toBe('');
  });

  it('carries on when an earlier try already made the bucket', async () => {
    fetchMock.mockImplementation(ok).mockResolvedValueOnce(s3Error(409, 'BucketAlreadyOwnedByYou'));
    await createBucket(settings);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['BucketAlreadyExists', /someone else/i],
    ['AccessDenied', /not allowed to create/i],
  ])('stops and explains %s', async (code, message) => {
    fetchMock.mockImplementation(() => Promise.resolve(s3Error(403, code)));
    await expect(createBucket(settings)).rejects.toThrow(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits for new access settings to take effect', async () => {
    fetchMock
      .mockImplementation(ok)
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(s3Error(403, 'AccessDenied'));
    await createBucket(settings);
    expect(requests().filter((request) => request.url.endsWith('?policy'))).toHaveLength(2);
  });

  it('gives up when the access settings never take effect', async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        (input as Request).url?.endsWith('?policy') ? s3Error(403, 'AccessDenied') : new Response(),
      ),
    );
    await expect(createBucket(settings)).rejects.toThrow(/not allowed to create/i);
  });
});
