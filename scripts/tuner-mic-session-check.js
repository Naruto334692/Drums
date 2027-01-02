#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { create } = require('../src/tuner/mic-session');

function makeStream() {
  let stopped = 0;
  const track = { stop() { stopped += 1; } };
  return {
    getTracks() { return [track]; },
    stopped() { return stopped; },
  };
}

async function main() {
  const appSource = fs.readFileSync(path.join(__dirname, '../src/tuner/app.js'), 'utf8');
  const template = fs.readFileSync(path.join(__dirname, '../src/tuner/template.html'), 'utf8');
  assert.match(appSource, /micSession\.start\(/, 'tuner must use cancellable mic lifecycle');
  assert.match(appSource, /if \(!micSession\.isStarting\(\)\) return null;/,
    'do not open getUserMedia after pending startup was cancelled');
  const pauseBlock = appSource.match(/pause:\s*function\s*\(\)\s*\{([\s\S]*?)\n\s*\},/);
  assert.ok(pauseBlock, 'TunerApp.pause must exist');
  assert.match(pauseBlock[1], /stopTone\(\);[\s\S]*?stopMic\(\);/,
    'leaving the tuner must cancel a pending or active microphone session');
  assert.doesNotMatch(pauseBlock[1], /if \(S\.running\) stopMic\(\)/,
    'pause must not ignore a pending permission request');
  assert.match(template, /\/\*__MIC_SESSION__\*\//,
    'tuner template must include the mic lifecycle helper');
  // A late permission grant after leaving the tuner must release the stream.
  {
    const session = create();
    const stream = makeStream();
    let resolveAcquire;
    let readyCalls = 0;
    let errors = 0;
    const pending = session.start(
      () => new Promise((resolve) => { resolveAcquire = resolve; }),
      () => { readyCalls += 1; },
      () => { errors += 1; },
    );
    await Promise.resolve();
    assert.equal(session.isStarting(), true);
    session.stop();
    resolveAcquire(stream);
    assert.equal(await pending, false);
    assert.equal(readyCalls, 0);
    assert.equal(errors, 0);
    assert.equal(stream.stopped(), 1);
    assert.equal(session.isStarting(), false);
    assert.equal(session.isActive(), false);
  }

  // Multiple taps cannot create parallel getUserMedia prompts.
  {
    const session = create();
    const stream = makeStream();
    let resolveAcquire;
    let acquireCalls = 0;
    const pending = session.start(() => {
      acquireCalls += 1;
      return new Promise((resolve) => { resolveAcquire = resolve; });
    });
    await Promise.resolve();
    const duplicate = await session.start(() => {
      acquireCalls += 1;
      return Promise.resolve(makeStream());
    });
    assert.equal(duplicate, false);
    assert.equal(acquireCalls, 1);
    resolveAcquire(stream);
    assert.equal(await pending, true);
    assert.equal(session.isActive(), true);
    assert.equal(session.isCurrent(stream), true);
    session.stop();
    assert.equal(stream.stopped(), 1);
    assert.equal(session.isActive(), false);
  }

  // A current acquisition error is delivered once and returns to idle.
  {
    const session = create();
    const expected = new Error('permission denied');
    let received = null;
    const started = await session.start(
      () => Promise.reject(expected),
      () => assert.fail('onReady must not run after acquisition failure'),
      (error) => { received = error; },
    );
    assert.equal(started, false);
    assert.equal(received, expected);
    assert.equal(session.isStarting(), false);
    assert.equal(session.isActive(), false);
  }

  // If setup fails after permission is granted, the acquired tracks are released.
  {
    const session = create();
    const stream = makeStream();
    let received = null;
    const started = await session.start(
      () => Promise.resolve(stream),
      () => { throw new Error('WebAudio setup failed'); },
      (error) => { received = error; },
    );
    assert.equal(started, false);
    assert.equal(received && received.message, 'WebAudio setup failed');
    assert.equal(stream.stopped(), 1);
    assert.equal(session.isActive(), false);
  }

  console.log('Tuner microphone lifecycle checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
