# Read Share

A Chrome extension that turns the article you are reading into a clean, text-only page in your own S3 bucket, and copies the link.

There is no server. The extension uploads straight to S3.

## Install

1. Download `read-share-<version>.zip` from the [latest release](https://github.com/jvsteiner/read-share/releases/latest) and unzip it.
2. Move the `read-share` folder to a place where it can stay. Chrome runs the extension from there.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Click **Load unpacked** and pick the `read-share` folder.

**To update,** delete the old `read-share` folder and put the new one in the same place. Then click the reload arrow on `chrome://extensions`. Your settings stay, because Chrome knows the extension by its folder. Do not click **Remove** in Chrome, because that deletes your settings.

## Set up AWS

You need the AWS CLI with admin access. Pick a bucket name that nobody else uses, and keep dots out of it. The commands use files from this repository, so run them inside a copy of it.

```bash
git clone https://github.com/jvsteiner/read-share.git && cd read-share
export BUCKET=my-shared-pages
```

**1. Make a key for the extension.** The first policy lets it add files under `p/`. The second lets it create this one bucket.

```bash
aws iam create-user --user-name read-share
aws iam put-user-policy --user-name read-share --policy-name add-shared-pages \
  --policy-document "$(sed "s/BUCKET_NAME/$BUCKET/" infra/iam-policy.json)"
aws iam put-user-policy --user-name read-share --policy-name create-bucket \
  --policy-document "$(sed "s/BUCKET_NAME/$BUCKET/" infra/iam-create-bucket-policy.json)"
aws iam create-access-key --user-name read-share
```

**2. Create the bucket.** Click the extension, then **Settings**. Fill in the form and click **Test**. When it says that the bucket does not exist, click **Create bucket**. This creates the bucket, lets anyone with a link read files under `p/`, and saves the settings. Nobody can list the files.

**3. Take away the right to create.** The key sits in your browser, so leave it only what it needs to share.

```bash
aws iam delete-user-policy --user-name read-share --policy-name create-bucket
```

To use the AWS console instead, run `make policies BUCKET=my-shared-pages` and paste the output. To use a bucket you already have, turn off **Block public access** for bucket policies, and add the printed bucket policy to your own.

## Use your own domain (optional)

Links can use a domain such as `share.example.com`. This adds a certificate and a CloudFront distribution in front of the bucket. Your AWS CLI needs admin access. The key in the extension needs nothing more.

**If Route 53 runs your DNS**, find the hosted zone ID with `aws route53 list-hosted-zones`. Leave out the `/hostedzone/` part. This adds the DNS records for you:

```bash
make domain DOMAIN=share.example.com BUCKET=my-shared-pages REGION=us-east-1 ZONE=Z0123456789
```

**With any other DNS provider**, leave out `ZONE`. The command prints two records for you to add. It prints the first one early and waits until you add it. With Cloudflare, set both records to **DNS only**.

```bash
make domain DOMAIN=share.example.com BUCKET=my-shared-pages REGION=us-east-1
```

`REGION` is the region of the bucket. When the command finishes, enter the domain in **Settings**, click **Test**, then **Save**. Links that you shared before keep working.

To remove the domain, clear it in **Settings**, then run `aws cloudformation delete-stack --region us-east-1 --stack-name read-share-share-example-com`. Links on that domain stop working.

To use a different service in front of the bucket, make it send the header `Access-Control-Allow-Origin: *`. The **Test** button needs it.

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

You need Node 24 and Make.

```bash
make install
make build
```

Load the `dist` folder with **Load unpacked**. Run `make` to list every command. Run `make check` before you commit.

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

## Release

```bash
make release VERSION=0.2.0
```

This runs every check, sets the version, and pushes a tag. GitHub then runs the checks again, builds the zip and publishes it on the releases page.

## License

[MIT](LICENSE)
