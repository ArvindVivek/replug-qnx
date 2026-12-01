# Devpost submission draft

Category: **Automotive & Mobility**. Deadline: 2026-12-15, 2:00 pm ET.

Every field below is ready to paste. Every measured value is in `evidence/`; `evidence/README.md` lists the file each one is read from. Two things are left for Arvind: the two links at the bottom, and the check in the next paragraph.

**QNX timing numbers:** taken on 2026-12-01 in the quiet-machine run (one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 virtual CPUs; no other guest running). The values marked *(recheck)* below were compared with the new files.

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
- Gives the AI up to 8.0 seconds. The car waits about 5 seconds between attempts anyway, and in our live test-set run the AI answered in under 4 seconds every time (slowest: 3668 ms), so it added no waiting time. When it is slower, the retry starts at most about 3 seconds later than usual, still inside the standard's 10 second limit.
- Runs every plan, from the AI or the table, through fixed C safety checks. Examples: no DIN at an AC charger, no Plug & Charge without TLS, no settings outside the standard's limits, and no repeating settings that already failed twice.
- Uses the standard table plan if the AI is late, wrong or unavailable.

Results on our 10-fault test set, where the standard table picks the wrong retry:

- Table plus AI fixed 10 of 10, including all 5 held-out faults.
- The best-effort table fixed 2 of 10. The table exactly as ChargeX wrote it fixed 0 of 10.
- Control regressions: 0. Unsafe plans accepted: 0.
- Median AI answer time: 2529 ms (p95 6801 ms), from 30 separate live calls. One of those 30 took 9761 ms, longer than the deadline; that is the case the deadline exists for.
- This is one live run of the test set (2026-11-29), not an average of many.

Measured on QNX 8.0 (an x86_64 guest under QEMU/KVM, not car hardware):

- All 18 test cases run end to end on the target with the security policy enforced, each with the same decisions as the reference run on the host. We also ran the 10 faults once on the target with the model answering live: 10 of 10 faults ended charging with source=AI, and the model answered in 2129 to 3545 ms (claude-opus-5-5, 8000 ms deadline, 10 calls, no retries). All other target runs replay those saved plans and answer times, with no model call.
- Deadline accuracy: with the planner held 10 seconds, the deadline fired 1 ms after 8000 ms in 10 of 10 runs (one guest, idle PC; the log timestamps have 1 ms resolution), and the late plan was refused every time.
- The C unit tests pass on the target: 183 of 183 and 289 of 289 checks. The decision core gives byte-identical output on QNX and on the host.

## How we built it

- **Target (QNX 8.0, x86_64 guest under QEMU/KVM in WSL2 on Windows 11):**
  - `evccd` is a resource manager at `/dev/evcc`. Its session thread and its deadline pulse run at priority 40.
  - It hands failure jobs to a planner process at priority 10 by replying to the planner's waiting request, so evccd never blocks on the planner. The planner is a relay: the model call itself runs on a host computer, and the planner posts back the plan it gets.
  - If the planner is killed while it waits, evccd's unblock handler releases it with `EINTR`, so a dead planner never holds evccd's planner slot. Our day-1 probe checks this on the real kernel (step 8): the killed client was reaped 10.7 ms after the `EINTR` reply. With the three programs, `pidin` shows the killed planner gone and a new planner finishing the next job.
  - The deadline is a `timer_create()` pulse on evccd's own channel. The QNX docs say that `TimerTimeout()` cannot bound a call to a server that sets `_NTO_CHF_UNBLOCK`, so we designed around it. Day-1 probe step 4 checks that prediction on the real kernel: the client stayed blocked 2000.9 ms past a 3000 ms timeout, until the server replied.
  - Logging uses slog2. After startup the daemons drop the process abilities they do not need.
  - A QNX security policy is enforced on the target (`mkqnximage --secpol=secure`), and each program runs under its own type. The planner's type may connect to evccd, the logger and the network stack, and nothing else. We checked the denial on the target: a process of the planner's type opens `/dev/evcc` but gets "Operation not permitted" on the charge-port device `/dev/cp0`, and only the charge-port type can attach `/dev/cp0`. All 18 cases pass under the policy. We wrote the rules for our three types from what `secpolgenerate` observed in development mode.
- **Portable core (C11):** the ChargeX table, the safety checks and the decision logic, with strict text formats for plans and context. The same code is unit-tested on macOS and Linux, cross-built with qcc, and unit-tested again on QNX.
- **Host tools (TypeScript, Node):**
  - a fault-scriptable charger simulator (message-level ISO 15118 / DIN over TCP)
  - the AI client: Claude `claude-opus-5-5`, recorded fixtures by default, live with an API key
  - a planner bridge for the QNX planner, with a live mode that saves each plan and a replay mode that sends the saved plans and answer times without calling a model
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
- Building for an x86_64 QNX target with no hardware, and keeping most of the work runnable on a Mac. VMware would not boot QNX on our Windows PC with Hyper-V on, so the target is a QEMU/KVM guest inside WSL2.
- The first run on QNX found what desk work could not: after dropping its abilities, the charge-port process could no longer open a socket, because io-sock needs its own ability (`network/jailroot`). And `pidin` showed that a resource manager thread runs at the priority of whoever sent the message, so "evccd runs at priority 40" had to become a precise statement about the session thread and the deadline pulse.

## Accomplishments that we're proud of

- The AI can never make a retry less safe: the deadline and the C checks hold whether the AI is fast, slow, wrong or offline. It can still pick a safe plan that fails where the table would have worked; the 4 control cases measure that, and the live run had 0 such regressions.
- A real, reproducible kill check with a held-out set, run live: it passed, with the AI fixing all 8 faults the best table gets wrong, 0 regressions and 0 unsafe plans accepted.
- The whole thing runs on QNX 8.0: 18 of 18 cases end to end on the target with the same decisions as the host, and the deadline fired within 1 ms of 8000 ms in 10 of 10 runs (one guest, idle PC, QEMU/KVM guest, not car hardware).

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

QNX SDP 8.0, QNX Neutrino RTOS, C11, qcc, TypeScript, Node.js, Claude (claude-opus-5-5) through the Anthropic TypeScript SDK, QEMU/KVM, WSL2, slog2.

## Links

- Code repository: [FILL: repo URL after the owner publishes it]
- Demo video: [FILL: video URL]
- Evidence files: `evidence/` in the repository
