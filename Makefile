# Replug build. GNU make 3.81 compatible.
#
#   make test           Mac gate: C unit tests, TS typecheck, TS tests, fixture kill check
#   make killcheck      fixture-mode kill check (tests the harness, not the AI)
#   make killcheck-live live AI kill check (needs ANTHROPIC_API_KEY; run on Windows)
#   make qnx            cross-build core, tool and probe for QNX 8.0 x86_64 (Windows only)

CC      ?= cc
CFLAGS  := -std=c11 -Wall -Wextra -Werror -O2
BUILD   := build
NODE    := node --disable-warning=ExperimentalWarning
TSC     := node_modules/.bin/tsc

CORE_SRC := target/core/rp_table.c target/core/rp_check.c target/core/rp_decide.c target/core/rp_text.c
CORE_HDR := target/core/rp_core.h

.PHONY: all test c-test ts-typecheck ts-test killcheck killcheck-live qnx clean

all: $(BUILD)/rp_tool $(BUILD)/test_core

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/rp_tool: $(CORE_SRC) $(CORE_HDR) target/tools/rp_tool.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ target/tools/rp_tool.c $(CORE_SRC)

$(BUILD)/test_core: $(CORE_SRC) $(CORE_HDR) tests/c/test_core.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ tests/c/test_core.c $(CORE_SRC)

c-test: $(BUILD)/test_core
	./$(BUILD)/test_core

node_modules/.bin/tsc:
	npm install --no-audit --no-fund

ts-typecheck: $(TSC)
	$(TSC) --noEmit -p tsconfig.json

ts-test: $(BUILD)/rp_tool
	$(NODE) --test 'tests/ts/*.test.ts'

killcheck: $(BUILD)/rp_tool
	$(NODE) host/score/score.ts --mode fixture

killcheck-live: $(BUILD)/rp_tool
	$(NODE) host/score/score.ts --mode live --out evidence/killcheck-live.json

test: c-test ts-typecheck ts-test killcheck

# ---- QNX (Windows host with the QNX SDP 8.0 environment sourced) ----------
QCC        ?= qcc
QNX_TARGET_FLAGS := -Vgcc_ntox86_64
QNX_BUILD  := $(BUILD)/qnx

qnx:
	@command -v $(QCC) >/dev/null 2>&1 || { echo "qcc not found: run qnxsdp-env first (QNX SDP 8.0, Windows host)"; exit 1; }
	mkdir -p $(QNX_BUILD)
	$(QCC) $(QNX_TARGET_FLAGS) -std=c11 -Wall -Wextra -Werror -O2 -o $(QNX_BUILD)/rp_tool target/tools/rp_tool.c $(CORE_SRC)
	$(QCC) $(QNX_TARGET_FLAGS) -std=gnu11 -Wall -Wextra -O2 -o $(QNX_BUILD)/replug_probe probes/replug_probe.c -lslog2
	@echo "built $(QNX_BUILD)/rp_tool and $(QNX_BUILD)/replug_probe"

clean:
	rm -rf build
