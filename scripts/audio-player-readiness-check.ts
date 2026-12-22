import {
  waitForAudioPlayerReady,
  type AudioPlayerReadinessPort,
  type AudioPlayerReadinessStatus,
} from '../src/music/audioPlayerReadiness';

function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) throw new Error(name);
}

function expectReject(promise: Promise<void>, expected: string): Promise<void> {
  return promise.then(
    () => { throw new Error('Expected rejection: ' + expected); },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes(expected)) throw new Error(`Unexpected rejection: ${message}`);
    },
  );
}

interface FakePlayer extends AudioPlayerReadinessPort {
  emit(status: AudioPlayerReadinessStatus): void;
  removed: number;
}

function makePlayer(options: {
  loaded?: boolean;
  onSubscribe?: (emit: (status: AudioPlayerReadinessStatus) => void) => void;
  throwOnSubscribe?: Error;
} = {}): FakePlayer {
  let loaded = options.loaded ?? false;
  let listener: ((status: AudioPlayerReadinessStatus) => void) | null = null;
  let removed = 0;
  return {
    get isLoaded() { return loaded; },
    set isLoaded(value: boolean) { loaded = value; },
    get removed() { return removed; },
    addListener(event, callback) {
      if (event !== 'playbackStatusUpdate') throw new Error('Unexpected event');
      if (options.throwOnSubscribe) throw options.throwOnSubscribe;
      listener = callback;
      options.onSubscribe?.((status) => {
        if (status.isLoaded) loaded = true;
        callback(status);
      });
      return {
        remove() {
          removed += 1;
          listener = null;
        },
      };
    },
    emit(status) {
      if (status.isLoaded) loaded = true;
      listener?.(status);
    },
  };
}

async function main(): Promise<void> {
  {
    const player = makePlayer({ loaded: true });
    await waitForAudioPlayerReady(player, 100);
    check('already-loaded WAV resolves without creating a listener', player.removed === 0);
  }

  {
    const player = makePlayer({
      onSubscribe: (emit) => emit({ isLoaded: true }),
    });
    await waitForAudioPlayerReady(player, 100);
    check('synchronous ready event during addListener is handled and unsubscribed', player.removed === 1);
  }

  {
    const player = makePlayer({
      onSubscribe: (emit) => emit({ error: 'native source creation failed' }),
    });
    await expectReject(waitForAudioPlayerReady(player, 100), 'native source creation failed');
    check('synchronous load error during addListener is preserved and unsubscribed', player.removed === 1);
  }

  {
    const player = makePlayer();
    const ready = waitForAudioPlayerReady(player, 1000);
    player.emit({ isLoaded: true });
    await ready;
    check('asynchronous WAV-ready event resolves and removes its subscription', player.removed === 1);
  }

  {
    const player = makePlayer();
    const controller = new AbortController();
    const ready = waitForAudioPlayerReady(player, 1000, controller.signal);
    controller.abort();
    await expectReject(ready, 'Загрузка аудио отменена');
    check('cancelled loading removes its listener', player.removed === 1);
  }

  {
    const player = makePlayer();
    await expectReject(waitForAudioPlayerReady(player, 2), 'Истекло время ожидания');
    check('load timeout rejects and removes its listener', player.removed === 1);
  }

  {
    const player = makePlayer({ throwOnSubscribe: new Error('listener attach failed') });
    await expectReject(waitForAudioPlayerReady(player, 100), 'listener attach failed');
    check('listener registration errors reject instead of leaving preparation pending', player.removed === 0);
  }

  {
    let reads = 0;
    const player = makePlayer();
    Object.defineProperty(player, 'isLoaded', {
      get() {
        reads += 1;
        return reads > 1;
      },
    });
    await waitForAudioPlayerReady(player, 100);
    check('WAV readiness is rechecked after listener attachment', reads >= 2 && player.removed === 1);
  }

  await expectReject(waitForAudioPlayerReady(makePlayer(), 0), 'Тайм-аут загрузки аудио');
  console.log('All audio-player readiness race checks passed.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
