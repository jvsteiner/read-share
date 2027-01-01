import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShareError } from '../../src/lib/errors';
import { publicUrl, testConnection, uploadPage } from '../../src/lib/s3';

const settings = {
  bucket: 'my-pages',
  region: 'eu-west-1',
  accessKeyId: 'AKIAEXAMPLE',
  secretAccessKey: 'secret-value',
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
