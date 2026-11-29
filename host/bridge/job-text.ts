// JOB text: what evccd's planner sends to the host bridge (payload PAYLOAD_JOB),
// frozen in target/evcc/evcc.h ("JOB"). Two key lines, then four sections whose
// headers are always present, in this order; a section may be empty:
//   epoch=7 / evse_id=... / [context] / [trace] / [history] / [table]
// Strict: wrong order, a missing or repeated header, a blank line, an
// over-long line or too many lines are errors; every line ends with '\n'.

const SECTIONS = ['[context]', '[trace]', '[history]', '[table]'] as const;
// EVCC_JOB_MAX, EVCC_TRACE_LINES, EVCC_HISTORY_LINES, EVCC_LINE_MAX (incl. '\n'), EVCC_EVSE_ID_MAX in evcc.h.
export const JOB_MAX = 8192;
const TRACE_LINES_MAX = 32;
const HISTORY_LINES_MAX = 8;
const LINE_MAX = 200;
const EVSE_ID_MAX = 40;

export interface Job {
  epoch: number;
  evseId: string;
  contextText: string; // the rp_ctx key=value text, each line ending in '\n'
  trace: string[];
  history: string[];
  tableText: string | null; // the table plan text, or null when the table gives no plan
}

export function parseJob(text: string): Job {
  if (Buffer.byteLength(text, 'utf8') > JOB_MAX) throw new Error(`job over ${JOB_MAX} bytes`);
  if (text === '') throw new Error('empty job');
  if (!text.endsWith('\n')) throw new Error('last line does not end with a newline');
  const lines = text.slice(0, -1).split('\n');
  const head = (i: number, key: string): string => {
    const line = lines[i];
    if (line === undefined || !line.startsWith(`${key}=`)) throw new Error(`line ${i + 1} must be ${key}=...`);
    return line.slice(key.length + 1);
  };
  const epochText = head(0, 'epoch');
  if (!/^\d{1,10}$/.test(epochText) || Number(epochText) > 0xffffffff) throw new Error('epoch must be an unsigned 32-bit integer');
  const evseId = head(1, 'evse_id');
  if (evseId === '' || evseId.length > EVSE_ID_MAX) throw new Error('bad evse_id');

  const sections: Record<string, string[]> = {};
  let next = 0; // index in SECTIONS of the header expected next
  let cur: string[] | null = null;
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i]!;
    if ((SECTIONS as readonly string[]).includes(line)) {
      if (line !== SECTIONS[next]) throw new Error(`section ${line} out of order or repeated`);
      cur = sections[line] = [];
      next++;
      continue;
    }
    if (cur === null) throw new Error(`line ${i + 1} before the [context] header`);
    if (line === '') throw new Error(`blank line ${i + 1}`);
    if (line.length + 1 > LINE_MAX) throw new Error(`line ${i + 1} longer than ${LINE_MAX - 1} characters`);
    cur.push(line);
  }
  if (next !== SECTIONS.length) throw new Error(`missing section ${SECTIONS[next]}`);
  const trace = sections['[trace]']!;
  const history = sections['[history]']!;
  if (trace.length > TRACE_LINES_MAX) throw new Error(`more than ${TRACE_LINES_MAX} trace lines`);
  if (history.length > HISTORY_LINES_MAX) throw new Error(`more than ${HISTORY_LINES_MAX} history lines`);
  const table = sections['[table]']!;
  const context = sections['[context]']!;
  return {
    epoch: Number(epochText),
    evseId,
    contextText: context.length ? context.join('\n') + '\n' : '',
    trace,
    history,
    tableText: table.length ? table.join('\n') + '\n' : null,
  };
}

/** Builds a job the way evccd does. Text sections may end in '\n' or not. */
export function formatJob(j: Job): string {
  const body = (t: string | null): string[] => (t === null ? [] : t.split('\n').filter((l, i, a) => !(l === '' && i === a.length - 1)));
  return (
    [
      `epoch=${j.epoch}`,
      `evse_id=${j.evseId}`,
      '[context]',
      ...body(j.contextText),
      '[trace]',
      ...j.trace,
      '[history]',
      ...j.history,
      '[table]',
      ...body(j.tableText),
    ].join('\n') + '\n'
  );
}
