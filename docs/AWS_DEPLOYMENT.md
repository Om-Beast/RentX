# RentX on AWS

Production deployment of RentX on AWS (Mumbai, `ap-south-1`), defined in Terraform under [`infra/`](../infra) and shipped by GitHub Actions through OIDC.

## Architecture

```mermaid
flowchart LR
  U[Browser / Razorpay webhook] -->|HTTPS| CF[CloudFront]
  CF -->|"/*"| S3[(S3: React build<br/>private, OAC)]
  CF -->|"/api/*, /health<br/>+ X-Origin-Verify"| ALB[Application Load Balancer]
  subgraph VPC 10.20.0.0/16 — 2 AZs
    ALB --> API1[ECS Fargate: api]
    ALB --> API2[ECS Fargate: api]
    W[ECS Fargate: worker<br/>BullMQ + outbox + reconciliation]
    API1 & API2 & W --> R[(ElastiCache Redis 7<br/>TLS + AUTH, private subnets)]
  end
  API1 & API2 & W --> M[(MongoDB Atlas<br/>replica set, Mumbai)]
  SSM[SSM Parameter Store] -.secrets at task start.-> API1 & API2 & W
  GH[GitHub Actions] -->|OIDC role| ECR[(ECR)] & API1
```

| Concern | Choice | Why |
|---|---|---|
| Compute | ECS Fargate, `api` ×2 (autoscale to 4 on CPU 60%) + `worker` ×1 | Same image, two commands. Two API tasks keep the double-booking guarantee tested under real multi-instance load. |
| Entry | CloudFront → S3 and ALB on one domain | SPA keeps relative `/api` calls: no CORS, HTTPS for free on `*.cloudfront.net`, Razorpay webhook works. |
| ALB lock-down | SG allows only the CloudFront origin-facing prefix list; listener forwards only with a secret `X-Origin-Verify` header | Nobody can bypass CloudFront and hit the ALB directly. |
| SPA routing | CloudFront Function rewrites extension-less paths to `/index.html` | Custom error pages would also turn API 404 JSON into HTML. |
| Redis | ElastiCache Redis 7, cluster mode off, `maxmemory-policy noeviction`, TLS + AUTH | db0 = cache and rate limits, db1 = BullMQ. BullMQ must never have keys evicted. |
| Database | MongoDB Atlas M0 on AWS Mumbai | Transactions need a replica set; Atlas gives one free. DocumentDB costs more and differs in transaction semantics. |
| Secrets | SSM Parameter Store SecureString, injected by ECS | Not in the image, task definition or GitHub. Third-party keys never enter Terraform state. |
| CI/CD | GitHub OIDC → IAM role scoped to this repo's `main` | No long-lived AWS keys anywhere. Images tagged by git SHA, ECR tags immutable. |
| Deploys | Rolling, `minimumHealthy=100%`, circuit breaker with auto-rollback | A bad image never takes the API down; ECS rolls back by itself. |
| Real client IP | `TRUST_PROXY_HOPS=2` (CloudFront → ALB) | Per-IP rate limits see the user, not CloudFront, and ignore spoofed `X-Forwarded-For`. |
| Cost guardrail | AWS Budget with email at 80% actual / 100% forecast | |

### Trade-offs to be ready to discuss

- **Tasks in public subnets, no NAT gateway.** Saves ~$35/month. Inbound is still only from the ALB security group. Production at scale: private subnets + NAT (fixed egress IP for an Atlas allowlist) or VPC endpoints for ECR/SSM/Logs.
- **Atlas network access is `0.0.0.0/0`** because Fargate public IPs change and M0 has no PrivateLink. Mitigated by TLS and a strong DB password. Next step: M10 + PrivateLink or NAT EIP allowlist.
- **CloudFront → ALB over HTTP.** Traffic rides AWS's network and the ALB only accepts CloudFront. With a custom domain, add an ACM certificate on the ALB and switch the origin to `https-only`.
- **Single Redis node.** A node failure means a short cache/queue outage; the app already degrades (cache bypass, Mongo-backed rate-limit fallback, outbox republish). Next step: a replica with automatic failover.

## Cost (my estimate, confirm on the AWS Pricing Calculator)

Roughly **$70–85/month** in `ap-south-1` with defaults: Fargate 3 small tasks (~$28), ALB (~$18), public IPv4 addresses (~$18), ElastiCache `t4g.micro` (~$12), CloudFront/S3/ECR/Logs (a few dollars). Atlas M0 is free.

- New AWS accounts get sign-up credits; check *Billing → Credits*.
- Set `api_desired_count = 1` to save ~$15/month.
- **Tear everything down when you do not need it:** `terraform destroy` (see the end).

## One-time setup (≈30 minutes)

Everything below runs in **AWS CloudShell** (browser terminal in the AWS console, already logged in; no access keys needed). Region: Mumbai.

### 1. MongoDB Atlas

1. Create a free **M0** cluster, provider **AWS**, region **Mumbai (ap-south-1)**.
2. Database Access → add a user with a long random password.
3. Network Access → add `0.0.0.0/0` (see trade-offs).
4. Connect → Drivers → copy the `mongodb+srv://…` string and add the database name: `…mongodb.net/rentx?retryWrites=true&w=majority`.

### 2. Install Terraform in CloudShell

```bash
sudo dnf install -y dnf-plugins-core
sudo dnf config-manager --add-repo https://rpm.releases.hashicorp.com/AmazonLinux/hashicorp.repo
sudo dnf install -y terraform
terraform -version
```

### 3. Create the infrastructure

```bash
git clone https://github.com/Om-Beast/RentX.git && cd RentX/infra
cp terraform.tfvars.example terraform.tfvars   # set budget_alert_email
./scripts/bootstrap-state.sh                    # state bucket + terraform init
terraform plan -out tf.plan
terraform apply tf.plan                         # ~10-15 min (CloudFront + ElastiCache are slow)
```

ECS tasks will fail to start until the first image is pushed in step 6. That is expected.

### 4. Put your keys in SSM

Create a file with your real values (same names as `backend/.env.example`), then:

```bash
nano ~/rentx.env        # MONGO_URI=..., RAZORPAY_KEY_ID=..., GEMINI_API_KEY=..., etc.
./scripts/put-secrets.sh ~/rentx.env
rm ~/rentx.env
```

`REDIS_URL`, `QUEUE_REDIS_URL` and `JWT_SECRET` are generated by Terraform; do not set them. If you don't use a provider (say Cloudinary), remove its keys from `external_secrets` in `terraform.tfvars` and run `terraform apply` again; otherwise the app would see the `CHANGE_ME` placeholder as a real key. The script warns you about any placeholder left.

### 5. Connect GitHub

```bash
terraform output github_variables
```

In GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**, and add each one (`AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`, `ECR_REPOSITORY`, `ECS_CLUSTER`, `WEB_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`). These are not secrets: the role can only be assumed from this repo's `main` branch.

### 6. First deploy

GitHub → **Actions → Deploy to AWS → Run workflow** (branch `main`). It builds the image, pushes to ECR, rolls out `api` and `worker`, uploads the React build and invalidates CloudFront. After that, every push to `main` that passes CI deploys automatically.

### 7. Check it

```bash
URL=$(terraform output -raw app_url)
curl -s $URL/health | jq          # "status": "ok", "writable": true
for i in 1 2 3 4 5 6; do curl -sI $URL/api/vehicles | grep -i x-rentx-instance; done   # two different api-ip-… values
```

Open `$URL` in the browser. Then in Razorpay Dashboard → Webhooks, set the URL to `terraform output -raw razorpay_webhook_url`.

## Day-2 operations

| Task | Command |
|---|---|
| Logs | `aws logs tail /ecs/rentx-prod/api --follow` (or `/worker`) |
| Restart after changing a secret | `aws ecs update-service --cluster rentx-prod --service api --force-new-deployment` |
| Roll back | Re-run *Deploy to AWS* on an older commit, or `aws ecs update-service --cluster rentx-prod --service api --task-definition rentx-prod-api:<old revision>` |
| Scale | change `api_desired_count` / `api_max_count` in `terraform.tfvars`, then `terraform apply` |

## Tear down

```bash
cd RentX/infra
terraform destroy
```

This deletes everything Terraform created (including the S3 web bucket and ECR images). The state bucket `rentx-tfstate-<account>` stays; delete it from the S3 console if you are done for good. Atlas is separate.
