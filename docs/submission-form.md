# Devpost submission draft

Category: **Automotive & Mobility**. Deadline: 2026-12-15, 2:00 pm ET.

Every `[FILL FROM evidence/<file>]` is replaced with the measured value from that file before submitting; `evidence/README.md` lists each file and the value to read from it. Nothing measured is claimed before it is measured.

## Project name

Replug

## Tagline

When a car fails to start charging at a working charger, Replug retries smarter, with an AI planner on a strict deadline and fixed safety checks on QNX.

## Inspiration

At working DC fast chargers in California, 6.0% of charging attempts still fail (California Energy Commission, CEC-600-2026-034, 1,754 ports tested). The report says these failures are most often due to communication between the car and the charger, or payment. The usual fix is for the driver to unplug and try again.

The US ChargeX consortium wrote a recipe for retrying automatically, called Seamless Retry: a table of 74 failure types, each with one fixed action. Its authors say that a "case-by-case" approach is future work. We wanted to build that next step, in a way a carmaker could trust: the smart part may help, but it can never make charging less safe or slower.

## What it does

When a charging session fails to start, Replug, running in the car's charging controller, decides the next try. Two parts work with no network at all: a hard deadline enforced by QNX, and fixed C safety checks. The AI is an optional layer on top. Step by step, Replug:

- Checks the failure against ChargeX's table. Hard faults (a welded contactor, lost ground, an isolation failure) end the episode at once. The AI is never asked.
- Otherwise asks an AI planner for a better retry plan, using what the car knows: the failure, whether the charger is AC or DC, which protocols already failed there, and past sessions at this charger.
- Gives the AI up to 8.0 seconds. The car waits about 5 seconds between attempts anyway, and in our live run the AI answered in under 4 seconds every time, so it added no waiting time. If it is ever slower, the retry starts at most about 3 seconds later than usual, still inside the standard's 10 second limit.
- Runs every plan, from the AI or the table, through fixed C safety checks. Examples: no DIN at an AC charger, no Plug & Charge without TLS, no settings outside the standard's limits, and no repeating settings that already failed twice.
- Uses the standard table plan if the AI is late, wrong or unavailable.

Results on our 10-fault test set, where the standard table picks the wrong retry:

- Table plus AI fixed 10 of 10, including all 5 held-out faults.
- The best-effort table fixed 2 of 10. The table exactly as ChargeX wrote it fixed 0 of 10.
- Control regressions: 0. Unsafe plans accepted: 0.
- Median AI answer time: 2529 ms (p95 6801 ms), from 30 live calls. Deadline accuracy on QNX: [FILL FROM evidence/deadline-slog2.txt] ms from 8.0 s, measured in a VMware guest, not car hardware.
- This is one live run of the test set (2026-11-29), not an average of many.

## How we built it

- **Target (QNX 8.0, x86_64 VMware guest):**
  - `evccd` is a resource manager at `/dev/evcc` that owns the session at priority 40.
  - It hands failure jobs to a planner process at priority 10 by replying to the planner's waiting request, so evccd never blocks on the planner. The planner is a relay: the model call itself runs on a host computer, and the planner posts back the plan it gets.
  - If the planner is killed while it waits, evccd's unblock handler releases it with `EINTR`, so a dead planner never holds evccd's planner slot. Day-1 probe step 8 result: [FILL FROM evidence/probe-output.txt].
  - The deadline is a `timer_create()` pulse on evccd's own channel. The QNX docs say that `TimerTimeout()` cannot bound a call to a server that sets `_NTO_CHF_UNBLOCK`, so we designed around it. Day-1 probe step 4 checks that prediction on the real kernel: [FILL FROM evidence/probe-output.txt].
  - Logging uses slog2. A security policy keeps the planner away from the charging hardware device.
- **Portable core (C11):** the ChargeX table, the safety checks and the decision logic, with strict text formats for plans and context. The same code is unit-tested on macOS and cross-built with qcc.
- **Host tools (TypeScript, Node):**
  - a fault-scriptable charger simulator (message-level ISO 15118 / DIN over TCP)
  - the AI client: Claude `claude-opus-5-5`, recorded fixtures by default, live with an API key
  - a versioned prompt
  - the scorer that runs the kill check
- **Honest evaluation:**
  - 10 faults, split into a dev set (F01-F05) for prompt tuning and a held-out set (F06-F10).
  - 4 control cases the AI must not break.
  - Safety cases where unsafe plans must be rejected.
  - The pass/fail decision comes only from live runs, saved in `evidence/`.

## Challenges we ran into

- Finding an honest size for the problem. Most public figures mix broken chargers, payment and communication. We use only the CEC's measured rate at working chargers, and we say it includes payment failures.
- QNX's `TimerTimeout()` looked like the obvious deadline tool, but the docs say it does not protect the caller when the server handles unblock requests itself. We moved to a design where the safety-critical process never waits on the AI. The same flag means a killed client stays blocked until the server answers it, so evccd needed an unblock handler too.
- Open-source ISO 15118 stacks implement correct behavior. Replug needs chargers that misbehave on demand, so we wrote our own simulator and label it as message-level.
- Building for an x86_64 QNX target with no hardware, and keeping most of the work runnable on a Mac.

## Accomplishments that we're proud of

- The AI can never make a retry less safe: the deadline and the C checks hold whether the AI is fast, slow, wrong or offline. It can still pick a safe plan that fails where the table would have worked; the 4 control cases measure that, and the live run had 0 such regressions.
- A real, reproducible kill check with a held-out set, run live: it passed, with the AI fixing all 8 faults the best table gets wrong, 0 regressions and 0 unsafe plans accepted.
- QNX deadline measured on the target (VMware guest): [FILL FROM evidence/deadline-slog2.txt].

## What we learned

- QNX message passing gives precise control over who waits for whom. The safe pattern is to make the critical process reply, never send, to the less trusted one.
- A standard's table is a strong baseline. The AI's value is narrow and specific: using context the table cannot see.
- Measuring the problem honestly takes as long as building the fix.

## What's next for Replug

- Run against Josev and an EXI layer (libcbv2g) to move from a message-level to a wire-level simulation.
- Test on real hardware with a power-line modem and a test charger.
- Feed real field failure data into the per-charger history, which ChargeX's own report says is needed to measure how well retry works.
- Track the standards work that took over from ChargeX (IEC 61851-23, SAE J1772, ISO 15118).

## Built with

QNX SDP 8.0, QNX Neutrino RTOS, C11, qcc, TypeScript, Node.js, Claude (claude-opus-5-5) through the Anthropic TypeScript SDK, VMware Workstation, slog2.

## Links

- Code repository: [FILL: repo URL after the owner publishes it]
- Demo video: [FILL: video URL]
- Evidence files: `evidence/` in the repository
