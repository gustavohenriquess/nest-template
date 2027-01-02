#!/bin/sh
# Writes the alert destinations every rule imports, from the environment:
# the webhook always, Slack and e-mail (Resend SMTP) only when configured.
# Then runs the image entrypoint (creates the writeback index, starts ElastAlert)
set -eu

dir=/tmp/elastalert
mkdir -p "$dir"
out="$dir/destinations.yaml"

echo 'alert:' > "$out"
echo '  - post2' >> "$out"
if [ -n "${ELASTALERT_SLACK_WEBHOOK_URL:-}" ]; then
  echo '  - slack' >> "$out"
fi
if [ -n "${ELASTALERT_SMTP_PASSWORD:-}" ] && [ -n "${ELASTALERT_EMAIL_TO:-}" ]; then
  echo '  - email' >> "$out"
fi

# $VARS are expanded by ElastAlert when it loads the file
cat >> "$out" <<'YAML'
http_post2_url: $ELASTALERT_WEBHOOK_URL
http_post2_all_values: true
alert_subject: "[nest-template] {0}"
alert_subject_args: [ name ]
YAML

if [ -n "${ELASTALERT_SLACK_WEBHOOK_URL:-}" ]; then
  echo 'slack_webhook_url: $ELASTALERT_SLACK_WEBHOOK_URL' >> "$out"
fi

if [ -n "${ELASTALERT_SMTP_PASSWORD:-}" ] && [ -n "${ELASTALERT_EMAIL_TO:-}" ]; then
  # Resend SMTP: user "resend", the API key as password, implicit TLS on 465
  umask 077
  printf 'user: %s\npassword: %s\n' "${ELASTALERT_SMTP_USER:-resend}" "$ELASTALERT_SMTP_PASSWORD" \
    > "$dir/smtp_auth.yaml"
  cat >> "$out" <<'YAML'
email: [ $ELASTALERT_EMAIL_TO ]
from_addr: $ELASTALERT_EMAIL_FROM
smtp_host: $ELASTALERT_SMTP_HOST
smtp_port: $ELASTALERT_SMTP_PORT
smtp_ssl: true
smtp_auth_file: /tmp/elastalert/smtp_auth.yaml
YAML
fi

# Watchdog: ElastAlert only logs at INFO that it dropped a rule, and then idles
# with no error. Exit (restart: unless-stopped brings it back, and a restart
# also mounts ./elastalert/rules again) when
# - the rules folder is empty: replacing the host folder (git checkout, a
#   rebase) leaves the bind mount on the deleted one, and ElastAlert drops
#   every rule;
# - no rule has written to elastalert_status for STALE_SECONDS while
#   Elasticsearch answers (a stuck scheduler or rules disabled after an error)
/opt/elastalert/run.sh "$@" &
pid=$!
stopping=
trap 'stopping=1; kill "$pid" 2>/dev/null' TERM INT
STALE_SECONDS=$(( ${ELASTALERT_RUN_EVERY_SECONDS:-60} * 5 ))
[ "$STALE_SECONDS" -ge 600 ] || STALE_SECONDS=600
started=$(date +%s)

last_run_age() {
  curl -sf -m 10 -u "$ES_USERNAME:$ES_PASSWORD" \
    "http://$ES_HOST:$ES_PORT/elastalert_status/_search?size=1&sort=@timestamp:desc&filter_path=hits.hits._source.@timestamp" \
    | python3 -c 'import sys, json, datetime as d
hits = json.load(sys.stdin).get("hits", {}).get("hits", [])
t = d.datetime.fromisoformat(hits[0]["_source"]["@timestamp"].replace("Z", "+00:00")) if hits else None
print(int((d.datetime.now(d.UTC) - t).total_seconds()) if t else "")'
}

while kill -0 "$pid" 2>/dev/null; do
  # docker stop interrupts this wait (143): with set -e the shell would exit
  # before ElastAlert finishes its own shutdown, in the wait at the end
  sleep 60 & wait $! || true
  [ -z "$stopping" ] || break
  kill -0 "$pid" 2>/dev/null || break
  if ! ls /opt/elastalert/rules/*.yaml >/dev/null 2>&1; then
    echo "watchdog: no rules in /opt/elastalert/rules (host folder replaced?); exiting so Docker restarts and mounts it again" >&2
    kill "$pid"; wait "$pid" || true; exit 1
  fi
  [ $(( $(date +%s) - started )) -ge "$STALE_SECONDS" ] || continue
  age=$(last_run_age 2>/dev/null || true)
  if [ -n "$age" ] && [ "$age" -gt "$STALE_SECONDS" ]; then
    echo "watchdog: no rule ran for ${age}s (limit ${STALE_SECONDS}s); exiting so Docker restarts ElastAlert" >&2
    kill "$pid"; wait "$pid" || true; exit 1
  fi
done
wait "$pid"
