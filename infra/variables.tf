variable "region" {
  description = "AWS region. Mumbai keeps latency low for Indian users."
  type        = string
  default     = "ap-south-1"
}

variable "environment" {
  description = "Environment name used in resource names and SSM paths."
  type        = string
  default     = "prod"
}

variable "github_repository" {
  description = "GitHub repo (owner/name) allowed to deploy through OIDC."
  type        = string
  default     = "Om-Beast/RentX"
}

variable "github_deploy_branch" {
  description = "Only workflows running on this branch may assume the deploy role."
  type        = string
  default     = "main"
}

variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
}

variable "api_desired_count" {
  description = "Baseline API tasks. Two tasks keep the multi-instance booking guarantees real."
  type        = number
  default     = 2
}

variable "api_max_count" {
  description = "Upper bound for CPU-based autoscaling of the API service."
  type        = number
  default     = 4
}

variable "api_cpu" {
  type    = number
  default = 256
}

variable "api_memory" {
  type    = number
  default = 512
}

variable "worker_cpu" {
  type    = number
  default = 256
}

variable "worker_memory" {
  type    = number
  default = 512
}

variable "image_tag" {
  description = "Initial backend image tag. CI registers new task definitions after this, so Terraform ignores later changes."
  type        = string
  default     = "bootstrap"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "gemini_model" {
  type    = string
  default = "gemini-2.5-flash"
}

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "monthly_budget_usd" {
  description = "Monthly AWS budget. You get an email at 80% actual and 100% forecasted spend."
  type        = number
  default     = 40
}

variable "budget_alert_email" {
  description = "Email that receives budget alerts."
  type        = string
}

variable "external_secrets" {
  description = <<-EOT
    Third-party keys injected into the containers from SSM. Remove any provider
    you do not use: a placeholder value would make the app think it is configured.
  EOT
  type        = list(string)
  default = [
    "MONGO_URI",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "GEMINI_API_KEY",
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
  ]

  validation {
    condition     = contains(var.external_secrets, "MONGO_URI")
    error_message = "MONGO_URI is required."
  }
}
