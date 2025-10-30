# n8n AWS Elastic Beanstalk Setup

This repository contains CDK code to deploy n8n on AWS Elastic Beanstalk with a shared ALB, EBS persistence, and secure defaults.

## Deploy Checklist

1. Create the tiny bundle folder `n8n-eb/` with the files above.
2. Export your existing env vars as needed (e.g., `SERVICE=n8n`, `STAGE=prod`).
3. `cdk deploy` (from the root where `bin/` and `lib/` live).

When it's up, EB will serve your instance behind the **shared ALB** and the listener rule will route `n8n.heyferrante.com` to this environment. n8n will store state under **/mnt/n8n** on the **attached EBS volume**, survive instance reboots/redeploys, and respect your secure headers and `WEBHOOK_URL`.