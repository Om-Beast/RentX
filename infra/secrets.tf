# Secrets live in SSM Parameter Store (SecureString, standard tier = free).
# ECS injects them as environment variables at task start; they never appear
# in the task definition, the image or GitHub.
#
# Two groups:
#  - Generated here (Redis URLs, JWT secret). Values exist in Terraform state,
#    which is why the state bucket is private, versioned and encrypted.
#  - Third-party keys you own (Atlas, Razorpay, Gemini, Cloudinary). Terraform
#    only creates placeholders and ignores their values; set the real values
#    with scripts/put-secrets.sh so they never enter state.

locals {
  ssm_prefix = "/rentx/${var.environment}"
}

resource "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "generated" {
  for_each = {
    REDIS_URL       = "${local.redis_base}/0"
    QUEUE_REDIS_URL = "${local.redis_base}/1"
    JWT_SECRET      = random_password.jwt.result
  }

  name  = "${local.ssm_prefix}/${each.key}"
  type  = "SecureString"
  value = each.value
}

resource "aws_ssm_parameter" "external" {
  for_each = toset(var.external_secrets)

  name  = "${local.ssm_prefix}/${each.key}"
  type  = "SecureString"
  value = "CHANGE_ME"

  lifecycle {
    ignore_changes = [value]
  }
}

locals {
  all_secret_arns = merge(
    { for k, p in aws_ssm_parameter.generated : k => p.arn },
    { for k, p in aws_ssm_parameter.external : k => p.arn },
  )

  container_secrets = [
    for k in sort(keys(local.all_secret_arns)) : { name = k, valueFrom = local.all_secret_arns[k] }
  ]
}
