#!/usr/bin/env bash
# 134 (research R9): people read "warehouse"; `shop` stays the code name. The rules and scope: check-warehouse-words.py.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 scripts/check-warehouse-words.py "$@"
