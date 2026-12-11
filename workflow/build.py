#!/usr/bin/env python3
"""Assembles the importable n8n workflow JSON from the Code-node files in ./code."""
import json, pathlib

ROOT = pathlib.Path(__file__).parent
code = lambda n: (ROOT / "code" / n).read_text()

CRED_IDS = {"Apify Bearer": "apify-bearer", "Gemini API Key": "gemini-key"}  # matched by docker/entrypoint.sh

DEFAULT_URL = ("https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IN"
               "&is_targeted_country=false&media_type=all&q=%22MySivi%22&search_type=keyword_exact_phrase"
               "&sort_data[direction]=desc&sort_data[mode]=total_impressions")

def http(name, pos, url, body_expr, cred_type_name, timeout, retry=False):
    node = {
        "parameters": {
            "method": "POST",
            "url": url,
            "authentication": "genericCredentialType",
            "genericAuthType": "httpHeaderAuth",
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": body_expr,
            "options": {"timeout": timeout},
        },
        "id": name.lower().replace(" ", "-").replace(":", ""),
        "name": name,
        "type": "n8n-nodes-base.httpRequest",
        "typeVersion": 4.2,
        "position": pos,
        "credentials": {"httpHeaderAuth": {"id": CRED_IDS[cred_type_name], "name": cred_type_name}},
    }
    if retry:
        node.update({"retryOnFail": True, "maxTries": 3, "waitBetweenTries": 15000, "onError": "continueRegularOutput"})
    return node

def code_node(name, pos, file):
    return {
        "parameters": {"jsCode": code(file)},
        "id": name.lower().replace(" ", "-").replace("+", "and"),
        "name": name,
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": pos,
    }

def sticky(name, pos, w, h, text, color=4):
    return {
        "parameters": {"content": text, "height": h, "width": w, "color": color},
        "id": name.lower().replace(" ", "-"),
        "name": name,
        "type": "n8n-nodes-base.stickyNote",
        "typeVersion": 1,
        "position": pos,
    }

def assign(name, value, typ):
    return {"id": name, "name": name, "value": value, "type": typ}

nodes = [
    {"parameters": {}, "id": "manual-trigger", "name": "Run Teardown", "type": "n8n-nodes-base.manualTrigger",
     "typeVersion": 1, "position": [0, 320]},
    {"parameters": {"assignments": {"assignments": [
        assign("adLibraryUrl", DEFAULT_URL, "string"),
        assign("apifyActor", "apify~facebook-ads-scraper", "string"),
        assign("maxAds", 15, "number"),
        assign("maxCreatives", 8, "number"),
        assign("geminiModel", "gemini-flash-latest", "string"),
        assign("useRankSignal", True, "boolean"),
        assign("pauseSeconds", 12, "number"),
    ]}, "options": {}},
     "id": "config", "name": "Config", "type": "n8n-nodes-base.set", "typeVersion": 3.4, "position": [220, 320]},
    http("Apify: Scrape Ad Library", [440, 320],
         "=https://api.apify.com/v2/acts/{{ $json.apifyActor }}/run-sync-get-dataset-items?format=json&clean=true",
         "={{ JSON.stringify({ startUrls: [{ url: $json.adLibraryUrl }], resultsLimit: Number($json.maxAds), activeStatus: 'active', isDetailsPerAd: false }) }}",
         "Apify Bearer", 300000),
    code_node("Normalize and Score", [660, 320], "normalize.js"),
    {"parameters": {"batchSize": 1, "options": {}}, "id": "loop", "name": "Loop Over Creatives",
     "type": "n8n-nodes-base.splitInBatches", "typeVersion": 3, "position": [880, 320]},
    code_node("Prepare Gemini Request", [1100, 440], "prepare_gemini.js"),
    http("Gemini: Watch Ad", [1320, 440],
         "=https://generativelanguage.googleapis.com/v1beta/models/{{ $('Config').first().json.geminiModel }}:generateContent",
         "={{ JSON.stringify($json.geminiBody) }}", "Gemini API Key", 180000, retry=True),
    code_node("Parse Analysis", [1540, 440], "parse_analysis.js"),
    {"parameters": {"resume": "timeInterval", "amount": "={{ $('Config').first().json.pauseSeconds }}", "unit": "seconds"},
     "id": "pause", "name": "Pause (rate limit)", "type": "n8n-nodes-base.wait", "typeVersion": 1.1,
     "position": [1760, 440], "webhookId": "mysivi-pause"},
    code_node("Build Craft Request", [1100, 200], "craft_request.js"),
    http("Gemini: Blind Craft Ranking", [1320, 200],
         "=https://generativelanguage.googleapis.com/v1beta/models/{{ $('Config').first().json.geminiModel }}:generateContent",
         "={{ JSON.stringify($json.craftBody) }}", "Gemini API Key", 120000, retry=True),
    code_node("Reconcile and Build Report", [1540, 200], "report.js"),
    sticky("Note Overview", [-20, 0], 640, 250,
           "## Survival first, craft second\n"
           "1. Scrape ads (Apify), collapse ads that reuse the same media into creative families\n"
           "2. Score market evidence in code: longevity, impressions position, versions, still active\n"
           "3. Gemini watches each unique video: hook / body / CTA as fixed-category JSON\n"
           "4. Blind craft ranking of the top 3, then reconcile and flag disagreement\n\n"
           "**Setup:** create 2 Header Auth credentials: `Apify Bearer` (Authorization: Bearer <token>) and `Gemini API Key` (x-goog-api-key: <key>). Edit the Config node, then Execute.", 3),
    sticky("Note Loop", [860, 520], 640, 140,
           "Batch size 1 + pause keeps within Gemini free-tier rate limits. A failed ad is logged (analysisError) and skipped, it never stops the run.", 5),
    sticky("Note Output", [1080, 20], 620, 150,
           "Output: JSON ranking + an HTML report on the binary `data` field (download it, print to PDF).", 6),
]

C = lambda to: [{"node": to, "type": "main", "index": 0}]
connections = {
    "Run Teardown": {"main": [C("Config")]},
    "Config": {"main": [C("Apify: Scrape Ad Library")]},
    "Apify: Scrape Ad Library": {"main": [C("Normalize and Score")]},
    "Normalize and Score": {"main": [C("Loop Over Creatives")]},
    # splitInBatches v3: output 0 = done, output 1 = loop
    "Loop Over Creatives": {"main": [C("Build Craft Request"), C("Prepare Gemini Request")]},
    "Prepare Gemini Request": {"main": [C("Gemini: Watch Ad")]},
    "Gemini: Watch Ad": {"main": [C("Parse Analysis")]},
    "Parse Analysis": {"main": [C("Pause (rate limit)")]},
    "Pause (rate limit)": {"main": [C("Loop Over Creatives")]},
    "Build Craft Request": {"main": [C("Gemini: Blind Craft Ranking")]},
    "Gemini: Blind Craft Ranking": {"main": [C("Reconcile and Build Report")]},
}

wf = {
    "id": "mysivi-teardown",
    "name": "MySivi Ad Library Teardown (survival-first)",
    "nodes": nodes,
    "connections": connections,
    "pinData": {},
    "settings": {"executionOrder": "v1"},
    "active": False,
}
out = ROOT / "mysivi_ad_library_teardown.n8n.json"
out.write_text(json.dumps(wf, indent=2))
(ROOT.parent / "site" / "workflow.json").write_text(json.dumps(wf, indent=2))
print("wrote", out, "and site/workflow.json;", len(nodes), "nodes")
