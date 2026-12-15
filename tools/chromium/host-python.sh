#!/bin/bash
# Installs the pinned Python that GN runs build scripts with (script_executable in .gn) into
# src/third_party/cpython3/host, in place of what the source archive holds there.
# Usage: host-python.sh <package platform, such as linux-amd64 or mac-arm64>
set -euo pipefail

version=$(sed -n "s/^ *'cpython3_version': '\([^']*\)',.*/\1/p" src/DEPS)
test -n "$version"
echo "Source archive's host Python:"
ls -la src/third_party/cpython3/host/bin/ 2>&1 | grep -i python || true
"$(dirname "$0")/cipd.sh" "infra/3pp/tools/cpython3/$1" "$version" src/third_party/cpython3/host
src/third_party/cpython3/host/bin/python3 --version
