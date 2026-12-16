#!/bin/sh
set -eu
# Render injects PORT. Anything else (local compose, the base image) uses 8080.
export ASPNETCORE_HTTP_PORTS="${PORT:-8080}"
exec dotnet Hims.Api.dll "$@"
