#!/bin/sh
# Runs at container start (nginx:alpine entrypoint convention), not at
# build time — lets one image serve any backend URL via the API_URL env var.
set -e
echo "window.__ENV__ = { API_URL: \"${API_URL:-/api}\" };" > /usr/share/nginx/html/config.js
