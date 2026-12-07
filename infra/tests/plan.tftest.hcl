# Offline plan/apply against mocked providers: catches dependency cycles,
# bad references and invalid ARNs without an AWS account. Run: terraform test

mock_provider "aws" {
  override_data {
    target = data.aws_availability_zones.available
    values = { names = ["ap-south-1a", "ap-south-1b", "ap-south-1c"] }
  }
  override_data {
    target = data.aws_caller_identity.current
    values = { account_id = "123456789012" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb/x", id = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb/x" }
  }
  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb_target_group/x", id = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb_target_group/x" }
  }
  mock_resource "aws_lb_listener" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb_listener/x", id = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:aws_lb_listener/x" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront:ap-south-1:123456789012:aws_cloudfront_function/x", id = "arn:aws:cloudfront:ap-south-1:123456789012:aws_cloudfront_function/x" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_task_definition/x", id = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_task_definition/x" }
  }
  mock_resource "aws_ecs_service" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_service/x", id = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_service/x" }
  }
  mock_resource "aws_ecs_cluster" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_cluster/x", id = "arn:aws:ecs:ap-south-1:123456789012:aws_ecs_cluster/x" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { arn = "arn:aws:ecr:ap-south-1:123456789012:aws_ecr_repository/x", id = "arn:aws:ecr:ap-south-1:123456789012:aws_ecr_repository/x" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/x", id = "x" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:ap-south-1:123456789012:aws_s3_bucket/x", id = "arn:aws:s3:ap-south-1:123456789012:aws_s3_bucket/x" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { arn = "arn:aws:cloudfront:ap-south-1:123456789012:aws_cloudfront_distribution/x", id = "arn:aws:cloudfront:ap-south-1:123456789012:aws_cloudfront_distribution/x" }
  }
  mock_resource "aws_ssm_parameter" {
    defaults = { arn = "arn:aws:ssm:ap-south-1:123456789012:aws_ssm_parameter/x", id = "arn:aws:ssm:ap-south-1:123456789012:aws_ssm_parameter/x" }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
}
mock_provider "random" {
  mock_resource "random_password" {
    defaults = { result = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ab" }
  }
}
variables { budget_alert_email = "x@example.com" }
run "apply_mocked" {
  command = apply
  assert {
    condition     = length(aws_subnet.public) == 2
    error_message = "two public subnets"
  }
  assert {
    condition     = output.app_url != ""
    error_message = "url"
  }
}
