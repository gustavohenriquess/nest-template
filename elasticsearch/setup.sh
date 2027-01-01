#!/bin/sh
# One-shot setup of the observability profile, safe to run again (every call
# is a PUT or an overwrite).
#   setup.sh es      ILM policies, *-otel@custom templates, roles and users
#   setup.sh kibana  data views and the saved objects (searches, dashboard)
set -eu

ES_URL="${ES_URL:-http://elasticsearch:9200}"
KIBANA_URL="${KIBANA_URL:-http://kibana:5601}"
RETENTION_DAYS="${ES_RETENTION_DAYS:-7}"
SAVED_OBJECTS="${SAVED_OBJECTS:-/setup/saved-objects.ndjson}"

# The compose file passes empty values when .env lacks them
require() {
  for var in "$@"; do
    eval "value=\${$var:-}"
    if [ -z "$value" ]; then
      echo "$var is empty: set it in .env (see .env.example)" >&2
      exit 1
    fi
  done
}

# Sends a request as the elastic superuser; fails on any status >= 300
call() {
  method="$1" url="$2" body="${3:-}"
  out=$(curl -sS -o /tmp/setup-response -w '%{http_code}' -u "elastic:${ELASTIC_PASSWORD}" \
    -H 'Content-Type: application/json' -H 'kbn-xsrf: setup' -X "$method" "$url" \
    ${body:+--data-binary "$body"})
  if [ "$out" -ge 300 ]; then
    echo "$method $url -> $out: $(cat /tmp/setup-response)" >&2
    exit 1
  fi
}

wait_for() {
  name="$1" url="$2" match="$3"
  echo "Waiting for $name"
  for _ in $(seq 1 90); do
    if curl -sS -u "elastic:${ELASTIC_PASSWORD}" "$url" 2>/dev/null | grep -Eq "$match"; then
      return 0
    fi
    sleep 2
  done
  echo "$name did not come up" >&2
  exit 1
}

setup_es() {
  require ELASTIC_PASSWORD KIBANA_SYSTEM_PASSWORD OTEL_ES_PASSWORD ELASTALERT_ES_PASSWORD
  wait_for Elasticsearch "$ES_URL/_cluster/health" '"status":"(green|yellow)"'

  call POST "$ES_URL/_security/user/kibana_system/_password" \
    "{\"password\":\"${KIBANA_SYSTEM_PASSWORD}\"}"

  # ILM-01: one policy per signal. The built-in logs, metrics and
  # traces@lifecycle policies never delete; the @custom component templates
  # are the documented hook to point the OTel data streams at ours
  for signal in logs traces metrics; do
    call PUT "$ES_URL/_ilm/policy/nest-$signal" "{\"policy\":{\"phases\":{
      \"hot\":{\"actions\":{\"rollover\":{\"max_primary_shard_size\":\"1gb\",\"max_age\":\"1d\"}}},
      \"delete\":{\"min_age\":\"${RETENTION_DAYS}d\",\"actions\":{\"delete\":{}}}}}}"
    call PUT "$ES_URL/_component_template/$signal-otel@custom" \
      "{\"template\":{\"settings\":{\"index.lifecycle.name\":\"nest-$signal\"}}}"
  done

  # SEC-02: the Collector only creates documents (monitor: it reads the version)
  call PUT "$ES_URL/_security/role/otel_writer" '{"cluster":["monitor"],
    "indices":[{"names":["logs-*","traces-*","metrics-*"],"privileges":["auto_configure","create_doc"]}]}'
  call PUT "$ES_URL/_security/user/otel_writer" \
    "{\"password\":\"${OTEL_ES_PASSWORD}\",\"roles\":[\"otel_writer\"]}"

  # SEC-03: ElastAlert reads the telemetry and writes only its own indices
  call PUT "$ES_URL/_security/role/elastalert" '{"cluster":["monitor"],
    "indices":[{"names":["logs-*","traces-*","metrics-*"],"privileges":["read","view_index_metadata"]},
               {"names":["elastalert*"],"privileges":["all"]}]}'
  call PUT "$ES_URL/_security/user/elastalert" \
    "{\"password\":\"${ELASTALERT_ES_PASSWORD}\",\"roles\":[\"elastalert\"]}"

  echo "Elasticsearch setup done"
}

setup_kibana() {
  require ELASTIC_PASSWORD
  wait_for Kibana "$KIBANA_URL/api/status" '"level":"available"'

  # KIB-01: fixed ids, so a second run overwrites instead of duplicating
  for view in logs traces metrics; do
    formats='{}'
    # Span duration is in nanoseconds: show it as a readable duration
    if [ "$view" = traces ]; then
      formats='{"duration":{"id":"duration","params":{"inputFormat":"nanoseconds","outputFormat":"humanizePrecise","outputPrecision":1}}}'
    fi
    call POST "$KIBANA_URL/api/data_views/data_view" "{\"override\":true,\"data_view\":{
      \"id\":\"nest-$view\",\"name\":\"nest-template $view\",\"title\":\"$view-*\",
      \"timeFieldName\":\"@timestamp\",\"fieldFormats\":$formats}}"
  done
  call POST "$KIBANA_URL/api/data_views/default" '{"data_view_id":"nest-logs","force":true}'

  # KIB-02..04: saved searches and the overview dashboard
  out=$(curl -sS -o /tmp/setup-response -w '%{http_code}' -u "elastic:${ELASTIC_PASSWORD}" \
    -H 'kbn-xsrf: setup' -X POST "$KIBANA_URL/api/saved_objects/_import?overwrite=true" \
    --form "file=@$SAVED_OBJECTS")
  if [ "$out" -ge 300 ] || ! grep -q '"success":true' /tmp/setup-response; then
    echo "Saved objects import failed ($out): $(cat /tmp/setup-response)" >&2
    exit 1
  fi

  echo "Kibana setup done"
}

case "${1:-}" in
  es) setup_es ;;
  kibana) setup_kibana ;;
  *) echo "usage: $0 es|kibana" >&2; exit 2 ;;
esac
