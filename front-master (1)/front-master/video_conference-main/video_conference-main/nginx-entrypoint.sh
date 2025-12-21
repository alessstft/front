#!/bin/sh
set -e

echo "Waiting for backend to be ready..."
# Wait for backend to be accessible using wget (available in nginx:alpine)
until wget --no-check-certificate --spider -q http://backend:8080/health 2>/dev/null; do
  echo "Backend is not ready yet. Waiting..."
  sleep 1
done

echo "Backend is ready. Starting nginx..."
exec nginx -g "daemon off;"

