# Replug build. GNU make 3.81 compatible.
#
#   make test           Mac gate: C unit tests, TS typecheck, TS tests, fixture kill check
#   make killcheck      fixture-mode kill check (tests the harness, not the AI)
#   make killcheck-live live AI kill check (needs ANTHROPIC_API_KEY; run on Windows)
#   make latency-live   Day 0 planner-call latency, 30 live calls per model (needs ANTHROPIC_API_KEY)
#   make qnx            cross-build core tool, probe and the three QNX programs (Windows only)

CC      ?= cc
CFLAGS  := -std=c11 -Wall -Wextra -Werror -O2
BUILD   := build
NODE    := node --disable-warning=ExperimentalWarning
TSC     := node_modules/.bin/tsc

CORE_SRC := target/core/rp_table.c target/core/rp_check.c target/core/rp_decide.c target/core/rp_text.c
CORE_HDR := target/core/rp_core.h
# Portable evcc layer: the state machine and text formats need only C11; evcc_net.c uses POSIX sockets.
EVCC_SRC := target/evcc/evcc_text.c target/evcc/evcc_state.c target/evcc/evcc_net.c
EVCC_HDR := target/evcc/evcc.h

.PHONY: all test c-test ts-typecheck ts-test killcheck killcheck-live latency-live qnx clean

all: $(BUILD)/rp_tool $(BUILD)/test_core $(BUILD)/test_evcc $(BUILD)/evcc_demo

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/rp_tool: $(CORE_SRC) $(CORE_HDR) target/tools/rp_tool.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ target/tools/rp_tool.c $(CORE_SRC)

$(BUILD)/test_core: $(CORE_SRC) $(CORE_HDR) tests/c/test_core.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ tests/c/test_core.c $(CORE_SRC)

$(BUILD)/test_evcc: $(EVCC_SRC) $(EVCC_HDR) $(CORE_SRC) $(CORE_HDR) tests/c/test_evcc.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ tests/c/test_evcc.c $(EVCC_SRC) $(CORE_SRC) -lpthread

# Mac twin of evccd + planner + cp-hal; host/demo/replay.ts and tests/ts/demo.test.ts drive it.
$(BUILD)/evcc_demo: $(EVCC_SRC) $(EVCC_HDR) $(CORE_SRC) $(CORE_HDR) target/tools/evcc_demo.c | $(BUILD)
	$(CC) $(CFLAGS) -o $@ target/tools/evcc_demo.c $(EVCC_SRC) $(CORE_SRC)

c-test: $(BUILD)/test_core $(BUILD)/test_evcc
	./$(BUILD)/test_core
	./$(BUILD)/test_evcc

node_modules/.bin/tsc:
	npm install --no-audit --no-fund

ts-typecheck: $(TSC)
	$(TSC) --noEmit -p tsconfig.json

ts-test: $(BUILD)/rp_tool $(BUILD)/evcc_demo
	$(NODE) --test 'tests/ts/*.test.ts'

killcheck: $(BUILD)/rp_tool
	$(NODE) host/score/score.ts --mode fixture

killcheck-live: $(BUILD)/rp_tool
	$(NODE) host/score/score.ts --mode live --out evidence/killcheck-live.json

# Spends money: 30 calls per model. Run once on Day 0 and apply the rule in docs/build-plan.md (R2).
latency-live: $(BUILD)/rp_tool
	$(NODE) host/ai/latency.ts --mode live --n 30 --out evidence/latency-live.json

test: c-test ts-typecheck ts-test killcheck

# ---- QNX (Windows host with the QNX SDP 8.0 environment sourced) ----------
QCC        ?= qcc
QNX_TARGET_FLAGS := -Vgcc_ntox86_64
QNX_BUILD  := $(BUILD)/qnx
QNX_CFLAGS := $(QNX_TARGET_FLAGS) -std=gnu11 -Wall -Wextra -O2 -Itarget/qnx -Itarget

qnx:
	@command -v $(QCC) >/dev/null 2>&1 || { echo "qcc not found: run qnxsdp-env first (QNX SDP 8.0, Windows host)"; exit 1; }
	mkdir -p $(QNX_BUILD)
	$(QCC) $(QNX_TARGET_FLAGS) -std=c11 -Wall -Wextra -Werror -O2 -o $(QNX_BUILD)/rp_tool target/tools/rp_tool.c $(CORE_SRC)
	$(QCC) $(QNX_TARGET_FLAGS) -std=gnu11 -Wall -Wextra -O2 -o $(QNX_BUILD)/replug_probe probes/replug_probe.c -lslog2
	$(QCC) $(QNX_CFLAGS) -o $(QNX_BUILD)/evccd target/qnx/evccd.c target/evcc/evcc_state.c target/evcc/evcc_text.c $(CORE_SRC) -lslog2
	$(QCC) $(QNX_CFLAGS) -o $(QNX_BUILD)/planner target/qnx/planner.c target/evcc/evcc_net.c target/evcc/evcc_text.c $(CORE_SRC) -lsocket -lslog2
	$(QCC) $(QNX_CFLAGS) -o $(QNX_BUILD)/cp_hal target/qnx/cp_hal.c target/evcc/evcc_net.c target/evcc/evcc_text.c $(CORE_SRC) -lsocket -lslog2
	@echo "built rp_tool, replug_probe, evccd, planner and cp_hal in $(QNX_BUILD)"

clean:
	rm -rf build
