#!/usr/bin/env bash
# From the repository root: bash tests/e2e-explore/run.sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d "$PWD/.run-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cp ../e2e/firebase.json ../../firestore.rules "$work/"
export CI=true FIREBASE_CLI_DISABLE_USAGE=true NO_UPDATE_NOTIFIER=1
export TMPDIR="$work"
(
  cd "$work"
  # Keep CLI checks local too. Only the child test runner reads pinned public
  # JS/CSS files. No additional CLI authentication or project selection.
  export ORIGINAL_HTTP=${HTTP_PROXY-} ORIGINAL_HTTPS=${HTTPS_PROXY-}
  export HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1
  export NO_PROXY=localhost,127.0.0.1
  ../../rules/node_modules/.bin/firebase emulators:exec --only auth,firestore \
    --project demo-qipassist --config firebase.json \
    'HTTP_PROXY="$ORIGINAL_HTTP" HTTPS_PROXY="$ORIGINAL_HTTPS" node ../journeys.mjs'
)
