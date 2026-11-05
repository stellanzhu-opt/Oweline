#!/usr/bin/env bash
set -euo pipefail

meta() {
  curl -fsS --max-time 2 "http://100.100.100.200/latest/meta-data/$1" 2>/dev/null || echo "unavailable"
}

echo "os=$(grep '^PRETTY_NAME=' /etc/os-release | cut -d= -f2- | tr -d '\"')"
echo "region=$(meta region-id)"
echo "zone=$(meta zone-id)"
echo "instance_type=$(meta instance-type)"
echo "instance_id=$(meta instance-id)"
echo "vpc_id=$(meta vpc-id)"
echo "private_ipv4=$(meta private-ipv4)"
echo "security_group_ids=$(meta security-group-ids)"
echo "vcpu=$(nproc)"
free -m
df -h /
swapon --show || true
ip -brief route
