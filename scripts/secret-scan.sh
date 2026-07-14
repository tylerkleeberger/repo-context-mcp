#!/usr/bin/env bash
set -euo pipefail

PATTERN="(api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key)[[:space:]]*[:=][[:space:]]*['\"][^'\"]{8,}|postgres(ql)?://[^[:space:]]+|mongodb(\\+srv)?://[^[:space:]]+|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|/Users/[^/[:space:]]+|restoreunited|restore united|reachwell|payzer|gocarrera|timebug|agentic-system|command-center-os|vault/"

if command -v rg >/dev/null 2>&1; then
  SEARCH=(rg -n -i --hidden --glob '!node_modules/**' --glob '!dist/**' --glob '!.git/**' --glob '!scripts/secret-scan.sh')
else
  SEARCH=(grep -RInE --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=dist --exclude=secret-scan.sh)
fi

if "${SEARCH[@]}" "$PATTERN" .; then
  printf '%s\n' "Potential secret, private path, or prohibited identifier found." >&2
  exit 1
fi

printf '%s\n' "Secret and provenance scan passed."
