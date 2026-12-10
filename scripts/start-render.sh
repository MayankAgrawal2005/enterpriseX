#!/bin/sh
set -eu

export PYTHON_SERVICE_URL="${PYTHON_SERVICE_URL:-http://127.0.0.1:8000}"

# Start internal FastAPI service on loopback only (not publicly exposed)
/opt/venv/bin/uvicorn app.main:app --app-dir /app/python-service --host 127.0.0.1 --port 8000 --workers 1 --log-level warning &
PYTHON_PID=$!

cleanup() {
  echo "Shutting down EnterpriseX processes..."
  kill -TERM "$PYTHON_PID" 2>/dev/null || true
  wait "$PYTHON_PID" 2>/dev/null || true
}

trap cleanup INT TERM EXIT

# Start Express API (binds 0.0.0.0:$PORT, runs embedded outbox worker)
node --max-old-space-size=384 /app/backend/dist/server.js &
NODE_PID=$!

# Wait for Node process; if either exits, tear down cleanly
wait "$NODE_PID"
EXIT_CODE=$?
cleanup
exit "$EXIT_CODE"
