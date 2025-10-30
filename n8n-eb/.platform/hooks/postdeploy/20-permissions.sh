#!/bin/bash
set -euxo pipefail
# Re-assert ownership after deployment file changes
chown -R webapp:webapp /mnt/n8n || true