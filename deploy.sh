#!/bin/sh -ex

export CDK_DEFAULT_ACCOUNT=624352856240
export CDK_DEFAULT_REGION=us-west-2
export STAGE=Prod
export SERVICE=n8n

cd cdk
cdk synth "n8n*"
cdk diff "n8n*"
cdk deploy "n8n*"
