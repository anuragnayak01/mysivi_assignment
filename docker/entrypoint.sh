#!/bin/sh
# Render's free tier has an ephemeral filesystem: the n8n database is wiped on every spin-down.
# So on each start we (re)create the two credentials from env vars and re-import the workflow.
set -e

export N8N_PORT="${PORT:-5678}"
if [ -n "$RENDER_EXTERNAL_URL" ]; then
  export WEBHOOK_URL="$RENDER_EXTERNAL_URL/"
fi

SEED=/tmp/seed
mkdir -p "$SEED"

node -e '
const fs = require("fs");
const creds = [];
if (process.env.APIFY_TOKEN) creds.push({ id: "apify-bearer", name: "Apify Bearer", type: "httpHeaderAuth",
  data: { name: "Authorization", value: "Bearer " + process.env.APIFY_TOKEN } });
if (process.env.GEMINI_API_KEY) creds.push({ id: "gemini-key", name: "Gemini API Key", type: "httpHeaderAuth",
  data: { name: "x-goog-api-key", value: process.env.GEMINI_API_KEY } });
fs.writeFileSync("/tmp/seed/credentials.json", JSON.stringify(creds));
console.log("seeding " + creds.length + " credential(s)");
'

n8n import:credentials --input="$SEED/credentials.json" || echo "WARN: credential import failed, add them manually in n8n"
n8n import:workflow --input=/opt/workflow/workflow.json || echo "WARN: workflow import failed, import the JSON manually"
rm -f "$SEED/credentials.json"

exec n8n start
