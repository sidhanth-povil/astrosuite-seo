#!/bin/sh
# Stage the current astrosuite-seo version on npm for approval with 2FA.
# The npm trusted publisher for this package only allows staged publishing.
set -eu
cd "$(dirname "$0")/../packages/seo"
version=$(node -p "require('./package.json').version")
if npm view "astrosuite-seo@$version" version >/dev/null 2>&1; then
  echo "astrosuite-seo@$version is already on npm; nothing to stage."
  exit 0
fi
# ponytail: a version already staged but not yet approved fails here; approve or reject it on npmjs.com first.
npm stage publish --provenance --access public
echo "Staged astrosuite-seo@$version. Approve it on npmjs.com (package > Staged) or with: npm stage approve <id>"
