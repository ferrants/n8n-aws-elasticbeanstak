#!/bin/bash
set -euxo pipefail

VOL_DEV="/dev/sdh"
MOUNT_POINT="/mnt/n8n"

mkdir -p "${MOUNT_POINT}"

# If the device exists but isn't formatted, format ext4
if [ -b "${VOL_DEV}" ]; then
  if ! blkid "${VOL_DEV}" >/dev/null 2>&1; then
    mkfs -t ext4 "${VOL_DEV}"
  fi

  # If not mounted, mount and persist in fstab by UUID
  if ! mount | grep -q "${MOUNT_POINT}"; then
    UUID=$(blkid -s UUID -o value "${VOL_DEV}")
    grep -q "${UUID}" /etc/fstab || echo "UUID=${UUID} ${MOUNT_POINT} ext4 defaults,nofail 0 2" >> /etc/fstab
    mount "${MOUNT_POINT}"
  fi
fi

# Ensure EB app user can write (node app runs as webapp/webapp)
chown -R webapp:webapp "${MOUNT_POINT}"
chmod 750 "${MOUNT_POINT}"