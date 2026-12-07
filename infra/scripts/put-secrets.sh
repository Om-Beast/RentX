#!/usr/bin/env bash
# Copy third-party keys from a .env file into SSM Parameter Store (SecureString).
# Usage: infra/scripts/put-secrets.sh path/to/backend.env
# Only the keys listed below are read; everything else in the file is ignored.
set -euo pipefail

ENV_FILE="${1:?Usage: $0 path/to/.env}"
PREFIX="${SSM_PREFIX:-/rentx/prod}"
REGION="${AWS_REGION:-ap-south-1}"
KEYS=(MONGO_URI RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
      GEMINI_API_KEY CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET)

for key in "${KEYS[@]}"; do
  line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  if [[ -z "$line" ]]; then
    echo "skip  $key (not in $ENV_FILE)"
    continue
  fi
  value="${line#*=}"
  value="${value%\"}"; value="${value#\"}"
  value="${value%\'}"; value="${value#\'}"
  if [[ -z "$value" ]]; then
    echo "skip  $key (empty)"
    continue
  fi
  aws ssm put-parameter --region "$REGION" --name "${PREFIX}/${key}" \
    --type SecureString --overwrite --value "$value" >/dev/null
  echo "set   ${PREFIX}/${key}"
done

left="$(aws ssm get-parameters-by-path --region "$REGION" --path "$PREFIX" --with-decryption \
  --query "Parameters[?Value=='CHANGE_ME'].Name" --output text)"
if [[ -n "$left" ]]; then
  echo
  echo "WARNING: still placeholders (set them, or drop them from external_secrets and terraform apply):"
  echo "  $left"
fi

echo "Done. Restart tasks to pick up new values:"
echo "  aws ecs update-service --cluster rentx-prod --service api --force-new-deployment"
echo "  aws ecs update-service --cluster rentx-prod --service worker --force-new-deployment"
