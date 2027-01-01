#!/usr/bin/env bash
# Puts a custom domain in front of the bucket. Run it through `make domain`.
set -euo pipefail
cd "$(dirname "$0")/.."

domain=${1:-} bucket=${2:-} region=${3:-us-east-1} zone=${4:-}
if [[ -z $domain || -z $bucket ]]; then
  echo "Usage: make domain DOMAIN=share.example.com BUCKET=my-bucket [REGION=us-east-1] [ZONE=Z0123456789]" >&2
  exit 1
fi

# CloudFront only accepts certificates from us-east-1, so the stack always goes there.
export AWS_DEFAULT_REGION=us-east-1 AWS_REGION=us-east-1 AWS_PAGER=
stack="read-share-${domain//./-}"

# Prints "name value" of the record that proves you own the domain, once AWS has made it.
validation_record() {
  local arn
  arn=$(aws acm list-certificates --certificate-statuses PENDING_VALIDATION --output text \
    --query "CertificateSummaryList[?DomainName=='$domain'].CertificateArn | [0]") || return 0
  [[ -n $arn && $arn != None ]] || return 0
  aws acm describe-certificate --certificate-arn "$arn" --output text \
    --query 'Certificate.DomainValidationOptions[0].ResourceRecord.[Name,Value]' || return 0
}

echo "Setting up https://$domain. This usually takes 5 to 15 minutes."
aws cloudformation deploy --stack-name "$stack" --template-file infra/domain.yaml \
  --no-fail-on-empty-changeset --parameter-overrides \
  "DomainName=$domain" "BucketName=$bucket" "BucketRegion=$region" "HostedZoneId=$zone" &
deploy=$!

if [[ -z $zone ]]; then
  while kill -0 "$deploy" 2>/dev/null; do
    read -r name value <<<"$(validation_record)" || true
    if [[ -n ${value:-} && $value != None ]]; then
      printf '\nAdd this DNS record now. Setup waits for it.\n  Type:  CNAME\n  Name:  %s\n  Value: %s\n\n' \
        "$name" "$value"
      break
    fi
    sleep "${POLL_SECONDS:-5}"
  done
fi

wait "$deploy"

if [[ -z $zone ]]; then
  target=$(aws cloudformation describe-stacks --stack-name "$stack" --output text \
    --query "Stacks[0].Outputs[?OutputKey=='Target'].OutputValue | [0]")
  printf '\nAdd this DNS record to finish.\n  Type:  CNAME\n  Name:  %s\n  Value: %s\n' "$domain" "$target"
fi
printf '\nThen enter %s in the extension settings and click Test.\n' "$domain"
