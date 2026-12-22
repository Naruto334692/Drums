import { toNote, type Ev, type InstId, type Score } from '../src/music/core';
import {
  createNativeLessonPluckPlan,
  NATIVE_PLUCK_QUEUE_CAPACITY,
  NATIVE_PLUCK_MAX_NOTES,
} from '../src/music/nativeLessonPlan';

function check(name: string, value: boolean): void {
  if (!value) throw new Error(name);
  console.log(`OK ${name}`);
}
function makeScore(evs: Ev[], inst: InstId = 'gt', swing = false): Score {
  return {
    inst, beats: 4, bars: 1,
    key: { sharps: 0, minor: false, label: 'До мажор' },
    evs, swing,
  };
}
const a4 = toNote({ l: 5, a: 0, o: 4 });
const c4 = toNote({ l: 0, a: 0, o: 4 });
const simple = makeScore([
  { t: 12, d: 6, n: [a4] },
  { t: 0, d: 12, n: [c4] },
  { t: 18, d: 6, n: [] },
]);

const plan = createNativeLessonPluckPlan(simple, 120, 48000, 1024, 17);
check('creates a plan for plain single-note acoustic-guitar score', plan !== null);
check('sorts events by score tick before native enqueue', plan?.events[0]?.tick === 0 && plan.events[1]?.tick === 12);
check('uses exact sample-frame conversion at 120 BPM', plan?.events[0]?.startFrame === 1024 && plan.events[1]?.startFrame === 25024);
check('uses the full 4/4 bar as the loop boundary', plan?.startFrame === 1024 && plan.endFrame === 97024);
check('converts MIDI pitch to frequency', Math.abs((plan?.events[0]?.frequencyHz ?? 0) - 261.625565) < 0.01);
check('maps velocity to conservative gain', plan?.events[0]?.gain === 0.25);
check('maps note duration to exact sample frames', plan?.events[0]?.durationFrames === 24000 && plan.events[1]?.durationFrames === 12000);
check('assigns stable nonzero voice IDs for note-off matching', plan?.events.every((e, index) => e.voiceId === index + 1) === true);
check('creates one note-off for every note-on', plan?.commands.length === plan?.events.length * 2);
check('orders note-off before a simultaneous next note-on',
  plan?.commands[1]?.type === 'release' &&
  plan.commands[1].startFrame === plan.commands[2]?.startFrame);
check('uses centered stereo pan and deterministic seeds', plan?.events.every((e) => e.pan === 0 && Number.isInteger(e.seed)) === true);
const repeated = createNativeLessonPluckPlan(simple, 120, 48000, 1024, 17);
check('produces deterministic repeatable event plans', JSON.stringify(plan) === JSON.stringify(repeated));

// Instrument and playing-technique gates.
check('rejects electric guitar until its tone model is validated', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4] }], 'eg'), 120, 48000, 0) === null);
check('rejects bass until its range/model path is validated', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4] }], 'bs'), 120, 48000, 0) === null);
check('rejects keyboard/synth score', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4] }], 'sy'), 120, 48000, 0) === null);
check('rejects swing timing', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4] }], 'gt', true), 120, 48000, 0) === null);
check('rejects hammer-on', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4] }, { t: 12, d: 12, n: [c4], tech: 'h' }]), 120, 48000, 0) === null);
check('rejects bend and slide/pull-off expression', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4], bend: 1 }]), 120, 48000, 0) === null);
check('rejects palm mute, chord symbols and strum patterns', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4], pm: true }]), 120, 48000, 0) === null);
check('rejects multi-note chords rather than silently dropping notes', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4, c4] }]), 120, 48000, 0) === null);
check('rejects separate overlapping note events for the monophonic native model',
  createNativeLessonPluckPlan(makeScore([
    { t: 0, d: 12, n: [c4] },
    { t: 6, d: 6, n: [a4] },
  ]), 120, 48000, 0) === null);
check('rejects simultaneous separate note events as polyphonic input',
  createNativeLessonPluckPlan(makeScore([
    { t: 0, d: 12, n: [c4] },
    { t: 0, d: 6, n: [a4] },
  ]), 120, 48000, 0) === null);
check('rejects slash/rhythm-only guitar strum notation', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [a4], slash: true, strum: 'D' }]), 120, 48000, 0) === null);
check('rejects expressive pitch/gain automation', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [{ ...a4, pitchEnd: 1 }] }]), 120, 48000, 0) === null);

// The realtime queue holds both note-on and note-off; 32 notes use all 64 slots.
const atCapacity = {
  ...makeScore(Array.from({ length: NATIVE_PLUCK_MAX_NOTES }, (_, t) => ({ t, d: 1, n: [a4] }))),
  bars: 2,
};
check('accepts 32 notes and 64 queue commands',
  createNativeLessonPluckPlan(atCapacity, 120, 48000, 0)?.commands.length === NATIVE_PLUCK_QUEUE_CAPACITY);
const overCapacity = {
  ...makeScore(Array.from({ length: NATIVE_PLUCK_MAX_NOTES + 1 }, (_, t) => ({ t, d: 1, n: [a4] }))),
  bars: 2,
};
check('rejects more than 32 notes before native queue writes',
  createNativeLessonPluckPlan(overCapacity, 120, 48000, 0) === null);
check('rejects unsupported BPM values', createNativeLessonPluckPlan(simple, 20, 48000, 0) === null && createNativeLessonPluckPlan(simple, 301, 48000, 0) === null);
check('rejects invalid sample rates and unsafe frame positions', createNativeLessonPluckPlan(simple, 120, 7999, 0) === null && createNativeLessonPluckPlan(simple, 120, 48000, Number.MAX_SAFE_INTEGER) === null);
check('rejects out-of-range MIDI pitch that is below pluck-engine range', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [toNote({ l: 0, a: 0, o: -1 })] }]), 120, 48000, 0) === null);
check('rejects invalid velocity', createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [{ ...a4, velocity: 1.5 }] }]), 120, 48000, 0) === null);
check('rejects malformed, empty and rest-only scores', createNativeLessonPluckPlan(makeScore([]), 120, 48000, 0) === null && createNativeLessonPluckPlan(makeScore([{ t: 0, d: 12, n: [] }]), 120, 48000, 0) === null);
check('retains the complete bar even when the last note ends early', plan?.endFrame === 97024);
check('uses the complete 3/4 duration across two bars', createNativeLessonPluckPlan({ ...simple, beats: 3, bars: 2 }, 120, 48000, 0)?.endFrame === 144000);
const fractionalBoundary = createNativeLessonPluckPlan(
  makeScore([{ t: 47, d: 1, n: [a4] }]),
  137,
  44100,
  1000,
);
check(
  'keeps a final note-off on the exact loop boundary at a fractional frames-per-tick rate',
  fractionalBoundary !== null &&
    fractionalBoundary.events[0].startFrame + fractionalBoundary.events[0].durationFrames === fractionalBoundary.endFrame &&
    fractionalBoundary.commands.find((command) => command.type === 'release')?.startFrame === fractionalBoundary.endFrame,
);
console.log('All native lesson score planner checks passed.');
