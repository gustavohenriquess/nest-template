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

exec /opt/elastalert/run.sh "$@"
