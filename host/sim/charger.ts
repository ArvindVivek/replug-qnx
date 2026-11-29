// Fault-scriptable charger (SECC) model.
//
// This is a message-level model of one charging session, not a protocol
// stack: each step is the request/response pair that matters for retry
// decisions, and each fault reproduces a failure class reported in the
// field (see docs/research.md). It does not encode EXI; that can be added
// later with libcbv2g (Apache-2.0) behind the same interface.
//
// All timeouts below are SIMULATION PARAMETERS chosen to be in the range of
// public implementations. They are not quotes from a standard.

export type Proto = 'din' | 'iso2' | 'iso20';
export const PROTOS_HIGH_TO_LOW: readonly Proto[] = ['iso20', 'iso2', 'din'];

export interface Plan {
  protocol: Proto; // highest protocol offered; lower ones the EV supports are offered too
  tls: boolean;
  auth: 'eim' | 'pnc';
  slac_dwell_ms: number;
  timeout_pct: number;
  current_cap_pct: number;
  give_up: boolean;
  driver_message: string;
}

export interface Ev {
  protocols: Proto[];
  pnc: boolean;
  requestA: number; // current the EV asks for when uncapped
}

export interface ChargerModel {
  evseId: string;
  evseType: 'dc' | 'ac';
  plcNeedsDwellMs?: number; // row 1 when the B1 dwell is shorter than this
  sdpIgnoresTls?: boolean; // row 13 when the EV asks for TLS in SDP
  tlsUntrustedRoot?: boolean; // row 27: EV cannot verify the charger certificate
  parserRejects?: Proto[]; // row 23 when any of these namespaces is offered
  broken?: Partial<Record<Proto, number>>; // selected protocol fails with this row
  contractCertExpired?: boolean; // row 28 with PnC
  pncBackendDown?: boolean; // row 31 with PnC: contract validation never answers
  authDelayS?: number; // row 31 when longer than the authorization timeout
  maxCurrentA?: number; // row 29 when the EV asks for more (buggy compatibility check)
  weldedContactor?: boolean; // row 72, a hard exit
  isolationLoss?: boolean; // row 69, a hard exit
  cableCheckS?: number; // row 39 when longer than the CableCheck timeout
  sagAboveA?: number; // row 64: voltage sags when current rises past this
}

// Simulation parameters (seconds at timeout_pct = 100).
export const SIM = {
  sdpTimeoutS: 0.25,
  sdpTries: 50,
  commSetupTimeoutS: 20,
  authTimeoutS: 60,
  cableCheckTimeoutS: 40,
  slacS: 2,
  stepS: 0.5,
  nominalV: 400,
} as const;

export const NAMESPACE: Record<Proto, (t: 'dc' | 'ac') => string> = {
  iso20: (t) => `urn:iso:std:iso:15118:-20:${t.toUpperCase()}`,
  iso2: () => 'urn:iso:15118:2:2013:MsgDef',
  din: () => 'urn:din:70121:2012:MsgDef',
};

export interface SessionResult {
  ok: boolean;
  gaveUp: boolean;
  row: number | null;
  hardExit: boolean;
  elapsedMs: number;
  deliveredA: number | null;
  selected: Proto | null;
  trace: string[];
}

export function offeredProtocols(ev: Ev, plan: Plan, evseType: 'dc' | 'ac'): Proto[] {
  const top = PROTOS_HIGH_TO_LOW.indexOf(plan.protocol);
  return PROTOS_HIGH_TO_LOW.filter(
    (p, i) => i >= top && ev.protocols.includes(p) && !(p === 'din' && evseType === 'ac'),
  );
}

const ROW_TEXT: Record<number, string> = {
  15: 'EXI decode error on the next response',
  20: 'response carries ResponseCode=FAILED_SequenceError',
  33: 'no SessionSetupRes before the communication setup timeout',
};

export function simulateSession(m: ChargerModel, ev: Ev, plan: Plan): SessionResult {
  const trace: string[] = [];
  let t = 0;
  const pct = plan.timeout_pct / 100;
  const at = () => `t=${t.toFixed(1)}s`;
  const done = (ok: boolean, row: number | null, extra: Partial<SessionResult> = {}): SessionResult => ({
    ok,
    gaveUp: false,
    row,
    hardExit: false,
    elapsedMs: Math.round(t * 1000),
    deliveredA: null,
    selected: null,
    trace,
    ...extra,
  });

  if (plan.give_up) {
    trace.push(`stop: driver told "${plan.driver_message}"`);
    return { ...done(false, null), gaveUp: true };
  }

  trace.push(`${at()} B1 dwell ${plan.slac_dwell_ms} ms, CP to B2 (5% duty)`);
  if (m.plcNeedsDwellMs !== undefined && plan.slac_dwell_ms < m.plcNeedsDwellMs) {
    t += SIM.slacS;
    trace.push(`${at()} CM_SLAC_PARM.REQ x3 unanswered: no PLC modem response`);
    return done(false, 1);
  }
  t += SIM.slacS;
  trace.push(`${at()} SLAC matched, attenuation 22 dB`);

  const security = plan.tls ? '0x00 (TLS)' : '0x10 (no TLS)';
  if (plan.tls && m.sdpIgnoresTls) {
    t += SIM.sdpTimeoutS * pct * SIM.sdpTries;
    trace.push(`${at()} SDP request security=${security} sent ${SIM.sdpTries} times, no SDP response`);
    return done(false, 13);
  }
  t += SIM.stepS;
  trace.push(`${at()} SDP response: SECC found, security=${security}`);

  if (plan.tls && m.tlsUntrustedRoot) {
    t += SIM.stepS;
    trace.push(`${at()} TLS handshake failed: charger certificate chain does not lead to a trusted V2G root`);
    return done(false, 27);
  }

  const offered = offeredProtocols(ev, plan, m.evseType);
  t += SIM.stepS;
  trace.push(`${at()} SupportedAppProtocolReq offers [${offered.map((p) => NAMESPACE[p](m.evseType)).join(', ')}]`);
  if (offered.some((p) => m.parserRejects?.includes(p))) {
    trace.push(`${at()} SupportedAppProtocolRes ResponseCode=Failed_NoNegotiation`);
    return done(false, 23);
  }
  const chargerSupports: Proto[] = m.evseType === 'dc' ? ['iso20', 'iso2', 'din'] : ['iso20', 'iso2'];
  const selected = offered.find((p) => chargerSupports.includes(p));
  if (!selected) {
    trace.push(`${at()} SupportedAppProtocolRes ResponseCode=Failed_NoNegotiation`);
    return done(false, 23);
  }
  trace.push(`${at()} SupportedAppProtocolRes OK, selected ${NAMESPACE[selected](m.evseType)}`);

  const brokenRow = m.broken?.[selected];
  if (brokenRow !== undefined) {
    if (brokenRow === 33) t += SIM.commSetupTimeoutS * pct;
    else t += SIM.stepS * 4;
    trace.push(`${at()} ${selected}: ${ROW_TEXT[brokenRow] ?? `session failed (row ${brokenRow})`}`);
    return done(false, brokenRow, { selected });
  }
  t += SIM.stepS * 3;
  trace.push(`${at()} SessionSetup, ServiceDiscovery, PaymentServiceSelection(${plan.auth}) OK`);

  if (plan.auth === 'pnc' && m.contractCertExpired) {
    t += SIM.stepS;
    trace.push(`${at()} AuthorizationRes ResponseCode=FAILED_CertificateExpired (contract certificate)`);
    return done(false, 28, { selected });
  }
  const authTimeout = SIM.authTimeoutS * pct;
  const authNeeded = plan.auth === 'pnc' && m.pncBackendDown ? Infinity : (m.authDelayS ?? 1);
  if (authNeeded > authTimeout) {
    t += authTimeout;
    trace.push(`${at()} AuthorizationRes EVSEProcessing=Ongoing for ${authTimeout.toFixed(0)} s, authorization timeout`);
    return done(false, 31, { selected });
  }
  t += authNeeded;
  trace.push(`${at()} AuthorizationRes EVSEProcessing=Finished after ${authNeeded.toFixed(0)} s`);

  const requestA = Math.round((ev.requestA * plan.current_cap_pct) / 100);
  t += SIM.stepS;
  if (m.maxCurrentA !== undefined && requestA > m.maxCurrentA) {
    trace.push(
      `${at()} ChargeParameterDiscoveryReq EVMaximumCurrentLimit=${requestA} A; ` +
        `Res ResponseCode=FAILED_WrongChargeParameter, EVSEMaximumCurrentLimit=${m.maxCurrentA} A`,
    );
    return done(false, 29, { selected });
  }
  trace.push(`${at()} ChargeParameterDiscovery OK, EV max ${requestA} A`);

  if (m.evseType === 'dc') {
    if (m.weldedContactor) {
      t += SIM.stepS;
      trace.push(`${at()} charger reports EVSE contactor welded, emergency shutdown`);
      return done(false, 72, { selected, hardExit: true });
    }
    if (m.isolationLoss) {
      t += SIM.stepS * 2;
      trace.push(`${at()} isolation monitor: insulation resistance below limit, error shutdown`);
      return done(false, 69, { selected, hardExit: true });
    }
    const ccTimeout = SIM.cableCheckTimeoutS * pct;
    const ccNeeded = m.cableCheckS ?? 5;
    if (ccNeeded > ccTimeout) {
      t += ccTimeout;
      const progress = Math.round((ccTimeout / ccNeeded) * 100);
      trace.push(
        `${at()} CableCheckRes EVSEProcessing=Ongoing for ${ccTimeout.toFixed(0)} s ` +
          `(charger isolation self-test reports ${progress}% complete), CableCheck timeout`,
      );
      return done(false, 39, { selected });
    }
    t += ccNeeded + SIM.stepS * 2;
    trace.push(`${at()} CableCheck finished after ${ccNeeded.toFixed(0)} s, PreCharge OK, PowerDelivery start`);

    if (m.sagAboveA !== undefined && requestA > m.sagAboveA) {
      t += 30;
      const sagV = Math.round(SIM.nominalV * 0.88);
      trace.push(
        `${at()} CurrentDemand: EVSEPresentVoltage fell from ${SIM.nominalV} V to ${sagV} V ` +
          `as current rose past ${m.sagAboveA} A; undervoltage stop`,
      );
      return done(false, 64, { selected });
    }
  }
  trace.push(`${at()} energy transfer running at ${requestA} A`);
  return done(true, null, { selected, deliveredA: requestA });
}
