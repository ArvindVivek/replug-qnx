# Replug demo video script

Target length: 2:45 (hard limit: under 3:00). Voiceover is read live or recorded over the screen capture.

Capture setup (Windows PC):

- Left: the QNX 8.0 VMware guest console, running `evccd`, the planner and `slog2info -w`.
- Right: a Windows terminal running the host tools (charger simulator, AI bridge, scorer).
- Record with OBS at 1920x1080, 30 fps. Use the terminal at 18 pt or larger so text is readable on a phone.

**Rule for numbers:** every number marked `[LIVE]` is filled in from the files in `evidence/` after the Windows run. Do not record narration with a number in it until that number exists in `evidence/`. If a result is worse than hoped, say the real number.

## Script

| Time | Shot | Voiceover |
|---|---|---|
| 0:00-0:15 | Title card "Replug". Then a still of a charging cable going into a car (CC0 stock or our own photo). | "You pull up to a fast charger. It works. You plug in, and nothing happens. Unplug, plug in, try again." |
| 0:15-0:35 | Slide: "6.0% of attempts at working DC fast chargers fail (CEC, California, 2026)" with the source line on screen. | "California's Energy Commission tested 1,754 fast-charging ports. At chargers that were working, 6 percent of attempts still failed, most often because the car and charger could not agree on how to talk, or because of payment. Replug goes after the talking part." |
| 0:35-0:55 | Slide: the ChargeX Seamless Retry table, with one row highlighted, then the quote "case-by-case guidance ... future work". | "The industry's ChargeX consortium wrote a recipe for retrying automatically: a table of 74 failure types, each with one fixed action. Its own authors say a smarter, case-by-case approach is future work. That is the gap." |
| 0:55-1:20 | Architecture diagram: cp-hal and evccd as resource managers, the planner at priority 10, the host AI bridge, the fixed C checks between them. Animate the 8.0 s deadline inside the 10 s maximum dwell, with the usual 2.5 s AI answer landing inside the 5 s wait. | "Replug runs on QNX in the car. The charging daemon, evccd, keeps the session safe at high priority. When a session fails, it asks a low-priority AI planner for a better plan, and it arms an 8-second deadline. The AI usually answers in about 2 and a half seconds, inside the 5 seconds the car waits anyway. Every plan passes fixed C safety checks before it can run. If the AI is late or wrong, the standard table runs." |
| 1:20-1:50 | Live demo, fault F01 (an AC charger that rejects ISO 15118-20). Left: evccd log. Right: simulator. Show the table's plan (DIN) being rejected by the check `REJECT_DIN_AT_AC`, then the AI plan (ISO 15118-2) passing and the session reaching energy transfer. | "Here the charger is AC and its software rejects the newest protocol. The table says: fall back to DIN. But DIN only works on DC chargers, so that retry would fail too. The AI reads the context, picks ISO 15118-2 instead, the checks pass, and charging starts. AI answer time: `[LIVE] ms`." |
| 1:50-2:05 | Live demo, deadline. Start the planner with an injected delay. Left: slog2 line "AI late, using table". Show the deadline firing time from the log. | "Now the AI is slow. At 8 seconds, `[LIVE] s` measured, the deadline fires, evccd logs 'AI late, using table', and the retry goes ahead with the standard plan. The late answer is refused. The driver never waits for the AI." |
| 2:05-2:20 | Live demo, unsafe plan. Feed a plan with Plug & Charge and TLS off. Show the verdict `REJECT_PNC_NEEDS_TLS`, then a hard-exit case (welded contactor) where the AI is never asked. | "And when a plan is unsafe, like Plug & Charge without encryption, the fixed checks reject it. For hard faults, like a welded contactor, the AI is never even asked. No retry, full stop." |
| 2:20-2:40 | Scorer output table in the terminal: modes none, naive retry, Appendix C table, best-effort table, table plus AI, against 10 faults and 4 controls. Highlight the two key lines. | "We scored Replug on 10 faults the table gets wrong, half of them held out from prompt tuning. Table plus AI fixed `[LIVE]` of 10, versus `[LIVE]` for the best version of the table we could build, with `[LIVE]` regressions on the control cases and `[LIVE]` unsafe plans accepted." |
| 2:40-2:50 | Closing card: "Replug. Open source, Apache-2.0." Repo link. | "Replug: the retry standard, made smarter, with QNX keeping it safe. It's open source." |

Spoken word count is about 380 words, which fits in 2:45 at a calm pace. Trim the 0:35-0:55 section first if the recording runs long.

## Shot list (capture order)

1. **S1 Title card.** Static image, made in any slide tool. No capture needed.
2. **S2 Problem slides.** Two slides: the CEC figure with its source, and the ChargeX table excerpt with the quote. Source lines must be visible.
3. **S3 Architecture diagram.** Exported from design.md's diagram. Optional 2 s animation of the deadline bar.
4. **S4 F01 live run.** Both windows side by side. Command: the scorer's single-fault demo mode for F01 in live mode. Keep the take where the AI latency is typical, and note the value in `evidence/`.
5. **S5 Deadline run.** Planner started with an injected delay longer than the 8 s deadline (`--delay-ms 10000`). The capture must show the slog2 "AI late, using table" line and the measured deadline time.
6. **S6 Unsafe plan run.** `rp_tool check` on the QNX guest with the unsafe plan file, then the hard-exit context through `rp_tool decide`.
7. **S7 Score table.** Full live kill-check output. The same text is saved in `evidence/` so judges can check it.
8. **S8 Closing card.** Static.

## Honesty checks before upload

- Every `[LIVE]` value is replaced with the real number from `evidence/`.
- The phrase "message-level simulation" appears on screen during S4, so no one thinks a real charger was used.
- The CEC figure is described as attempts at operational DC ports in California, not all charging everywhere.
- If the kill check failed (the AI fixed fewer than 2 of 10), the video says so and shows the deadline and safety story instead of a win claim.
