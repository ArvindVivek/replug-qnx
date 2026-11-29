# Josev cross-check (build-plan task 29)

Goal: check that our simulator's message model for the "charger rejects the ISO 15118-20
namespace" fault is realistic, by reproducing the same failure with an independent,
open-source ISO 15118 stack. Result: the failure and its fix reproduce. One part of our
model (rejecting the whole offer) does not come from Josev. See "What differs".

Reproduce with `scripts/josev-crosscheck.sh <work-dir>`. It is not part of `make test`.
The final script was run from an empty directory and exited 0.

## What we ran

- Stack: Josev (Apache-2.0), now at github.com/ecog-io/iso15118, version 0.31.2,
  commit `f36c2b0d2c689224b02462fce0ff992f232f7d3a` (branch main, 2026-11-16).
- Python 3.13.1 (Josev does not work on 3.14). Java: OpenJDK 23.0.2 (runs Josev's EXI codec).
- macOS, loopback interface `lo0` (IPv6 link-local `fe80::1%lo0`), no PLC modem, no Docker, no Redis.
- Charger (SECC) settings: `PROTOCOLS=DIN_SPEC_70121,ISO_15118_2`, `SECC_ENFORCE_TLS=False`,
  `NETWORK_INTERFACE=lo0`. Nothing else changed from defaults.
- Car (EVCC) settings, DC, no TLS, external payment: run 1 `supportedProtocols=[ISO_15118_20_DC]`;
  run 2 `[ISO_15118_2]`; run 3 `[ISO_15118_20_DC, ISO_15118_2]`.
- The same SECC process served all three runs.

## Corpus case

C03, "DC charger rejects the ISO 15118-20 namespace; DIN works" (`host/score/corpus.ts`,
charger `parserRejects: ['iso20']`, expected row 23). F01 is the AC variant of the same fault.
Josev has no "reject a namespace" switch. We reproduce the visible symptom the other way
round: the charger does not support -20 at all, and the car offers only -20.

## The two runs (plus one extra)

Run 1: car offers only ISO 15118-20. Session ends at the handshake.

```
EVCC  Message to encode (ns=Namespace.SAP): {"supportedAppProtocolReq": {"AppProtocol": [{"ProtocolNamespace": "urn:iso:std:iso:15118:-20:DC", ..., "Priority": 1}]}}
SECC  Message to encode (ns=Namespace.SAP): {"supportedAppProtocolRes": {"ResponseCode": "Failed_NoNegotiation"}}
SECC  Reason: SupportedAppProtocol negotiation failed.
EVCC  Decoded message (ns=Namespace.SAP): {"supportedAppProtocolRes":{"ResponseCode":"Failed_NoNegotiation","SchemaID":0}}
EVCC  states entered: SupportedAppProtocol (and nothing after it)
```

Run 2: same settings, car offers ISO 15118-2. Negotiation succeeds and the session runs to the end.

```
EVCC  ... "supportedAppProtocolReq" ... "ProtocolNamespace": "urn:iso:15118:2:2013:MsgDef", "VersionNumberMajor": 2, ... "Priority": 1
SECC  "supportedAppProtocolRes": {"ResponseCode": "OK_SuccessfulNegotiation", "SchemaID": 1}
EVCC  states entered: SupportedAppProtocol SessionSetup ServiceDiscovery PaymentServiceSelection
      Authorization ChargeParameterDiscovery CableCheck PreCharge PowerDelivery CurrentDemand
      PowerDelivery WeldingDetection SessionStop
```

Run 3 (extra): car offers both -2 and -20. The charger accepts and picks -2:
`"supportedAppProtocolRes":{"ResponseCode":"OK_SuccessfulNegotiation","SchemaID":1}`, then the same
full state sequence as run 2.

Verified: the three results above, from the logs the script prints. Run 2 and 3 ended with the
car asking to stop (`EV requested to terminate the communication session`), the normal end.

## What matches our simulator

Verified by comparing the logs with `host/sim/charger.ts`:

- The two namespace strings are identical: `urn:iso:std:iso:15118:-20:DC` and
  `urn:iso:15118:2:2013:MsgDef` (`NAMESPACE`, lines 62-66).
- The failure code is the same word, `Failed_NoNegotiation` (lines 142 and 148).
- The failure happens at the SupportedAppProtocol step, before SessionSetup, so nothing later
  in the session runs (our `done(false, 23)` returns at that point).
- The fix is the same: change the offered protocol and the session continues. Our model does
  this when the plan drops -20 (`offeredProtocols`, line 79).

## What differs

- Whole-offer rejection is not Josev behavior (verified). In run 3 the car offered -20 and -2
  together and the charger picked -2. Josev's SECC sorts the offer by the car's priority and takes
  the first protocol it supports, skipping the rest (`iso15118/secc/states/sap_states.py`,
  lines 62-88). Our `parserRejects` branch (line 141) fails the whole offer when -20 is in it,
  even if -2 or DIN is also offered. That is our model of a buggy charger parser. It is based
  on field reports (`docs/research.md`), not on Josev. Josev confirms the no-overlap case only,
  which maps to our `!selected` branch (lines 147-150).
- Protocol choice: ours picks the highest protocol offered (-20 first); Josev follows the car's
  `Priority` field (its EVCC ranked -2 first in run 3).
- Response detail: Josev's response carries `SchemaID` (0 on failure), which we do not model.
  The car logs `contains unmatched schema ID '0'` on failure; we have no equivalent line.
- Timing: our times are simulation parameters. Josev's failure took about 0.7 s from request to
  response, mostly Java codec start-up. Not a timing comparison.

## Limits

- Loopback only: no SLAC, no PLC modem, no CP duty cycle. SDP ran over IPv6 multicast on
  `lo0`, not a real link. Rows 1 and 13 are not exercised.
- TLS off on both sides (`useTls: false`). Rows 27 and 28 and the TLS path are not exercised.
- One fault only, and only its no-overlap form. The other 13 cases are untouched. This does not
  validate our timeout numbers or the EXI layer (our simulator has no EXI).
- Josev is a reference implementation, not a certified charger. Matching it shows our messages
  are plausible; it does not show real chargers behave the same.
- Josev's `aiofile` package is a dev dependency upstream but the EVCC needs it at start-up, so
  the script installs it. The script installs the runtime dependencies with pip, not Poetry.
