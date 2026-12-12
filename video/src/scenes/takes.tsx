// The six scenes on the take (doc 15, section 5.3, paragraphs 2, 3, 5, 6, 7 and 8). footage/EDL.json says which
// stretch of the take each one shows and scripts/take.mjs fits it to the voice; everything here is placed by
// take time or mark, so it stays on its moment. Boxes are take pixels: one terminal row is 47 px, a character 24.
// Numbers in tags come from the marks' log timestamps (takeFacts in data.ts) or are the text on screen. Notes are
// row tags (takeParts): in a log row's timestamp column, or in the blank tail of a row without one.
import React from 'react';
import { captions, takeFacts } from '../data';
import { fmt } from '../kit/Charts';
import { Camera, DemoTake, LatencyTimer, SpeedBadge } from '../kit/demo';
import { color } from '../kit/theme';
import { ArchRow, Flash, PaneDim, RowTag, TakeChip, TIMER_POS } from './takeParts';

type Box = [number, number, number, number];
// Lines that have no mark box of their own (the mark boxes cover the part a zoom aims at).
const PLUG1_LINE: Box = [24, 1152, 624, 47]; // echo plug > /dev/evcc, vehicle pane
const PLAN1_LINE: Box = [24, 541, 1320, 47]; // decision 1: source=AI verdict=OK ai_verdict=OK
const CHARGING_LINE: Box = [24, 729, 1296, 47]; // attempt 2 ok: charging at 200 A
const DEADLINE_LINE: Box = [24, 447, 1032, 47]; // AI late, using table
const RESULT2_LINE: Box = [24, 776, 1392, 47]; // RESULT source=TABLE ok=0 attempts=2 (until the log scrolls at 67.2 s)
const PLANNER_ROW1: Box = [24, 1105, 1104, 47]; // pidin: planner 10r REPLY
const FALLBACK_VIEW: Box = [24, 729, 1272, 423]; // from the refusal line in the log down to the pidin rows
const REFUSED_LINE: Box = [24, 729, 1032, 47]; // plan 1 refused: late
const POLICY_VIEW: Box = [24, 917, 1632, 188]; // the two "on -T planner_t" commands and their answers
const ALLOWED_LINE: Box = [24, 964, 288, 47]; // exit code: 0
// Zoom frames for log lines whose mark box is only the end of the line. logView: the whole row from its timestamp,
// where the row's tag sits; at 1.6x the view is take x 0 to 1800, enough for the lines it is used on. nameView: from
// the name column (x 336), for the two lines too long for that (to x 1992, "delay 12000 ms" and
// "ai_verdict=REJECT_RANGE" at their ends); they carry no tag, only the row mark, as their words are the note.
const logView = (y: number): Box => [24, y, 1800, 47];
const nameView = (y: number): Box => [336, y, 1800, 47];
// The log scrolls one row when the charging lines arrive: on screen at take frame 779 (25.967 s), just after the
// mark's own time (25.963 s), so overlays that follow that scroll wait for it.
const CHARGED = 'charging+0.03';
// Panes, for dimming the ones a zoom is not about: the log above y 870; below it the vehicle pane (x < 1660) and
// the host pane (x from 1660, the divider included).
const BELOW_LOG: Box = [0, 870, 2880, 750];
const HOST_PANE: Box = [1660, 870, 1220, 750];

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
        { at: 'ready', box: logView(165), scale: 1.56, hold: 2.5 },
        { at: 'three', scale: 1.8, hold: 4 },
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <PaneDim dim={[BELOW_LOG]} to="three" />
    <TakeChip at={0} dur={4.6} text={captions.target} />
    {/* at is take time, dur scene seconds: take 5.4 s is after the first chip at any rate the fit allows. */}
    <TakeChip at={5.4} dur={5} text={captions.simulation} />
    <RowTag at="ready" place="time" text="QNX timer 8 s" tone={color.accent2} />
    <RowTag at="evccd-row" place="tail" text="priority 40" hold={1.8} />
    <RowTag at="planner-row+1.9" place="tail" box={PLANNER_ROW1} text="priority 10" hold={1.8} />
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
    <PaneDim dim={[BELOW_LOG]} />
    <TakeChip at="job1" dur={3.4} text={captions.live} tone={color.accent} />
    <LatencyTimer from="job1" to="plan1" hide="plan1+0.8" pos={TIMER_POS} />
    <RowTag at="plan1" place="time" box={PLAN1_LINE} text="C checks pass" scroll={[{ at: CHARGED, dy: -47 }]} />
    <RowTag at={CHARGED} place="time" box={CHARGING_LINE} text="charging" tone={color.pass} hold={2.6} />
  </DemoTake>
);

/** Paragraph 5: the planner holds a recorded answer; the QNX timer fires at 8 s. */
export const Deadline: React.FC = () => (
  <DemoTake scene="deadline">
    <Camera
      zooms={[
        { at: 'ready2', box: nameView(776), scale: 1.6, hold: 2.5 },
        { at: 'holding', box: logView(776), scale: 1.6, hold: 2.5 },
        { at: 'deadline', box: DEADLINE_LINE, scale: 1.8, hold: 2.5 },
      ]}
    />
    <PaneDim dim={[BELOW_LOG]} />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="job2" dur={4.5} text={captions.replay} />
    <RowTag at="holding" place="time" text="held 12 s" />
    <Flash at="deadline" />
    <RowTag at="deadline" place="time" box={DEADLINE_LINE} text={`fired ${fmt(takeFacts.run2 * 1000)} ms`} tone={color.accent2} />
  </DemoTake>
);

/** Paragraph 6: the table fails again; the planner waits below evccd; the late plan is refused. */
export const Fallback: React.FC = () => (
  <DemoTake scene="fallback">
    <Camera zooms={[{ at: 'deadline+2', box: FALLBACK_VIEW, scale: 1.6, hold: 14 }]} />
    <PaneDim dim={[HOST_PANE]} />
    <SpeedBadge pos={TIMER_POS} />
    <RowTag at="deadline+2.1" box={RESULT2_LINE} tone={color.fail} />
    <TakeChip at="deadline+2.1" dur={4.5} text={captions.tableAlone} tone={color.fail} />
    <RowTag at="prios2" place="tail" end={PLANNER_ROW1[0] + PLANNER_ROW1[2]} text="still priority 10" hold={1.8} />
    <RowTag at="refused" place="time" box={REFUSED_LINE} text="late plan" tone={color.fail} struck hold={3} />
  </DemoTake>
);

/** Paragraph 7: an injected unsafe plan is discarded; a welded contactor stops at once. */
export const Safety: React.FC = () => (
  <DemoTake scene="safety">
    <Camera
      zooms={[
        { at: 'reject', box: nameView(682), scale: 1.6, hold: 2.5 },
        { at: 'hardstop', box: logView(729), scale: 1.6, hold: 2.5 },
      ]}
    />
    <PaneDim dim={[BELOW_LOG]} />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="plug3" dur={5} text={captions.injected} tone={color.accent2} />
    <RowTag at="reject" tone={color.fail} />
    <RowTag at="hardstop" place="time" text="no retry" tone={color.fail} />
  </DemoTake>
);

/** Paragraph 8: the security policy. The planner's type may open /dev/evcc and is refused /dev/cp0. */
export const Policy: React.FC = () => (
  <DemoTake scene="policy">
    <Camera zooms={[{ at: 'sec1', box: POLICY_VIEW, scale: 1.6, hold: 11 }]} />
    <PaneDim dim={[HOST_PANE]} />
    <SpeedBadge pos={TIMER_POS} />
    <RowTag at="allowed" place="tail" box={ALLOWED_LINE} text="allowed" tone={color.pass} hold={2.5} />
    <RowTag at="denied" place="tail" text="planner cannot reach it" tone={color.fail} hold={3.2} />
    <ArchRow from="sec1+0.5" steps={vehicle('sec1')} barred={['planner', 'port']} barredAt="denied" />
  </DemoTake>
);
