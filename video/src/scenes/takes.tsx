// The six scenes on the take (doc 15, section 5.3, paragraphs 2, 3, 5, 6, 7 and 8). footage/EDL.json says which
// stretch of the take each one shows and scripts/take.mjs fits it to the voice; everything here is placed by
// take time or mark, so it stays on its moment. Boxes are take pixels: one terminal row is 47 px, a character 24.
// Numbers in callouts come from the marks' log timestamps (takeFacts in data.ts) or are the text on screen.
import React from 'react';
import { captions, takeFacts } from '../data';
import { fmt } from '../kit/Charts';
import { Callout, Camera, DemoTake, LatencyTimer, SpeedBadge } from '../kit/demo';
import { color } from '../kit/theme';
import { ArchRow, Flash, Sweep, TakeChip, TIMER_POS } from './takeParts';

type Box = [number, number, number, number];
// Lines that have no mark box of their own (the mark boxes cover the part a zoom aims at).
const PLUG1_LINE: Box = [24, 1152, 624, 47]; // echo plug > /dev/evcc, vehicle pane
const PLAN1_LINE: Box = [24, 541, 1320, 47]; // decision 1: source=AI verdict=OK ai_verdict=OK
const CHARGING_LINE: Box = [24, 729, 1296, 47]; // attempt 2 ok: charging at 200 A
const DEADLINE_LINE: Box = [24, 447, 1032, 47]; // AI late, using table
const RESULT2_LINE: Box = [24, 776, 1392, 47]; // RESULT source=TABLE ok=0 attempts=2 (until the log scrolls at 66.7 s)
const PLANNER_ROW1: Box = [24, 1105, 1104, 47]; // pidin: planner 10r REPLY
const PRIOS2_ROW: Box = [24, 1105, 792, 47]; // pidin: planner 10r NANOSLEEP
const FALLBACK_VIEW: Box = [24, 729, 1272, 423]; // from the refusal line in the log down to the pidin rows
const REFUSED_LINE: Box = [24, 729, 1032, 47]; // plan 1 refused: late
const POLICY_VIEW: Box = [24, 917, 1632, 188]; // the two "on -T planner_t" commands and their answers
const ALLOWED_LINE: Box = [24, 964, 288, 47]; // exit code: 0
// Zoom frames for log lines whose mark box is only the end of the line: from the name column (x 360), so the view
// starts at a column gap instead of cutting through a timestamp.
const logView = (y: number, w = 1600): Box => [336, y, w, 47];
// The log scrolls one row when the charging lines arrive: on screen at take frame 780 (26.00 s), one frame after
// the mark's own time (25.973 s), so overlays that follow that scroll wait for it.
const CHARGED = 'charging+0.03';

const vehicle = (planner: number | string) => [
  { id: 'port', label: 'charge port', at: 'start1' },
  { id: 'evccd', label: 'evccd', at: 'ready' },
  { id: 'planner', label: 'planner', at: planner },
];

/** Paragraph 2: the three programs start; the timer and the priorities. */
export const Setup: React.FC = () => (
  <DemoTake scene="setup">
    <Camera
      zooms={[
        { at: 'ready', box: logView(165), scale: 1.8, hold: 2.5 },
        { at: 'three', scale: 1.8, hold: 4 },
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at={0} dur={4.6} text={captions.target} />
    <TakeChip at={4.2} dur={4.4} text={captions.simulation} />
    <Callout at="ready" text="QNX timer: 8 s" />
    {/* Labels go below their row, right of the shorter rows under it, so neither covers a pidin row. */}
    <Callout at="evccd-row" text="session, priority 40" side="bottom" dx={690} hold={1.8} />
    <Callout at="planner-row+1.9" box={PLANNER_ROW1} text="planner, priority 10" side="bottom" dx={424} hold={1.8} />
    <ArchRow from={8.2} steps={vehicle('planner-row')} />
  </DemoTake>
);

/** Paragraph 3: a live retry. The cable goes in, the model's plan passes the checks, the retry charges. */
export const Retry: React.FC = () => (
  <DemoTake scene="retry">
    <Camera
      zooms={[
        { at: 'plug1', box: PLUG1_LINE, scale: 1.8, hold: 2.5 },
        { at: 'plan1', box: PLAN1_LINE, scale: 1.8, hold: 3.2 },
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="job1" dur={3.4} text={captions.live} tone={color.accent} />
    <LatencyTimer from="job1" to="plan1" hide="plan1+0.8" pos={TIMER_POS} />
    {/* Below the decision line, right of the short "retry" and "plan 1 posted" rows: clear of the job lines above. */}
    <Callout at="plan1" text="passed the C checks" side="bottom" dx={86} gap={16} scroll={[{ at: CHARGED, dy: -47 }]} />
    <Sweep at={CHARGED} box={CHARGING_LINE} tone={color.pass} hold={2.6} />
  </DemoTake>
);

/** Paragraph 5: the planner holds a recorded answer; the QNX timer fires at 8 s. */
export const Deadline: React.FC = () => (
  <DemoTake scene="deadline">
    <Camera
      zooms={[
        { at: 'ready2', box: logView(776, 1800), scale: 1.6, hold: 2.5 },
        { at: 'deadline', box: DEADLINE_LINE, scale: 1.8, hold: 2.5 },
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="job2" dur={4.5} text={captions.replay} />
    <Callout at="holding" text="planner held 10 s" />
    <Flash at="deadline" />
    {/* Level with the line, past its end: a label above would put its leader across the "holding the plan" row. */}
    <Callout at="deadline" text={`fired at ${fmt(takeFacts.run2 * 1000)} ms`} side="right" gap={40} />
  </DemoTake>
);

/** Paragraph 6: the table fails again; the planner waits below evccd; the late plan is refused. */
export const Fallback: React.FC = () => (
  <DemoTake scene="fallback">
    <Camera zooms={[{ at: 'prios2', box: FALLBACK_VIEW, scale: 1.6, hold: 12 }]} />
    <SpeedBadge pos={TIMER_POS} />
    {/* Level with the result, past its end: the rows above are long and the pidin command is typed below. */}
    <Callout at="deadline+2.1" box={RESULT2_LINE} text="table alone: no charge" side="right" gap={40} />
    <Callout at="prios2" box={PRIOS2_ROW} text="still priority 10" side="bottom" hold={1.8} />
    <Sweep at="refused" box={REFUSED_LINE} tone={color.fail} pill="late plan" struck hold={3} />
  </DemoTake>
);

/** Paragraph 7: an injected unsafe plan is discarded; a welded contactor stops at once. */
export const Safety: React.FC = () => (
  <DemoTake scene="safety">
    <Camera
      zooms={[
        { at: 'reject', box: logView(682, 1800), scale: 1.6, hold: 2.5 },
        { at: 'hardstop', box: logView(729), scale: 1.8, hold: 2.5 },
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="plug3" dur={4.5} text={captions.injected} tone={color.accent2} />
    <Callout at="reject" text="unsafe plan thrown away" />
    <Callout at="hardstop" text="welded contactor: no retry" side="bottom" />
  </DemoTake>
);

/** Paragraph 8: the security policy. The planner's type may open /dev/evcc and is refused /dev/cp0. */
export const Policy: React.FC = () => (
  <DemoTake scene="policy">
    <Camera zooms={[{ at: 'sec1', box: POLICY_VIEW, scale: 1.6, hold: 11 }]} />
    <SpeedBadge pos={TIMER_POS} />
    <Sweep at="allowed" box={ALLOWED_LINE} tone={color.pass} hold={2.5} />
    <Callout at="denied" text="planner cannot reach it" tone={color.fail} side="bottom" hold={3.2} />
    <ArchRow from="sec1+0.5" steps={vehicle('sec1')} barred={['planner', 'port']} barredAt="denied" />
  </DemoTake>
);
