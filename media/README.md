# Media data

Chart and diagram data for the video and the submission page. Every CSV here
is written by `node scripts/media-data.mjs` from a file in `evidence/`; none
is typed in by hand. Rerun the script after `evidence/` changes.

| File | Chart or shot it feeds | Read from |
| --- | --- | --- |
| `killcheck-modes.csv` | Bar chart: faults fixed out of 10 by each retry mode (video S7) | `evidence/killcheck-live.json`, `reports[].outcomes` |
| `killcheck-cases.csv` | Table: one row per case and mode, with the live AI latency | `evidence/killcheck-live.json`, `reports[]` |
| `latency-live-summary.csv` | Two bars per model: p50 and p95 answer time, against the 8000 ms deadline | `evidence/latency-live.json`, `byModel.*.summary` |
| `latency-live-samples.csv` | Dot plot: the 30 live calls per model | `evidence/latency-live.json`, `byModel.*.samples` |
| `qnx-cases.csv` | Table: the 18 cases run end to end on the QNX guest | `evidence/qnx-cases.txt` |
| `qnx-deadline-runs.csv` | Dot plot: deadline error per run on QNX | `evidence/deadline-slog2.txt`, the `run N:` lines |
| `qnx-f01-timeline.csv` | Timeline of fault F01 on QNX (video S4): failure, plan, dwell, retry | `evidence/demo-slog2.txt`, the slog2 lines |
| `qnx-deadline-timeline.csv` | Timeline of the deadline demo (video S5): the 8000 ms bar, the late plan | `evidence/deadline-slog2.txt`, the slog2 lines of run 1 |
| `qnx-probe.csv` | Checklist: the 8 probe steps | `evidence/probe-output.txt` |
| `qnx-run-setup.txt` | Caption text: guest, QEMU version, host, load during each run | the headers of the four QNX files |
| `architecture.mmd` | Architecture diagram (video S3), Mermaid source | written by hand from `docs/design.md` |

What the numbers are:

- **The kill check and latency files are live model runs**, done once on
  the Mac on 2026-11-29. They are a single run, not an average.
- **The QNX files are from a QNX 8.0 guest** (QEMU with KVM, inside WSL2 on
  Windows 11, so nested under Hyper-V), not car hardware.
  `qnx-run-setup.txt` shows how busy the PC was. The QNX runs behind these files are
  replays with no model call; for the 10 faults the bridge sent the plans
  the model gave in the live pass on the guest (`evidence/qnx-live.txt`).
- In the timelines, `ms_since_plug_in` is read from slog2 timestamps, which
  have 1 ms resolution. Negative values are the startup lines.
