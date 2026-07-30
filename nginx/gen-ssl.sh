#!/bin/bash
# Gera certificado SSL auto-assinado para desenvolvimento
# Em produção, use Let's Encrypt (certbot)

mkdir -p "$(dirname "$0")/ssl"

openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout "$(dirname "$0")/ssl/key.pem" \
  -out "$(dirname "$0")/ssl/cert.pem" \
  -subj "/C=BR/ST=SP/L=SaoPaulo/O=BillControl/CN=localhost"

echo "Certificados gerados em nginx/ssl/"