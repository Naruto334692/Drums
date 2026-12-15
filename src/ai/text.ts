/** Разбор текста для поиска и учителя: нормализация, лёгкая основа слов, перевод частых слов на английский для внешних сервисов */

export const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9#♯♭\-\s/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const STOP = new Set(
  (
    'и в во на для с со по как что это мне мой моя мое мои нужен нужна нужно нужны хочу хотел хотела найди найти покажи дай дайте ищу ищем есть где ' +
    'под из от при или без про ли бы не но то же все всё мне можно надо какой какая какие какое чтобы чем тебе ты я мы вы он она они там тут уже ещё еще ' +
    'очень самый самые лучше хорошо хороший хорошие подскажи посоветуй пожалуйста за до об о у к а the a an for of to in on and or with'
  ).split(' '),
);

/** Основа слова: первые пять букв (достаточно, чтобы «гитара», «гитары», «гитарный» совпали) */
export const stem = (w: string): string => (w.length > 5 ? w.slice(0, 5) : w);

/** Значимые слова запроса в виде основ */
export function tokens(s: string): string[] {
  const out: string[] = [];
  for (const w of norm(s).split(' ')) {
    if (w.length < 2 || STOP.has(w) || (/^\d+$/.test(w) && w.length < 3)) continue;
    out.push(stem(w));
  }
  return out;
}

const EN: Record<string, string> = {
  гитар: 'guitar',
  электр: 'electric guitar',
  акуст: 'acoustic guitar',
  бас: 'bass',
  синте: 'synth',
  клавиш: 'keys',
  пиани: 'piano',
  рояль: 'piano',
  орган: 'organ',
  барабан: 'drums',
  ударн: 'drums',
  бочка: 'kick',
  бочку: 'kick',
  малый: 'snare',
  хлопо: 'clap',
  хэт: 'hihat',
  хай: 'hihat',
  том: 'tom',
  тарел: 'cymbal',
  рифф: 'riff',
  соло: 'solo',
  блюз: 'blues',
  рок: 'rock',
  джаз: 'jazz',
  метал: 'metal',
  поп: 'pop',
  фанк: 'funk',
  регги: 'reggae',
  диско: 'disco',
  хаус: 'house',
  хипхо: 'hip hop',
  баллад: 'ballad',
  аккор: 'chords',
  гамма: 'scale',
  гаммы: 'scale',
  арпед: 'arpeggio',
  мелод: 'melody',
  ритм: 'rhythm',
  грув: 'groove',
  голос: 'vocal',
  вокал: 'vocal',
  шум: 'noise',
  удар: 'hit',
  эффек: 'effect',
  компр: 'compressor',
  ревер: 'reverb',
  эквал: 'equalizer',
  лимит: 'limiter',
  дилей: 'delay',
  задер: 'delay',
  искаж: 'distortion',
  усили: 'amp',
  песня: 'song',
  песни: 'song',
  трек: 'track',
  минус: 'backing track',
  бэкин: 'backing track',
  ноты: 'sheet music',
  табул: 'tabs',
  мажор: 'major',
  минор: 'minor',
  медле: 'slow',
  быстр: 'fast',
  спокой: 'calm',
  весел: 'happy',
  груст: 'sad',
  космо: 'space',
  природ: 'nature',
  дождь: 'rain',
  ветер: 'wind',
  море: 'sea',
  город: 'city',
  шаги: 'footsteps',
  дверь: 'door',
  аплод: 'applause',
  смех: 'laughter',
  взрыв: 'explosion',
};

/** Грубый перевод значимых слов на английский: внешние сервисы со звуками и плагинами живут на английском */
export function toEnglish(q: string): string {
  const words = norm(q).split(' ');
  const out: string[] = [];
  for (const w of words) {
    if (w.length < 2 || STOP.has(w)) continue;
    const hit = EN[stem(w)] ?? EN[w];
    if (hit) out.push(hit);
    else if (/^[a-z0-9#\-]+$/.test(w)) out.push(w);
  }
  return [...new Set(out.join(' ').split(' '))].join(' ').trim();
}

export const enc = (s: string): string => encodeURIComponent(s);
