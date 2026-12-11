#!/bin/sh
# Install root-owned mode 0700 under /etc/letsencrypt/renewal-hooks/deploy/.
# Set RELAY_DNS_NAME in this file to the owner-approved certificate name.
set -eu
RELAY_DNS_NAME=__TURN_DNS_NAME__
[ "${RENEWED_LINEAGE:-}" = "/etc/letsencrypt/live/$RELAY_DNS_NAME" ] || exit 0
install -d -o root -g turnserver -m 0750 /etc/coturn/tls
install -o root -g turnserver -m 0640 "$RENEWED_LINEAGE/fullchain.pem" /etc/coturn/tls/fullchain.pem.new
install -o root -g turnserver -m 0640 "$RENEWED_LINEAGE/privkey.pem" /etc/coturn/tls/privkey.pem.new
mv /etc/coturn/tls/fullchain.pem.new /etc/coturn/tls/fullchain.pem
mv /etc/coturn/tls/privkey.pem.new /etc/coturn/tls/privkey.pem
# Coturn reloads TLS certificates in-place on SIGUSR2 without dropping active allocations.
if systemctl is-active --quiet circles-coturn.service; then
  systemctl kill --signal=SIGUSR2 circles-coturn.service || systemctl restart circles-coturn.service
else
  cd /opt/circles-relay
  docker compose --env-file /etc/coturn/image.env -f compose.yaml kill -s SIGUSR2 coturn || \
    docker compose --env-file /etc/coturn/image.env -f compose.yaml restart coturn
fi
