#!/usr/bin/env bash
# E2E of the observability profile (make test-observability): brings up
# docker-compose.observability-test.yml as its own compose project, sends OTLP
# logs, a span and a metric to the Collector, and checks that they land in
# Elasticsearch with the right ILM, that the users are least-privilege, that
# Kibana got its objects and that ElastAlert posts the brute-force and
# refresh-token-reuse alerts to the local webhook. The EXIT trap removes only
# this project's containers, network and volumes.
set -euo pipefail

cd "$(dirname "$0")/.."
PROJECT="${OBS_TEST_PROJECT:-nest-template-obs-test-$$}"
compose=(docker compose -f docker-compose.observability-test.yml -p "$PROJECT")
trap '"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ES=http://elasticsearch:9200
COLLECTOR=http://collector:4318
fail() { echo "FAIL: $*" >&2; "${compose[@]}" logs --tail 30 es-setup kibana-setup elastalert webhook >&2 || true; exit 1; }
pass() { echo "ok - $*"; }

# curl from inside the network; prints the body, or only the status with -o /dev/null -w
probe() { "${compose[@]}" exec -T probe curl -sS "$@"; }
status() { probe -o /dev/null -w '%{http_code}' "$@"; }
es() { probe -u elastic:test-elastic-pw -H 'Content-Type: application/json' "$@"; }

echo "Starting $PROJECT"
"${compose[@]}" up -d --quiet-pull
"${compose[@]}" wait es-setup >/dev/null || fail "es-setup exited with an error"
pass "es-setup (ILM, templates, roles, users)"

# SEC-01..03
[ "$(status "$ES")" = 401 ] || fail "ES answers without credentials"
[ "$(status -u otel_writer:test-otel-pw "$ES/logs-*/_search")" = 403 ] || fail "otel_writer can search"
[ "$(status -u 'elastalert:test-ea-"pw\x' -H 'Content-Type: application/json' \
  -X POST "$ES/logs-generic.otel-default/_doc" -d '{"@timestamp":"2027-01-01T00:00:00Z"}')" = 403 ] \
  || fail "elastalert can write to logs-*"
pass "security: 401 without credentials, otel_writer cannot read, elastalert cannot write"

# OTLP payloads shaped like the app's (pino-opentelemetry-transport sends
# req/res as maps, which the OTel-native mapping stores as flattened fields)
now_ns() { echo "$(($(date +%s) * 1000000000))"; }
access_log() {
  cat <<JSON
{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"nest-template"}}]},
"scopeLogs":[{"logRecords":[{"timeUnixNano":"$(now_ns)","severityText":"info",
"body":{"stringValue":"POST /api/v1/auth/login 401 +30ms"},
"attributes":[
 {"key":"req","value":{"kvlistValue":{"values":[
   {"key":"method","value":{"stringValue":"POST"}},
   {"key":"url","value":{"stringValue":"/api/v1/auth/login"}},
   {"key":"remoteAddress","value":{"stringValue":"203.0.113.7"}}]}}},
 {"key":"res","value":{"kvlistValue":{"values":[{"key":"statusCode","value":{"intValue":"401"}}]}}},
 {"key":"correlationId","value":{"stringValue":"e2e-login-$1"}}]}]}]}]}
JSON
}
reuse_log='{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"nest-template"}}]},
"scopeLogs":[{"logRecords":[{"timeUnixNano":"'"$(now_ns)"'","severityText":"warn",
"body":{"stringValue":"Refresh token reuse detected — revoking all active sessions and tokens for user"},
"attributes":[{"key":"userId","value":{"stringValue":"e2e-user"}},{"key":"revokedSessionCount","value":{"intValue":"2"}}]}]}]}]}'
span='{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"nest-template"}}]},
"scopeSpans":[{"spans":[{"traceId":"5b8efff798038103d269b633813fc60c","spanId":"eee19b7ec3c1b174","name":"GET /api/v1/users",
"kind":2,"startTimeUnixNano":"'"$(now_ns)"'","endTimeUnixNano":"'"$(($(now_ns) + 20000000))"'",
"attributes":[{"key":"http.route","value":{"stringValue":"/api/v1/users"}},{"key":"http.response.status_code","value":{"intValue":"200"}}]}]}]}]}'
metric='{"resourceMetrics":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"nest-template"}}]},
"scopeMetrics":[{"metrics":[{"name":"e2e.gauge","gauge":{"dataPoints":[{"timeUnixNano":"'"$(now_ns)"'","asDouble":1}]}}]}]}]}'

post_otlp() {
  local signal="$1" body="$2" code
  for _ in $(seq 1 30); do
    code=$(status -H 'Content-Type: application/json' -X POST "$COLLECTOR/v1/$signal" -d "$body" || true)
    [ "$code" = 200 ] && return 0
    sleep 2
  done
  fail "Collector refused $signal (HTTP $code)"
}

# errorCode as an object first (a health report), then a string: the
# string must still be indexed (review of #244)
error_log() {
  echo '{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"nest-template"}}]},
"scopeLogs":[{"logRecords":[{"timeUnixNano":"'"$(now_ns)"'","severityText":"error","body":{"stringValue":"GET /x 503 - e2e"},
"attributes":[{"key":"errorCode","value":'"$1"'}]}]}]}]}'
}
post_otlp logs "$(error_log '{"kvlistValue":{"values":[{"key":"prisma_default","value":{"stringValue":"down"}}]}}')"
sleep 3
post_otlp logs "$(error_log '{"stringValue":"APP-004"}')"
for i in 1 2 3 4 5 6; do post_otlp logs "$(access_log "$i")"; done
post_otlp logs "$reuse_log"
post_otlp traces "$span"
post_otlp metrics "$metric"
pass "Collector (base config + elasticsearch overlay) accepted logs, traces and metrics"

# ES-02 and ILM-02: each signal in its OTel data stream, under our policy
for signal in logs traces metrics; do
  policy=""
  for _ in $(seq 1 30); do
    policy=$(es "$ES/_data_stream/$signal-generic.otel-default" 2>/dev/null \
      | grep -o '"ilm_policy":"[^"]*"' | head -1 || true)
    [ -n "$policy" ] && break
    sleep 2
  done
  [ "$policy" = "\"ilm_policy\":\"nest-$signal\"" ] || fail "$signal data stream missing or ILM is '$policy'"
  pass "$signal-generic.otel-default uses ILM nest-$signal"
done

# APM-01: the span went through the EDOT gateway, which enriches it for the
# Kibana APM UI and aggregates it into the service metrics
apm=""
for _ in $(seq 1 60); do
  apm=$(es "$ES/traces-*/_search?q=trace_id:5b8efff798038103d269b633813fc60c" 2>/dev/null \
    | grep -o '"processor.event":"transaction"' | head -1 || true)
  [ -n "$apm" ] && es "$ES/_data_stream/metrics-service_summary.1m.otel-default" >/dev/null 2>&1 && break
  apm=""
  sleep 3
done
[ -n "$apm" ] || fail "span not enriched by the EDOT gateway or no metrics-service_summary"
pass "EDOT gateway: transaction fields and metrics-service_summary.1m.otel-default"

# ERR-01: attributes.errorCode stays a keyword and APP-004 is searchable
app004=0
for _ in $(seq 1 20); do
  app004=$(es -X POST "$ES/logs-*/_count" -d '{"query":{"term":{"attributes.errorCode":"APP-004"}}}' \
    | grep -o '"count":[0-9]*' | grep -o '[0-9]*$' || echo 0)
  [ "$app004" -ge 1 ] && break
  sleep 2
done
[ "$app004" -ge 1 ] || fail "APP-004 log not searchable after an object errorCode"
es "$ES/logs-generic.otel-default/_mapping/field/attributes.errorCode" | grep -q '"type":"keyword"' \
  || fail "attributes.errorCode is not a keyword"
pass "attributes.errorCode is a keyword; APP-004 indexed after an object errorCode"

# ALERT-03 and ALERT-04 on the local webhook
for rule in "Login brute force by IP" "Refresh token reuse"; do
  found=""
  for _ in $(seq 1 60); do
    if "${compose[@]}" logs webhook 2>/dev/null | grep -F "\"rule\": \"$rule\"" >/dev/null; then
      found=yes
      break
    fi
    sleep 3
  done
  [ -n "$found" ] || fail "no '$rule' alert on the webhook"
  pass "webhook got the '$rule' alert"
done
"${compose[@]}" logs webhook | grep -F '"rule": "Login brute force by IP"' | grep -qF '203.0.113.7' \
  || fail "the brute-force alert does not carry the IP"
pass "the brute-force alert carries the IP"

# Every rule loaded and ran at least once (ElastAlert writes one status per run)
rules=$(ls elastalert/rules/*.yaml | wc -l | tr -d ' ')
ran=0
for _ in $(seq 1 20); do
  ran=$(es "$ES/elastalert_status/_search?size=0" \
    -d '{"aggs":{"r":{"cardinality":{"field":"rule_name"}}}}' | grep -o '"r":{"value":[0-9]*' | grep -o '[0-9]*$' || echo 0)
  [ "$ran" -ge "$rules" ] && break
  sleep 3
done
[ "$ran" -ge "$rules" ] || fail "only $ran of $rules rules ran"
if "${compose[@]}" logs elastalert 2>&1 | grep -qiE 'traceback|EAException'; then
  fail "ElastAlert logged an error"
fi
pass "all $rules rules ran without errors"

# KIB-01..04 (kibana-setup imports the objects; a second run must not fail)
"${compose[@]}" wait kibana-setup >/dev/null || fail "kibana-setup exited with an error"
"${compose[@]}" run --rm kibana-setup >/dev/null || fail "a second kibana-setup run failed"
kb() { probe -u elastic:test-elastic-pw "http://kibana:5601$1"; }
for view in nest-logs nest-traces nest-metrics; do
  kb "/api/data_views/data_view/$view" | grep -q "\"id\":\"$view\"" || fail "data view $view missing"
done
kb "/api/saved_objects/dashboard/nest-overview" | grep -q '"title":"nest-template overview"' \
  || fail "dashboard missing"
kb "/api/saved_objects/apm-custom-dashboards/nest-apm-node-runtime" | grep -q '"dashboardSavedObjectId":"nest-node-runtime"' \
  || fail "Node runtime dashboard not linked in APM"
searches=$(kb "/api/saved_objects/_find?type=search&per_page=100" | grep -o '"id":"nest-search-[a-z0-9-]*"' | sort -u | wc -l)
[ "$searches" -eq 5 ] || fail "expected 5 saved searches, found $searches"
pass "Kibana: 3 data views, 5 saved searches, the overview and the Node runtime (linked in APM) dashboards"

# ES-04: with Elasticsearch down the Collector still takes data (the ES
# exporter queues and retries on its own)
"${compose[@]}" stop elasticsearch >/dev/null 2>&1
code=$(status -m 10 -H 'Content-Type: application/json' -X POST "$COLLECTOR/v1/logs" -d "$reuse_log" || true)
[ "$code" = 200 ] || fail "Collector answered $code with Elasticsearch down"
pass "Collector still accepts OTLP with Elasticsearch down"

echo "All observability checks passed"
