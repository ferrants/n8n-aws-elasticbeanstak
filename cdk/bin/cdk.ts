#!/usr/bin/env node

import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { N8nStack } from "../lib/n8n-stack";

const app = new cdk.App();
new N8nStack(app, `${process.env.SERVICE ?? "n8n"}-${process.env.STAGE ?? "prod"}`, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
