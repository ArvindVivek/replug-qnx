// The six scenes on the take (doc 15, section 5.3, paragraphs 2, 3, 5, 6, 7 and 8). footage/EDL.json says which
// stretch of the take each one shows and scripts/take.mjs fits it to the voice; everything here is placed by
// take time or mark, so it stays on its moment. Boxes are take pixels: one terminal row is 47 px, a character 24.
// Numbers in tags come from the marks' log timestamps (takeFacts in data.ts) or are the text on screen. Notes are
// row tags (takeParts): in a log row's timestamp column, or in the blank tail of a row without one.
//
// Readability: a 47 px row is 25.7 px on the 1920 film at 1x, so the camera stays at 1.6x or more (41 px rows)
// whenever the take plays at speed; it is wide only while it settles at a scene start or during a sped-up wait.
// Each zoom is timed to the sentence that names what it shows: numeric `at` values are take seconds, chosen from
// the word times of the placeholder voice (docs/video-script.md lists them).
import React from 'react';
import { captions, takeFacts } from '../data';
import { fmt } from '../kit/Charts';
import { Camera, DemoTake, LatencyTimer, SpeedBadge } from '../kit/demo';
import { color } from '../kit/theme';
import { ArchRow, Flash, PaneDim, RowTag, TakeChip, TIMER_POS } from './takeParts';

type Box = [number, number, number, number];
// Lines that have no mark box of their own (the mark boxes cover the part a zoom aims at).
const PLUG1_LINE: Box = [24, 1152, 624, 47]; // echo plug > /dev/evcc, vehicle pane
const PLAN1_LINE: Box = [24, 494, 1320, 47]; // decision 1: source=AI verdict=OK ai_verdict=OK (after the 26 s scroll)
const CHARGING_LINE: Box = [24, 729, 1296, 47]; // attempt 2 ok: charging at 200 A
const DEADLINE_LINE: Box = [24, 447, 1032, 47]; // AI late, using table
const RESULT2_LINE: Box = [24, 682, 1392, 47]; // RESULT source=TABLE ok=0 attempts=2 (after the scroll at 67.2 s)
const PLANNER_ROW1: Box = [24, 1105, 1104, 47]; // pidin: planner 10r REPLY
const FALLBACK_VIEW: Box = [24, 729, 1272, 423]; // from the refusal line in the log down to the pidin rows
const REFUSED_LINE: Box = [24, 729, 1032, 47]; // plan 1 refused: late
const REJECT_END: Box = [1440, 682, 552, 47]; // ai_verdict=REJECT_RANGE, the end of the injected plan's line
const HARDSTOP_LINE: Box = [24, 729, 1224, 47]; // NO_RETRY_HARD_EXIT
const POLICY_VIEW: Box = [24, 917, 1632, 188]; // the two "on -T planner_t" commands and their answers
const ALLOWED_LINE: Box = [24, 964, 288, 47]; // exit code: 0
// Views. TOP: the tmux header and the whole log at 1.6x (rows 41 px). PIDIN: the three process rows. DELAY_CMD: the
// host pane's "replug start ... --delay-ms 12000" command; the planner's own log line saying so runs to x 1992,
// too long to show from column 0 at 1.6x. SAFETY_VIEW: the welded-contactor line, the hard stop and the result.
const TOP_VIEW: Box = [24, 0, 1800, 1012];
const PIDIN_VIEW: Box = [24, 917, 1272, 235];
const DELAY_CMD: Box = [1656, 917, 1224, 141];
const SAFETY_VIEW: Box = [24, 682, 1800, 141];
// Zoom frames for log lines whose mark box is only the end of the line. logView: the whole row from its timestamp,
// where the row's tag sits; at 1.6x the view is take x 0 to 1800, enough for the lines it is used on. nameView: from
// the name column (x 336), for "ai_verdict=REJECT_RANGE", which ends at x 1992: the camera reads the line from
// column 0 first and then pans to its end.
const logView = (y: number): Box => [24, y, 1800, 47];
const nameView = (y: number): Box => [336, y, 1800, 47];
// Panes, for dimming the ones a zoom is not about: the log above y 870; below it the vehicle pane (x < 1660) and
// the host pane (x from 1660, the divider included).
const BELOW_LOG: Box = [0, 870, 2880, 750];
const HOST_PANE: Box = [1660, 870, 1220, 750];
const LEFT_PANES: Box = [0, 0, 1660, 1620];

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
        { at: 1.4, box: TOP_VIEW, scale: 1.6, hold: 11 },
        { at: 12.4, box: PIDIN_VIEW, scale: 1.6, hold: 10 }, // "The process list shows"
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <PaneDim dim={[BELOW_LOG]} to={12.4} />
    <PaneDim dim={[HOST_PANE]} from={12.4} />
    <TakeChip at={1.4} dur={4.6} text={captions.target} />
    <TakeChip at={5.4} dur={5} text={captions.simulation} />
    <RowTag at="ready" place="time" text="QNX timer 8 s" tone={color.accent2} hold={5.2} />
    <RowTag at="evccd-row" place="tail" text="priority 40" hold={2.2} />
    <RowTag at={17.5} place="tail" box={PLANNER_ROW1} text="priority 10" hold={2.4} />
    <ArchRow from={8.2} steps={vehicle('planner-row')} />
  </DemoTake>
);

/** Paragraph 3: a live retry. The cable goes in, the model's plan passes the checks, the retry charges. */
export const Retry: React.FC = () => (
  <DemoTake scene="retry">
    <Camera
      zooms={[
        { at: 'plug1', box: PLUG1_LINE, scale: 1.8, hold: 2.5 },
        { at: 'job1', box: TOP_VIEW, scale: 1.6, hold: 7.5 },
        { at: 29.2, box: PLAN1_LINE, scale: 1.6, hold: 3 }, // "a plan returns"
        { at: 33.1, box: [24, 729, 1600, 47], scale: 1.8, hold: 4 }, // "the second attempt charges"
      ]}
    />
    <SpeedBadge pos={TIMER_POS} />
    <PaneDim dim={[BELOW_LOG]} from="job1-0.4" />
    <TakeChip at="job1" dur={6.3} text={captions.live} tone={color.accent} />
    <LatencyTimer from="job1" to="plan1" total={takeFacts.run1} hide={29.4} pos={TIMER_POS} />
    <RowTag at={30.6} place="time" box={PLAN1_LINE} text="C checks pass" hold={2.6} />
    <RowTag at={33.3} place="time" box={CHARGING_LINE} text="charging" tone={color.pass} hold={3} />
  </DemoTake>
);

/** Paragraph 5: the planner holds a recorded answer; the QNX timer fires at 8 s. */
export const Deadline: React.FC = () => (
  <DemoTake scene="deadline">
    <Camera
      zooms={[
        { at: 45.9, box: DELAY_CMD, scale: 1.6, hold: 4.6 }, // "a twelve-second delay"
        { at: 51.9, box: logView(635), scale: 1.6, hold: 8.5 }, // the fault, the job sent, the planner holding
        { at: 'deadline', box: DEADLINE_LINE, scale: 1.8, hold: 6 },
      ]}
    />
    <PaneDim dim={[LEFT_PANES]} to={51.9} />
    <PaneDim dim={[HOST_PANE]} from={51.9} />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="job2" dur={4.5} text={captions.replay} />
    <RowTag at="holding" place="time" text="held 12 s" hold={3.2} />
    <Flash at="deadline" />
    <RowTag at="deadline" place="time" box={DEADLINE_LINE} text={`fired ${fmt(takeFacts.run2 * 1000)} ms`} tone={color.accent2} hold={3.5} />
  </DemoTake>
);

/** Paragraph 6: the table fails again; the planner waits below evccd; the late plan is refused. */
export const Fallback: React.FC = () => (
  <DemoTake scene="fallback">
    <Camera zooms={[{ at: 66.9, box: FALLBACK_VIEW, scale: 1.6, hold: 16 }]} />
    <PaneDim dim={[HOST_PANE]} />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at={66.9} dur={4.5} text={captions.tableAlone} tone={color.fail} />
    <RowTag at={69.4} box={RESULT2_LINE} tone={color.fail} hold={2.4} />
    <RowTag at={73.3} place="tail" box={PLANNER_ROW1} end={PLANNER_ROW1[0] + PLANNER_ROW1[2]} text="still priority 10" hold={2.4} />
    <RowTag at={79.6} place="time" box={REFUSED_LINE} text="late plan" tone={color.fail} struck hold={2.4} />
  </DemoTake>
);

/** Paragraph 7: an injected unsafe plan is discarded; a welded contactor stops at once. */
export const Safety: React.FC = () => (
  <DemoTake scene="safety">
    <Camera
      zooms={[
        { at: 82.75, box: logView(682), scale: 1.6, hold: 6 },
        { at: 89.3, box: nameView(682), scale: 1.6, hold: 3.5 }, // "out of range"
        { at: 'plug4', box: SAFETY_VIEW, scale: 1.6, hold: 7.5 },
      ]}
    />
    <PaneDim dim={[BELOW_LOG]} />
    <SpeedBadge pos={TIMER_POS} />
    <TakeChip at="plug3" dur={5} text={captions.injected} tone={color.accent2} />
    <RowTag at={90.3} box={REJECT_END} tone={color.fail} hold={2} scroll={[{ at: 92.03, dy: -235 }]} />
    <RowTag at={103.44} place="time" box={HARDSTOP_LINE} text="no retry" tone={color.fail} hold={2.4} />
  </DemoTake>
);

/** Paragraph 8: the security policy. The planner's type may open /dev/evcc and is refused /dev/cp0. */
export const Policy: React.FC = () => (
  <DemoTake scene="policy">
    <Camera zooms={[{ at: 'sec1', box: POLICY_VIEW, scale: 1.6, hold: 14 }]} />
    <PaneDim dim={[HOST_PANE]} />
    <SpeedBadge pos={TIMER_POS} />
    <RowTag at={116.9} place="tail" box={ALLOWED_LINE} text="allowed" tone={color.pass} hold={2.4} />
    <RowTag at="denied" place="tail" text="planner cannot reach it" tone={color.fail} hold={3.8} />
    <ArchRow from="sec1+0.5" steps={vehicle('sec1')} barred={['planner', 'port']} barredAt="denied" />
  </DemoTake>
);
