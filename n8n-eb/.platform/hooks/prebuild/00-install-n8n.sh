#!/bin/bash
set -euxo pipefail

# Node is present on the EB Node.js platform. Install the exact n8n version.
npm install -g n8n@1.113.3 --legacy-peer-deps
npm install -g ajv

# Let n8n store everything under the mounted directory once ready.
mkdir -p /opt/elasticbeanstalk/support
/bin/echo 'export N8N_USER_FOLDER=/mnt/n8n' > /opt/elasticbeanstalk/support/n8n.env
