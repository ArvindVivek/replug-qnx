# Replug research notes

Research cutoff: 2026-11-28. Every number below has a source in the list at the end. Each claim is marked **Verified** (we read the primary source, or a direct quote of it) or **Inferred** (our own arithmetic or judgment). Analyst market figures are estimates, not measurements.

## 1. The problem: plug-ins that fail at a working charger

A driver plugs in, the charger and car fail to agree, and the session never starts. The usual fix is to unplug and plug in again, or to give up and drive to another station. Replug automates that retry from the car side and makes each retry smarter than the last.

### How big the addressable slice is

We claim only the slice that ChargeX Seamless Retry targets: sessions that fail to start at a charger that works. Broken or offline chargers are out of scope, because no retry can fix them.

| Figure | Value | Status | Source |
|---|---|---|---|
| Public charging visits that failed (US, Jan-Jun 2025) | 14% | Verified (press release, 7,428 owners surveyed) | J.D. Power 2025 EVX |
| Share of those failures caused by out-of-service or broken chargers | 60% | Verified through press coverage; jdpower.com returned 403 to us | J.D. Power 2025 EVX |
| Failed visits at a charger that was not out of service | at most 14% x 40% = **5.6% of visits** | Inferred | our arithmetic |
| Failed visits in the 2026 study | 12% (down from 14%) | Verified (press coverage); no out-of-service share published | J.D. Power 2026 EVX |
| Successful Charge Attempt Rate (SCAR), DC fast ports, California | 94.0%, so **6.0% of attempts at operational DCFC ports failed** | Verified | CEC-600-2026-034 |
| SCAR, Level 2 ports, California | 93.1% | Verified | CEC-600-2026-034 |
| Operational Rate, DCFC / L2 | 96.4% / 96.2% | Verified | CEC-600-2026-034 |
| SCAR for DCFC in prior studies | 77% to 86% | Verified (as cited by the CEC report) | CEC-600-2026-034, Appendix A |
| First-attempt success across more than 100,000 sessions and 2,400 chargers | about 71%, against 98.7-99% uptime | Verified through press coverage | ChargerHelp 2025 reliability report |
| Failure rate that ChargeX Seamless Retry itself reports | **none** | Verified: the report contains no failure rates | ChargeX Seamless Retry report |

How to read these:

- **5.6% is an upper bound.** The 40% of failures that were not out-of-service chargers also includes payment, app and account problems, which a protocol retry cannot fix.
- The CEC figure is a cleaner measure of the same slice. UC Davis staff plug-in tested 1,754 DCFC ports (and 1,817 L2 ports) from January 2024 to February 2026. In the report's words, failures at operational ports "are most often due to failures in communication between the EV and the charging port or payment system failures." Even there, the communication share is not split out from payment.
- **We do not claim a single exact percentage that Replug fixes.** The honest statement is: "roughly 1 in 17 attempts at a working DC fast charger fails (CEC, California), most often due to communication or payment; Replug targets the communication part."
- The gap between uptime (about 99%) and first-attempt success (about 71%) in the ChargerHelp data is the same story from another angle: the charger is up, and the session still fails.

## 2. ChargeX Seamless Retry: what exists today

ChargeX was a US Department of Energy consortium (INL, NREL and ANL with industry members). Its Seamless Retry report (December 2024, V2) specifies how an EV and a charger can retry a failed session automatically, without the driver unplugging. **Verified** from the INL-hosted copy of the report.

### Mechanism

- A failed attempt is an error or timeout after the control pilot enters state B2 (5% duty cycle).
- To retry, the charger returns the pilot to state B1 and holds it there (the "dwell"), which resets the session as if the cable had been replugged.
- Requirements are numbered SR-02B-01..07 (EVSE side) and SR-02C-01..09 (EV side).

### Timers

| Timer | Min | Typical | Max | Note |
|---|---|---|---|---|
| TT_SR_B1_dwell | 4 s | 5 s | 10 s | IEC 61851-1 Table A.6 sets a 3 s floor |
| TT_SR_session | 160 s | | 610 s | total time allowed for the retry episode |

Replug's 3.0 s AI deadline sits inside the 4 s minimum dwell, so the AI never adds waiting time the driver would notice.

### Hard exits (never retry)

Loss of the proximity pilot, the control pilot or protective earth; isolation failure; overvoltage; overcurrent; welded contactors; or the retry count reached. Also the common rule from Appendix C: "No retry if at least 2 consecutive sessions (1 auto retry) fail due to the same reason."

### Table 2 fallbacks (change something on the retry)

- TLS to no TLS.
- ISO 15118-20 to ISO 15118-2 to DIN 70121, for protocol-specific sequence errors or timeouts.
- Plug & Charge (PnC) to External Identification Means (EIM, such as an app or RFID card).

### Appendix C failure table

Appendix C lists **74 failure rows**, grouped as pre-HLC errors and timeouts (SLAC, TLS, TCP, SDP), V2G communication errors, handshake errors, miscellaneous timeouts, proximity pilot / PE / control pilot faults, and electrical safety faults. Our count: **49 rows say retry (Y) and 25 say no retry (N).**

- N rows: 41 (Seamless Retry session timeout), 42-46, 50, 55-63, 65, 66, 68-74 (including welded contactors and EVSE malfunction).
- Most Y rows say "plain retry". A few name a specific change:
  - row 1 (PLC not found): longer dwell in B1
  - rows 7 and 27 (TLS setup and certificate errors): retry without TLS
  - row 23 (FAILED_NoNegotiation): prioritize DIN, or the lower ISO 15118-2 version
  - row 26 (failed authorization): prompt for a different method
  - row 28 (contract certificate error): retry with EIM
  - rows 11-13, 18-19 and 31-40: one-off increased timeouts. **The report gives no number for "increased"**, so Replug's table uses 2x and reports how sensitive the score is to that choice.
  - row 54 (unsupported CP state): prompt for a different station

### The opening Replug fills

The report itself names the gap:

- "Seamless retry can be further enhanced by either side (EV or EVSE) implementing the mechanism with a more discriminating approach. Providing details on these additional enhancements is outside the scope of this document."
- "Future work could improve the proposed seamless retry mechanism by providing case-by-case guidance for detecting and handling specific failure types."
- "Gathering field data to characterize the efficacy of this method would also help to steer further improvements."

The table maps one failure code to one fixed action. It cannot use what else the car knows: which protocols this charger already failed, whether it is AC or DC, how long its backend took last time, or that the same settings already failed twice. Replug keeps the table as the safe default and asks an AI planner for a better plan inside the dwell, with fixed C checks deciding whether that plan may run.

### Status of ChargeX

ChargeX concluded in September 2025. Its overview of 9/30/25 hands the work off to standards bodies: IEC 61851-23, SAE J1772 and ISO 15118. **Verified.** Seamless Retry is therefore a published recommended practice heading into standards, not a certified feature we can test against. Replug follows the report as written and says so.

## 3. Protocol facts used by the safety checks

**Verified** from the standards' public descriptions and the open-source stacks listed below.

- DIN SPEC 70121 is DC only. It has no TLS and no Plug & Charge.
- ISO 15118-20 requires TLS.
- ISO 15118-2 Plug & Charge requires TLS. ISO 15118-2 with EIM may run without TLS.
- The EV offers protocols in the SupportedAppProtocol handshake by namespace, highest priority first. Replug's "protocol" setting means the highest protocol offered; lower ones are offered too.
- CharIN's January 2026 guideline on authorization timeouts recommends 140 s for the authorization Ongoing timeout.

### Timeouts the design depends on

The ISO 15118-2 and DIN SPEC 70121 texts are paywalled and we did not read them. Each value below is **Verified as implemented** in an open-source stack, with the file it comes from, and **Unverified against the standard text**. Josev's files cite the standard clauses they follow (DIN SPEC 70121 sections 9.6.2 and 9.6.5.5, Tables 75 and 77). Checked 2026-11-28 against Josev `main` at commit f36c2b0 (the repo moved from SwitchEV to ecog-io).

| Timeout | DIN SPEC 70121 | ISO 15118-2 | Simulator | Where Replug uses it | Source |
|---|---|---|---|---|---|
| SDP response wait, per request | 0.25 s | 0.25 s | 0.25 s | row 13 (SDP timeout) | Josev `shared/messages/timeouts.py` (`SDP_REQ`) |
| SDP requests before giving up | 50 | 50 | 50 | row 13 | Josev `evcc/comm_session_handler.py` (`SDP_MAX_REQUEST_COUNTER = 50`, "up to 49 retries") |
| SupportedAppProtocol response | 2 s | 2.0 s | not modeled separately | row 23 (handshake) | Josev `din_spec/timeouts.py`, `shared/messages/timeouts.py` |
| Communication setup (EVCC) | 20 s | 20 s | 20 s | rows 27, 28 (TLS, contract certificate) | Josev `din_spec/timeouts.py`, `shared/messages/timeouts.py` |
| Communication setup (SECC performance time) | not listed | 18 s | not modeled | none | EVerest `modules/EVSE/EvseV2G/v2g.hpp` (`V2G_COMMUNICATION_SETUP_TIMEOUT 18000`, citing V2G2-723) |
| Ongoing (EVCC, authorization loop) | not listed | 60 s | 60 s | row 31 (authorization timeout) | Josev `shared/messages/timeouts.py` (`V2G_EVCC_ONGOING_TIMEOUT`) |
| Sequence (SECC) | 60 s | 60 s | not modeled | none | Josev `din_spec/timeouts.py`; EVerest `V2G_SEQUENCE_TIMEOUT_60S`, citing V2G2-443 |
| CableCheck (EVCC) | 40 s | 40 s | 40 s | row 39 (CableCheck timeout) | Josev `din_spec/timeouts.py` and `iso15118_2/timeouts.py` (`V2G_EVCC_CABLE_CHECK_TIMEOUT = 40`) |
| PreCharge (EVCC) | 7 s | 7 s | not modeled | none | same files (`V2G_EVCC_PRE_CHARGE_TIMEOUT = 7`) |
| Per-message request/response | 2 s (CurrentDemand 0.25 s) | 2 s, 5 s for certificate, payment details and PowerDelivery (CurrentDemand 0.25 s) | not modeled | none | same files |

What this means for Replug:

- The design does not depend on any value being exact. A plan's `timeout_pct` (100 to 300%) scales the four simulated timeouts above, and the corpus faults are set well past them (for example CableCheck takes 95 s against a 40 s timeout). **Inferred.**
- The 3.0 s AI deadline does not depend on any of these values. It depends only on the 4 s minimum B1 dwell from the Seamless Retry report (section 2).
- CharIN recommends 140 s for the authorization Ongoing timeout (above), against Josev's 60 s. Fault F10 (authorization takes 130 s) sits between the two values on purpose.

**These are simulation parameters, not claims about any real charger or EV.**

### EU AFIR: what the 2027 ISO 15118-20 rule covers

**Verified** from the Official Journal text of Commission Delegated Regulation (EU) 2025/656 (we read the Spanish-language edition; the English EUR-Lex page would not load for us), Annex, point 5, which replaces point 2.1 of Annex II to AFIR, Regulation (EU) 2023/1804:

- **2.1.1:** every publicly accessible AC and DC recharging point, for light and heavy EVs, installed or renovated from **8 January 2026** must comply with at least EN ISO 15118-1 to -5 (including 15118-2:2016).
- **2.1.2:** every publicly accessible AC and DC recharging point installed or renovated from **1 January 2027** must comply with at least **EN ISO 15118-20:2022**. Where such a point offers automatic authentication and authorization, such as Plug & Charge, it must comply with **both** 15118-2:2016 and 15118-20:2022.
- **2.1.3:** private AC and DC recharging points installed or renovated from 1 January 2027 must comply with EN IEC 61851-1 (mode 2) or EN ISO 15118-20 (modes 3 and 4).

So the sources that disagree are both partly right. The ISO 15118-20 rule covers **all** new or renovated public chargers, not only those offering Plug & Charge. Plug & Charge chargers additionally have to keep ISO 15118-2. Existing chargers do not have to be retrofitted.

Why it matters for Replug (**Inferred**): from 2027, EU fleets will mix -20 chargers, -2 chargers and older EVs. Namespace and TLS mismatches, such as rows 23 and 27 in Appendix C, become more common, not less. Replug does not claim AFIR compliance.

**Unverified:** how compliance will be tested. Conformance test parts for -20 are reported as unresolved, and DG MOVE set up a working group in September 2026 to write Q&A guidance (AMPECO policy summary, not the regulation).

## 4. Simulator survey

| Project | What it is | License | Status (checked 2026-11) | Fit |
|---|---|---|---|---|
| Josev (SwitchEV/iso15118) | Python EVCC and SECC, DIN / -2 / -20 | Apache-2.0 | v0.31.2, last commit 2026-11-16. Fails to install on Python 3.14 (pydantic-core 2.27.2); resolves on Python 3.13. Needs Java for EXI. SDP is IPv6 link-local only. | Optional cross-check |
| libcbv2g (EVerest) | Pure C EXI codec for DIN / -2 / -20 | Apache-2.0 | Last commit 2026-10-28; builds on macOS | Optional EXI layer |
| EVerest everest-core | Full charger stack | Apache-2.0 | Linux only | Too heavy for a Mac-first, no-hardware build |
| libiso15118 (EVerest) | C++ ISO 15118-20 | Apache-2.0 | Archived | No |
| RISE-V2G | Java EVCC and SECC | MIT | Older | No |
| OpenV2G | C EXI codec | LGPL-3.0 | Older | License mixing risk |
| pyPLC | Python PLC / V2G for real hardware | GPL-3.0 | Active | License incompatible with Apache-2.0 distribution |

**Choice: our own TypeScript charger simulator (`host/sim/charger.ts`), Apache-2.0.** Reasons:

- Replug needs faults on demand ("this charger's parser rejects the -20 namespace", "CableCheck takes 95 s", "voltage sags above 55% current"). Off-the-shelf stacks implement correct behavior; scripting precise misbehavior into them is more work than modeling it.
- It runs on the Mac with nothing to install beyond Node, and on Windows the same way.
- Messages travel over IPv4 TCP with a V2GTP header and a manufacturer-specific payload type, with text bodies at the message level. This is labeled honestly in the demo: "message-level simulation; EXI optional via libcbv2g."
- Each simulated charger behavior is based on a failure class reported in ChargeX Appendix C or public testing reports. The specific numbers (95 s CableCheck, 125 A limit) are our test parameters, not measurements of a named charger.

## 5. QNX notes that shaped the design

**Verified** from the QNX 8.0 C library reference (URLs in design.md).

- `TimerTimeout()` sets a one-shot kernel timeout on the next blocking call. It looks like the natural way to bound a `MsgSend()` to the AI planner.
- **But if the server's channel was created with `_NTO_CHF_UNBLOCK`, a timeout on the reply-blocked state only sends the server an unblock pulse. The client stays blocked until the server replies.** A misbehaving or stalled planner could hold evccd past the deadline.
- Replug therefore never makes evccd block on the planner. evccd arms its own deadline with `timer_create()` and a `SIGEV_PULSE` sigevent on its own channel, hands the job to the planner by replying to the planner's pending request (a reply never blocks), and takes whichever arrives first: the plan or the deadline pulse. A late plan is rejected with `MsgError()`.
- The day-1 probe (`probes/replug_probe.c`) measures both behaviors on the real VM before we rely on them. See day1-probes.md.

## 6. Crowding

**Verified** on 2026-11-28:

- GitHub search for QNX together with EV charging, ISO 15118 or seamless retry: 0 repositories.
- Devpost search for "qnx 15118" and "seamless retry": 0 projects. The QNX hackathon gallery has no charging-retry entry as of this date.

**Inferred:** the idea is uncrowded in this hackathon, but EV makers and charger vendors surely work on retry logic in private. We claim novelty only for the open implementation on QNX with a deadline-bounded AI planner.

## 7. Market context

These are **analyst estimates**, quoted only for context and not used in any claim about Replug's impact.

- EV charging management software platforms: GMI puts the market at $3.4B in 2025 rising to $31.5B in 2035. IMARC puts it at $1.97B in 2025 rising to $22.87B in 2034. The two firms disagree by almost 2x, which is normal for this kind of estimate.
- **Verified** (AFDC station counts): 81,144 public DC fast charging ports in the US.
- **Verified, with a caveat** (IEA Global EV Outlook 2026, released 2026-05-20): global electric car sales grew about 20% in 2025 to **more than 20 million**, about one in four new cars sold. The IEA forecasts 23 million (28% of car sales) for 2026. The caveat is that iea.org returned 403 to our direct fetch, so we read this through the IEA page text as indexed by search, plus press coverage. The IEA's Global Energy Review 2026 rounds the same year to about 21 million.
- **Inferred:** at 6.0% failed attempts per DCFC visit, even a modest cut in failed starts saves many driver-hours a year. We do not put a number on this, because we have no field data on how many failures Replug would fix.

## 8. Sources

Problem size:

- J.D. Power, 2025 U.S. Electric Vehicle Experience (EVX) Public Charging Study, press release: https://www.jdpower.com/business/press-releases/2025-us-electric-vehicle-experience-evx-public-charging-study
- Same release on Business Wire: https://www.businesswire.com/news/home/20250813555873/en
- Coverage confirming the 14% and 60% figures: https://www.cars.com/articles/reliability-of-public-ev-charging-infrastructure-improving-j-d-power-finds-514244 and https://www.utilitydive.com/news/jd-power-ev-charging-reliability-improves/759018/
- J.D. Power 2026 EVX (12%): https://gcn.com/public-fast-chargers-hit-percent-failure/22042/
- California Energy Commission, CEC-600-2026-034 (SCAR, Operational Rate): https://www.energy.ca.gov/sites/default/files/2026-11/CEC-600-2026-034.pdf
- ChargerHelp 2025 reliability report, as reported by FreightWaves: https://www.freightwaves.com/?p=566413
- AFDC station counts: https://afdc.energy.gov/stations/states

ChargeX:

- Seamless Retry report, Dec 2024 V2 (INL copy; the nrel.gov copy did not resolve for us): https://inl.gov/content/uploads/2024/03/ChargeX-report_Seamless-Retry_Dec2024_V2.pdf
- NREL report number for the same document: https://www.nrel.gov/docs/fy25osti/91461.pdf
- ChargeX overview and handoff, 9/30/25: https://inl.gov/content/uploads/2023/07/ChargeX-Consortium-Overview-and-Accomplishments-9-30-25.pdf
- DriveElectric summary: https://driveelectric.gov/news/seamless-retry
- ChargeX communications reliability for VGI, Feb 2026: https://inl.gov/content/uploads/2023/07/ChargeX_Communications-Reliability-for-VGI_Feb2026.pdf

Protocols:

- CharIN guideline for authorization timeout, 2026-01-14: https://www.charin.global/media/pages/technology/knowledge-base/d21eddb86e-1771503738/20260114_guidelines_for_authorization_timeout.pdf
- CharIN position paper on ISO 15118 under AFIR, 2026-08-03: https://www.charin.global/media/pages/technology/knowledge-base/8ecf73210e-1785852559/20260803_position_paper_clarifying_iso_15118_implementation_under_afir_v2.pdf
- Delegated Regulation (EU) 2025/656, EUR-Lex (English): https://eur-lex.europa.eu/eli/reg_del/2025/656/oj/eng
- The same regulation, Official Journal PDF that we read (Spanish edition, BOE mirror): https://www.boe.es/doue/2025/656/L00001-00010.pdf
- AMPECO, September 2026 EV charging policy update (compliance testing status): https://www.ampeco.com/blog/september-2026-ev-charging-policy-update/

Timeout sources:

- Josev timeouts (shared, ISO 15118-2 and -20): https://github.com/ecog-io/iso15118/blob/f36c2b0/iso15118/shared/messages/timeouts.py
- Josev ISO 15118-2 timeouts: https://github.com/ecog-io/iso15118/blob/f36c2b0/iso15118/shared/messages/iso15118_2/timeouts.py
- Josev DIN SPEC 70121 timeouts: https://github.com/ecog-io/iso15118/blob/f36c2b0/iso15118/shared/messages/din_spec/timeouts.py
- Josev SDP retry count: https://github.com/ecog-io/iso15118/blob/f36c2b0/iso15118/evcc/comm_session_handler.py
- EVerest EvseV2G timeouts: https://github.com/EVerest/everest-core/blob/main/modules/EVSE/EvseV2G/v2g.hpp

Simulators:

- Josev: https://github.com/SwitchEV/iso15118
- libcbv2g: https://github.com/EVerest/libcbv2g
- cbexigen (the libcbv2g generator): https://github.com/EVerest/cbexigen
- EVerest everest-core: https://github.com/EVerest/everest-core
- libiso15118 (archived): https://github.com/EVerest/libiso15118
- RISE-V2G: https://github.com/SwitchEV/RISE-V2G
- OpenV2G: https://openv2g.sourceforge.net/
- pyPLC: https://github.com/uhi22/pyPLC

Market (analyst estimates):

- GMI: https://www.gminsights.com/industry-analysis/ev-charging-management-software-platform-market
- IMARC: https://www.imarcgroup.com/ev-charging-management-software-platform-market
- IEA Global EV Outlook 2026, executive summary: https://www.iea.org/reports/global-ev-outlook-2026/executive-summary
- IEA Global Energy Review 2026, electric vehicles: https://www.iea.org/reports/global-energy-review-2026/technology-electric-vehicles
- Electrek coverage of the Outlook, 2026-05-19: https://electrek.co/2026/05/19/iea-global-ev-sales-headed-for-another-record-year-despite-the-slowdown/

QNX: the full list of API pages is in [design.md](design.md).
