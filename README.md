# Read Share

A Chrome extension that turns the article you are reading into a clean, text-only page in your own S3 bucket, and copies the link.

There is no server. The extension uploads straight to S3.

## Install

You need Node 24 and Make.

```bash
make install
make build
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the `dist` folder.

## Set up AWS

You need the AWS CLI with admin access. Pick a bucket name that nobody else uses, and keep dots out of it.

```bash
export BUCKET=my-shared-pages REGION=us-east-1
```

**1. Create the bucket.** In `us-east-1`, leave out the `--create-bucket-configuration` option.

```bash
aws s3api create-bucket --bucket $BUCKET --region $REGION \
  --create-bucket-configuration LocationConstraint=$REGION
```

**2. Let people read files under `p/`.** Listing the bucket stays blocked.

```bash
aws s3api put-public-access-block --bucket $BUCKET --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false
aws s3api put-bucket-policy --bucket $BUCKET \
  --policy "$(sed "s/BUCKET_NAME/$BUCKET/" infra/bucket-policy.json)"
```

**3. Create a key that can only add files under `p/`.**

```bash
aws iam create-user --user-name read-share
aws iam put-user-policy --user-name read-share --policy-name add-shared-pages \
  --policy-document "$(sed "s/BUCKET_NAME/$BUCKET/" infra/iam-policy.json)"
aws iam create-access-key --user-name read-share
```

**4. Enter the values.** Click the extension, then **Settings**. Fill in the form, click **Test**, then **Save**.

To use the AWS console instead, run `make policies BUCKET=my-shared-pages` and paste the output.

## Use

Open an article, click the extension, then click **Share this page**. Keep the popup open until it says the link is copied. Each share makes a new link.

To delete a shared page, delete its file from the bucket:

```bash
aws s3 rm s3://$BUCKET/p/<file>.html
```

## Know before you share

- Anyone with the link can read the page, even if the original is private or paid.
- The pages ask search engines not to list them. The links are too random to guess.
- Your AWS key is stored in Chrome without encryption. This is why it can only add files under `p/`.
- Sharing another person's full article can infringe their copyright.
- Pictures are left out.

## Develop

Run `make` to list every command. Run `make check` before you commit.

| Path                 | What it does                                   |
| -------------------- | ---------------------------------------------- |
| `src/lib/extract.ts` | Finds the article and makes its HTML safe      |
| `src/lib/render.ts`  | Builds the shared page                         |
| `src/lib/key.ts`     | Names the file                                 |
| `src/lib/s3.ts`      | Uploads, tests the setup and explains failures |
| `src/popup/`         | The Share button                               |
| `src/options/`       | The settings page                              |
| `infra/`             | AWS policies                                   |
| `tests/unit/`        | Fast tests                                     |
| `tests/e2e/`         | Tests in Chromium against a stand-in for S3    |

After a code change, run `make build`, then click reload on `chrome://extensions`.

## License

[MIT](LICENSE)
