# Devpost submission draft

Category: **Automotive & Mobility**. Deadline: 2026-12-15, 2:00 pm ET.

Every `[FILL FROM evidence/]` is replaced with the measured value from the Windows run before submitting. Nothing measured is claimed before it is measured.

## Project name

Replug

## Tagline

When a car fails to start charging at a working charger, Replug retries smarter, with an AI planner on a strict deadline and fixed safety checks on QNX.

## Inspiration

At working DC fast chargers in California, 6.0% of charging attempts still fail (California Energy Commission, CEC-600-2026-034, 1,754 ports tested). The report says these failures are most often due to communication between the car and the charger, or payment. The usual fix is for the driver to unplug and try again.

The US ChargeX consortium wrote a recipe for retrying automatically, called Seamless Retry: a table of 74 failure types, each with one fixed action. Its authors say that a "case-by-case" approach is future work. We wanted to build that next step, in a way a carmaker could trust: the smart part may help, but it can never make charging less safe or slower.

## What it does

When a charging session fails to start, Replug, running in the car's charging controller:

- Checks the failure against ChargeX's table. Hard faults (a welded contactor, lost ground, an isolation failure) end the episode at once. The AI is never asked.
- Otherwise asks an AI planner for a better retry plan, using what the car knows: the failure, whether the charger is AC or DC, which protocols already failed there, and past sessions at this charger.
- Gives the AI 3.0 seconds. The charger must wait at least 4 seconds between attempts anyway, so the AI adds no waiting time.
- Runs every plan, from the AI or the table, through fixed C safety checks. Examples: no DIN at an AC charger, no Plug & Charge without TLS, no settings outside the standard's limits, and no repeating settings that already failed twice.
- Uses the standard table plan if the AI is late, wrong or unavailable.

Results on our 10-fault test set, where the standard table picks the wrong retry:

- Table plus AI fixed [FILL FROM evidence/] of 10.
- The best-effort table fixed [FILL FROM evidence/] of 10.
- Control regressions: [FILL FROM evidence/]. Unsafe plans accepted: [FILL FROM evidence/].
- Median AI answer time: [FILL FROM evidence/] ms. Deadline accuracy on QNX: [FILL FROM evidence/] ms from 3.0 s.

## How we built it

- **Target (QNX 8.0, x86_64 VMware guest):**
  - `evccd` is a resource manager at `/dev/evcc` that owns the session at priority 40.
  - It hands failure jobs to a planner process at priority 10 by replying to the planner's waiting request, so evccd never blocks on the planner.
  - The deadline is a `timer_create()` pulse on evccd's own channel. We first measured that `TimerTimeout()` cannot bound a call to a server that sets `_NTO_CHF_UNBLOCK`, and designed around it.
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
- QNX's `TimerTimeout()` looked like the obvious deadline tool, but it does not protect the caller when the server handles unblock requests itself. We moved to a design where the safety-critical process never waits on the AI.
- Open-source ISO 15118 stacks implement correct behavior. Replug needs chargers that misbehave on demand, so we wrote our own simulator and label it as message-level.
- Building for an x86_64 QNX target with no hardware, and keeping most of the work runnable on a Mac.

## Accomplishments that we're proud of

- The AI can only make retries better, never less safe. The deadline and the C checks hold whether the AI is fast, slow, wrong or offline.
- A real, reproducible kill check with a held-out set, run live: [FILL FROM evidence/].
- QNX deadline measured on the target: [FILL FROM evidence/].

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
