#!/bin/sh
# Fails if there is code that is not TypeScript.
set -eu
cd "$(dirname "$0")/.."

# The names have no spaces or line breaks in this repository.
failed=0
for file in $(git ls-files --cached --others --exclude-standard -- '*.js' '*.jsx' '*.mjs' '*.cjs' '*.vue'); do
    [ -e "$file" ] || continue
    echo "Write it in TypeScript: $file" >&2
    failed=1
done
exit $failed
