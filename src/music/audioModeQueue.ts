/**
 * Serializes global audio-mode changes.
 * Audio mode is process-wide; overlapping native updates may complete out of order.
 */
export function createAudioModeQueue<Mode extends string>(
  apply: (mode: Mode) => Promise<void>,
): (mode: Mode) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  let pending: { mode: Mode; promise: Promise<void> } | null = null;

  return (mode: Mode): Promise<void> => {
    if (pending?.mode === mode) return pending.promise;

    const request = queue.then(() => apply(mode));
    let tracked: Promise<void>;
    tracked = request.finally(() => {
      if (pending?.promise === tracked) pending = null;
    });

    // A failed mode update rejects its caller but must not block later requests.
    queue = tracked.then(() => undefined, () => undefined);
    pending = { mode, promise: tracked };
    return tracked;
  };
}
