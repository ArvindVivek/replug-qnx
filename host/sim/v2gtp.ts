// V2GTP framing (ISO 15118-2 section 7.8.3): an 8-byte header, then the payload.
//   byte 0      protocol version, 0x01
//   byte 1      inverse protocol version, 0xFE
//   bytes 2-3   payload type, big-endian
//   bytes 4-7   payload length, big-endian
// The simulator carries JSON bodies under a manufacturer-specific payload
// type (0xA001) instead of EXI, so the framing is real but the body is not.
// The QNX side speaks line-based text bodies under 0xA002-0xA005 (see evcc.h).

export const V2GTP_VERSION = 0x01;
export const V2GTP_INVERSE = 0xfe;
export const PAYLOAD_EXI = 0x8001;
export const PAYLOAD_REPLUG_JSON = 0xa001;
// Text bodies for the QNX side (C has no JSON parser). Same numbers as EVCC_PT_* in target/evcc/evcc.h.
export const PAYLOAD_SIM_TEXT = 0xa002; // cp-hal <-> simulator: session request / result text
export const PAYLOAD_JOB = 0xa003; // planner -> host bridge: job text
export const PAYLOAD_PLAN = 0xa004; // host bridge -> planner: plan text
export const PAYLOAD_ERROR = 0xa005; // either direction: one line, the reason
export const HEADER_LEN = 8;
// Sessions here are a few KB; 1 MB stops a bad length field from buffering forever.
export const MAX_PAYLOAD = 1 << 20;

export interface Frame {
  payloadType: number;
  payload: Buffer;
}

export function encodeFrame(payloadType: number, payload: Buffer): Buffer {
  if (payload.length > MAX_PAYLOAD) throw new Error(`payload too large: ${payload.length}`);
  const head = Buffer.alloc(HEADER_LEN);
  head.writeUInt8(V2GTP_VERSION, 0);
  head.writeUInt8(V2GTP_INVERSE, 1);
  head.writeUInt16BE(payloadType, 2);
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
}

export function encodeJson(body: unknown): Buffer {
  return encodeFrame(PAYLOAD_REPLUG_JSON, Buffer.from(JSON.stringify(body), 'utf8'));
}

export function encodeText(payloadType: number, s: string): Buffer {
  return encodeFrame(payloadType, Buffer.from(s, 'utf8'));
}

/** Accumulates stream bytes and yields whole frames. Throws on a bad header. */
export class FrameDecoder {
  private buf: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): Frame[] {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out: Frame[] = [];
    while (this.buf.length >= HEADER_LEN) {
      const version = this.buf.readUInt8(0);
      const inverse = this.buf.readUInt8(1);
      if (version !== V2GTP_VERSION || inverse !== V2GTP_INVERSE) {
        throw new Error(`bad V2GTP header: version 0x${version.toString(16)} inverse 0x${inverse.toString(16)}`);
      }
      const len = this.buf.readUInt32BE(4);
      if (len > MAX_PAYLOAD) throw new Error(`V2GTP payload length ${len} over limit`);
      if (this.buf.length < HEADER_LEN + len) break;
      out.push({
        payloadType: this.buf.readUInt16BE(2),
        payload: Buffer.from(this.buf.subarray(HEADER_LEN, HEADER_LEN + len)),
      });
      this.buf = this.buf.subarray(HEADER_LEN + len);
    }
    return out;
  }
}
