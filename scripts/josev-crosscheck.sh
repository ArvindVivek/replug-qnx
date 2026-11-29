#!/usr/bin/env bash
# Cross-check for corpus case C03 (see docs/josev-crosscheck.md).
#
# Runs the open-source Josev ISO 15118 stack (Apache-2.0, github.com/ecog-io/iso15118)
# as a charger (SECC) that supports only DIN SPEC 70121 and ISO 15118-2, and drives
# it with a car (EVCC) three times on the loopback interface:
#   run 1: car offers only ISO 15118-20      -> expect Failed_NoNegotiation
#   run 2: car offers only ISO 15118-2       -> expect OK_SuccessfulNegotiation, session continues
#   run 3: car offers ISO 15118-2 and -20    -> expect OK_SuccessfulNegotiation (ISO 15118-2 picked)
#
# Needs: git, Java (any recent JRE/JDK on PATH), and Python 3.9 to 3.13 (Josev does
# not work on 3.14). Set PYTHON=/path/to/python3.13 to pick one. Network access to
# GitHub and PyPI. NIC (default lo0 on macOS) must have an IPv6 link-local address.
#
# NOT part of `make test`: it clones upstream source and starts network services.
# Upstream source is cloned into the directory you give, never into this repo.
#
# Usage: scripts/josev-crosscheck.sh <empty-or-new-work-dir>
# Exit code 0 only if all three runs show the expected result.

set -u

JOSEV_URL="https://github.com/ecog-io/iso15118"
JOSEV_COMMIT="f36c2b0d2c689224b02462fce0ff992f232f7d3a"
NIC="${NIC:-lo0}"
WORK="${1:?usage: $0 <work-dir>}"
mkdir -p "$WORK" || exit 2
WORK="$(cd "$WORK" && pwd)"
SRC="$WORK/iso15118"
VENV="$WORK/venv"
LOGS="$WORK/logs"
mkdir -p "$LOGS"

command -v git >/dev/null || { echo "git is required"; exit 2; }
command -v java >/dev/null || { echo "Java is required (the EXI codec is a Java program)"; exit 2; }
echo "java: $(java -version 2>&1 | head -1)"

# 1. Pick Python <= 3.13.
if [ -z "${PYTHON:-}" ]; then
  for c in python3.13 python3.12 python3.11 python3.10 python3.9; do
    if command -v "$c" >/dev/null; then PYTHON="$(command -v "$c")"; break; fi
  done
fi
[ -n "${PYTHON:-}" ] || { echo "No Python 3.9 to 3.13 found; set PYTHON=..."; exit 2; }
echo "python: $("$PYTHON" --version)"

# 2. Fetch the pinned Josev commit.
if [ ! -d "$SRC/.git" ]; then
  git init -q "$SRC" || exit 2
  git -C "$SRC" fetch -q --depth 1 "$JOSEV_URL" "$JOSEV_COMMIT" || exit 2
  git -C "$SRC" checkout -q FETCH_HEAD || exit 2
fi
echo "josev commit: $(git -C "$SRC" rev-parse HEAD)"

# 3. Virtual environment with Josev's runtime dependencies (versions from its pyproject.toml).
if [ ! -x "$VENV/bin/python" ]; then
  "$PYTHON" -m venv "$VENV" || exit 2
  # aiofile is a dev dependency upstream, but the EVCC imports it at start-up.
  "$VENV/bin/pip" install -q "environs>=14.1.0,<15" "cryptography==44.0.0" "pydantic==2.10.6" \
    "psutil>=6.1.1,<7" "py4j>=0.10.9,<0.11" "aiofile>=3.7.4" || exit 2
fi

# 4. Car (EVCC) configurations. DC, no TLS, external payment.
cat > "$WORK/evcc_iso20.json" <<'EOF'
{ "supportedProtocols": ["ISO_15118_20_DC"], "supportedEnergyServices": ["DC"],
  "isCertInstallNeeded": false, "useTls": false }
EOF
cat > "$WORK/evcc_iso2.json" <<'EOF'
{ "supportedProtocols": ["ISO_15118_2"], "supportedEnergyServices": ["DC"],
  "energyTransferMode": "DC_extended", "isCertInstallNeeded": false, "useTls": false,
  "chargeLoopCycle": 10 }
EOF
cat > "$WORK/evcc_both.json" <<'EOF'
{ "supportedProtocols": ["ISO_15118_20_DC", "ISO_15118_2"], "supportedEnergyServices": ["DC"],
  "energyTransferMode": "DC_extended", "isCertInstallNeeded": false, "useTls": false,
  "chargeLoopCycle": 10 }
EOF

# 5. Charger (SECC): DIN + ISO 15118-2 only, no TLS.
env NETWORK_INTERFACE="$NIC" PROTOCOLS=DIN_SPEC_70121,ISO_15118_2 SECC_ENFORCE_TLS=False \
  LOG_LEVEL=DEBUG PKI_PATH="$SRC/iso15118/shared/pki/" PYTHONPATH="$SRC" \
  "$VENV/bin/python" -m iso15118.secc.main > "$LOGS/secc.log" 2>&1 &
SECC_PID=$!
trap 'kill "$SECC_PID" 2>/dev/null; pkill -f "iso15118.evcc.main" 2>/dev/null' EXIT
sleep 6
grep -q "UDP server started" "$LOGS/secc.log" || { echo "SECC did not start; see $LOGS/secc.log"; tail -5 "$LOGS/secc.log"; exit 3; }

FAIL=0
# run_car <label> <config file> <expected response code>
run_car() {
  local label="$1" cfg="$2" want="$3" log="$LOGS/evcc-$1.log"
  env NETWORK_INTERFACE="$NIC" LOG_LEVEL=DEBUG EVCC_CONFIG_PATH="$cfg" \
    PKI_PATH="$SRC/iso15118/shared/pki/" PYTHONPATH="$SRC" \
    "$VENV/bin/python" -m iso15118.evcc.main > "$log" 2>&1 &
  local pid=$! n=0
  # The car exits by itself when the session ends; give it 45 s at most.
  while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 45 ]; do sleep 1; n=$((n + 1)); done
  kill "$pid" 2>/dev/null
  echo "== $label =="
  grep -h "Message to encode (ns=Namespace.SAP)\|Decoded message (ns=Namespace.SAP)" "$log" | cut -c1-330
  grep -h "Entered state" "$log" | sed 's/.*Entered state //' | uniq | tr '\n' ' '; echo
  if grep -q "\"ResponseCode\":\"$want\"" "$log"; then echo "RESULT $label: got $want (expected)"; else echo "RESULT $label: expected $want, NOT seen"; FAIL=1; fi
}

run_car "run1-iso20-only" "$WORK/evcc_iso20.json" "Failed_NoNegotiation"
run_car "run2-iso2-only" "$WORK/evcc_iso2.json" "OK_SuccessfulNegotiation"
run_car "run3-both" "$WORK/evcc_both.json" "OK_SuccessfulNegotiation"

# The success runs must get past the handshake into the session.
for r in run2-iso2-only run3-both; do
  grep -q "Entered state SessionSetup" "$LOGS/evcc-$r.log" || { echo "RESULT $r: never reached SessionSetup"; FAIL=1; }
done
echo "SECC side:"
grep -h "Reason:" "$LOGS/secc.log" | cut -c1-200
echo "logs in $LOGS"
exit "$FAIL"
