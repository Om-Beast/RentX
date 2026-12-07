output "app_url" {
  description = "Public HTTPS URL for the app and API."
  value       = "https://${aws_cloudfront_distribution.web.domain_name}"
}

output "razorpay_webhook_url" {
  value = "https://${aws_cloudfront_distribution.web.domain_name}/api/payments/webhook"
}

output "github_variables" {
  description = "Add these as GitHub repository variables (Settings > Secrets and variables > Actions > Variables)."
  value = {
    AWS_REGION                 = var.region
    AWS_DEPLOY_ROLE_ARN        = aws_iam_role.github_deploy.arn
    ECR_REPOSITORY             = aws_ecr_repository.backend.name
    ECS_CLUSTER                = aws_ecs_cluster.main.name
    WEB_BUCKET                 = aws_s3_bucket.web.bucket
    CLOUDFRONT_DISTRIBUTION_ID = aws_cloudfront_distribution.web.id
  }
}

output "ssm_prefix" {
  value = local.ssm_prefix
}
