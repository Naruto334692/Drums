/**
 * Умный поиск: разбирает запрос обычными словами («лёгкий рифф в ми миноре для электрогитары») на инструмент, уровень,
 * тональность, размер и ключевые слова, а затем ищет по упражнениям каталога, звукам и ритмам студии, плагинам,
 * советам учителя и функциям приложения. Для нот и треков вне приложения строит ссылки на поиск сторонних сервисов.
 *
 * Это не нейросеть: разбор правилами и поиск по словам работают без интернета и мгновенно. Нейросеть можно
 * подключить по своему ключу (src/ai/llm.ts): она уточняет разбор, а поиск остаётся тем же.
 */
import { entryAt, filterLibrary, SECTIONS as DRUM_SECTIONS } from '../data/library';
import { getPiece, rangeOf, SECTIONS } from '../music/catalog';
import type { InstId } from '../music/core';
import { MASTER_PRESETS } from '../studio/dsp';
import { GROOVES, SOUNDS } from '../studio/gen';
import { FEATURES } from './features';
import { KB } from './kb';
import { KIND_LABEL, PLUGINS } from './plugins';
import { enc, norm, stem, toEnglish, tokens } from './text';

export type InstKey = 'dr' | InstId;

export interface Intent {
  raw: string;
  insts: InstKey[];
  levels: number[];
  key: { root: string; mode: 'major' | 'minor' } | null;
  beats: 3 | 4 | null;
  tempo: number | null;
  /** Основы значимых слов запроса (без инструмента, уровня, тональности) */
  words: string[];
  wants: { notes: boolean; tracks: boolean; sounds: boolean; plugins: boolean };
  /** Пользователь прямо назвал, что ищет (ноты, звуки, плагины…) */
  explicit: boolean;
  /** Что понято, для показа чипами */
  understood: string[];
}

const INST_NAME: Record<InstKey, string> = { dr: 'Барабаны', gt: 'Гитара', eg: 'Электрогитара', bs: 'Бас-гитара', sy: 'Синтезатор' };

const has = (n: string, pat: string) => new RegExp(`(?:^|[^а-яa-z0-9])(?:${pat})`, 'i').test(n);
const strip = (n: string, pat: string) => n.replace(new RegExp(`(^|[^а-яa-z0-9])(?:${pat})`, 'gi'), '$1 ');

const P = {
  dr: 'барабан[а-я]*|ударн[а-я]*|драм[а-я]*|drums?|хай-?хэт[а-я]*|хэт[а-я]*|бочк[а-я]*|тарелк[а-я]*|том-?том[а-я]*|барабанщик[а-я]*',
  eg: 'электро[а-я-]*|эл\\.?\\s*гитар[а-я]*|рифф[а-я]*|овердрайв[а-я]*|дисторш[а-я]*|перегруз[а-я]*|пауэр[а-я-]*|паурэ|метал[а-я]*|рок-?гитар[а-я]*|лик(?![а-я])|лики|соло|electric',
  gtOnly: 'акустическ[а-я]*|классическ[а-я]*|бой(?![а-я])|перебор[а-я]*|баррэ|барре|укулеле',
  gt: 'гитар[а-я]*|guitar',
  bs: 'бас(?![а-я])|бас-?гитар[а-я]*|басов[а-я]*|басист[а-я]*|уокинг[а-я-]*|контрабас[а-я]*|слэп|слап|bass',
  sy: 'синтезатор[а-я]*|синт(?![а-я])|клавиш[а-я]*|пианин[а-я]*|фортепиан[а-я]*|пиано|рояль|орган(?![а-я])|keys|piano|synth',
  notes: 'ноты|нот(?![а-я])|партитур[а-я]*|табулатур[а-я]*|табы|упражнени[а-я]*|аккорд[а-я]*|гамм[а-я]*|мелоди[а-я]*|разучи[а-я]*|разбор[а-я]*',
  tracks: 'трек[а-я]*|песн[а-я]*|минус[а-я]*|бэкинг[а-я]*|backing|караоке|композици[а-я]*',
  sounds: 'звук[а-я]*|сэмпл[а-я]*|семпл[а-я]*|эффект[а-я]*|шум[а-я]*|петл[а-я]*|луп[а-я]*|loop|sample|клэп|хлопок|хлопк[а-я]*',
  plugins: 'плагин[а-я]*|vst3?|clap|программ[а-я]*|daw|дав(?![а-я])|компрессор[а-я]*|реверб[а-я]*|эквалайзер[а-я]*|лимитер[а-я]*|усилител[а-я]*|комбик[а-я]*|педал[а-я]*|амп(?![а-я])',
  easy: 'начинающ[а-я]*|новичк[а-я]*|нович[а-я]*|с нуля|легк[а-я]*|лёгк[а-я]*|прост[а-я]*|базов[а-я]*|азы|перв(?:ы[йе]|ое|ая)',
  mid: 'средн[а-я]*',
  hard: 'сложн[а-я]*|трудн[а-я]*|продвинут[а-я]*|профи|эксперт[а-я]*|быстр[а-я]*',
};

const NOTE_RU: Record<string, string> = { c: 'До', d: 'Ре', e: 'Ми', f: 'Фа', g: 'Соль', a: 'Ля', b: 'Си' };
const ACC_RU: Record<string, string> = { '#': '-диез', '♯': '-диез', диез: '-диез', b: '-бемоль', '♭': '-бемоль', бемоль: '-бемоль' };

function parseKey(n: string): { key: Intent['key']; rest: string; label: string } {
  const ru = /(?:^|[^а-яa-z0-9])(до|ре|ми|фа|соль|ля|си)(?:[- ]?(диез|бемоль|#|♯|♭))?\s+(мажор|минор)[а-я]*/.exec(n);
  if (ru) {
    const root = ru[1][0].toUpperCase() + ru[1].slice(1) + (ru[2] ? ACC_RU[ru[2]] : '');
    const mode = ru[3] === 'мажор' ? 'major' : 'minor';
    return { key: { root, mode }, rest: n.replace(ru[0], ' '), label: `${root} ${ru[3]}` };
  }
  const en = /(?:^|[^a-zа-я0-9])([a-g])(#|b|♯|♭)?\s?(m(?![a-z])|min(?:or)?(?![a-z])|maj(?:or)?(?![a-z]))/.exec(n);
  if (en) {
    const root = NOTE_RU[en[1]] + (en[2] ? ACC_RU[en[2]] : '');
    const mode = en[3].startsWith('maj') ? 'major' : 'minor';
    return { key: { root, mode }, rest: n.replace(en[0], ' '), label: `${root} ${mode === 'major' ? 'мажор' : 'минор'}` };
  }
  return { key: null, rest: n, label: '' };
}

export function parseQuery(raw: string): Intent {
  let n = norm(raw);
  const understood: string[] = [];
  const insts: InstKey[] = [];
  const add = (k: InstKey) => {
    if (!insts.includes(k)) insts.push(k);
  };
  const hasDr = has(n, P.dr);
  const hasEg = has(n, P.eg);
  const hasGtOnly = has(n, P.gtOnly);
  const hasGt = has(n, P.gt);
  const hasBs = has(n, P.bs);
  const hasSy = has(n, P.sy);
  if (hasDr) add('dr');
  if (hasEg) add('eg');
  if (hasGtOnly) add('gt');
  if (hasGt && !hasEg && !hasGtOnly && !hasBs) {
    add('gt');
    add('eg');
  } else if (hasGt && hasGtOnly) add('gt');
  if (hasBs) add('bs');
  if (hasSy) add('sy');
  // «грув» без инструмента: барабаны и бас, но не мешаем явному выбору
  for (const p of [P.dr, P.eg, P.gtOnly, P.gt, P.bs, P.sy]) n = strip(n, p);
  insts.forEach((k) => understood.push(INST_NAME[k]));

  const levels: number[] = [];
  const lv = /уров[а-я]*\s*([1-5])|([1-5])\s*-?\s*(?:й\s*)?уров/.exec(n);
  if (lv) {
    levels.push(Number(lv[1] ?? lv[2]));
    n = n.replace(lv[0], ' ');
  } else if (has(n, P.easy)) {
    levels.push(1, 2);
    n = strip(n, P.easy);
  } else if (has(n, P.mid)) {
    levels.push(3);
    n = strip(n, P.mid);
  } else if (has(n, P.hard)) {
    levels.push(4, 5);
    n = strip(n, P.hard);
  }
  if (levels.length) understood.push(levels.length === 1 ? `Уровень ${levels[0]}` : `Уровни ${levels[0]}–${levels[levels.length - 1]}`);

  const k = parseKey(n);
  n = k.rest;
  if (k.key) understood.push(k.label);

  let beats: 3 | 4 | null = null;
  if (/(?:^|[^0-9])3\s?\/\s?4|вальс|в три/.test(n)) {
    beats = 3;
    n = n.replace(/3\s?\/\s?4|вальс[а-я]*|в три/g, ' ');
  } else if (/(?:^|[^0-9])4\s?\/\s?4/.test(n)) {
    beats = 4;
    n = n.replace(/4\s?\/\s?4/g, ' ');
  }
  if (beats) understood.push(`Размер ${beats}/4`);

  let tempo: number | null = null;
  const tp = /(\d{2,3})\s*(?:bpm|бпм|уд[а-я]*)/.exec(n);
  if (tp) {
    tempo = Math.max(40, Math.min(240, Number(tp[1])));
    n = n.replace(tp[0], ' ');
    understood.push(`Темп ${tempo}`);
  }

  const wants = { notes: has(n, P.notes), tracks: has(n, P.tracks), sounds: has(n, P.sounds), plugins: has(n, P.plugins) };
  const explicit = wants.notes || wants.tracks || wants.sounds || wants.plugins;
  if (!explicit) {
    wants.notes = wants.tracks = wants.sounds = wants.plugins = true;
  }
  const generic = new Set(['ноты', 'нот', 'трек', 'звук', 'плаги', 'песн', 'упраж', 'музык', 'прогр', 'эффек']);
  const words = tokens(n).filter((w) => !generic.has(w));
  return { raw, insts, levels, key: k.key, beats, tempo, words, wants, explicit, understood };
}

// ------------------------------------------------------------------------------------------------ оценка слов

const docCache = new Map<string, Set<string>>();
function docSet(text: string): Set<string> {
  let s = docCache.get(text);
  if (!s) {
    s = new Set(tokens(text));
    if (docCache.size > 3000) docCache.clear();
    docCache.set(text, s);
  }
  return s;
}
export function lex(words: string[], text: string): number {
  if (!words.length) return 0;
  const set = docSet(text);
  let sc = 0;
  for (const w of words) if (set.has(w)) sc += 1;
  return sc;
}

// ------------------------------------------------------------------------------------------------ результаты

export type HitKind = 'piece' | 'section' | 'sound' | 'groove' | 'master' | 'plugin' | 'kb' | 'feature';

export interface Hit {
  id: string;
  kind: HitKind;
  title: string;
  sub: string;
  badge?: string;
  /** Переход внутри приложения */
  route?: string;
  /** Внешняя ссылка */
  url?: string;
  score: number;
}

export interface WebLink {
  id: string;
  group: 'notes' | 'tracks' | 'sounds' | 'plugins';
  title: string;
  note: string;
  url: string;
}

export interface SearchResult {
  intent: Intent;
  sections: Hit[];
  pieces: Hit[];
  studio: Hit[];
  plugins: Hit[];
  help: Hit[];
  web: WebLink[];
}

const keyMatches = (label: string, key: NonNullable<Intent['key']>): boolean =>
  label.startsWith(key.root + ' ') && label.includes(key.mode === 'major' ? 'мажор' : 'минор');

const SCAN_CAP = 2500;
const plural = (n: number, a: string, b: string, c: string) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c);

function pieceHits(inst: InstId, it: Intent, limit: number, skip: number): { sections: Hit[]; pieces: Hit[] } {
  const secs = SECTIONS[inst];
  const name = INST_NAME[inst];
  const scored = secs.map((s, i) => ({ i, sc: lex(it.words, `${s.label} ${s.about}`) }));
  const anyLex = it.words.length > 0 && scored.some((x) => x.sc > 0);
  const chosen = (anyLex ? scored.filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc) : scored).slice(0, anyLex ? 3 : secs.length);
  const levels = it.levels.length ? it.levels : [0];
  const sections: Hit[] = [];
  for (const { i, sc } of chosen) {
    const lv = levels[0];
    const [a, b] = rangeOf(inst, i, lv);
    sections.push({
      id: `sec:${inst}:${i}:${lv}`,
      kind: 'section',
      title: `${name}: ${secs[i].label}`,
      sub: `${secs[i].about} ${lv ? `Уровень ${lv}` : 'Все уровни'}, упражнения №${a}–${b}.`,
      badge: lv ? `Ур. ${lv}` : undefined,
      route: `/piece/${inst}/${a}`,
      score: sc + (anyLex ? 1 : 0),
    });
  }
  const pieces: Hit[] = [];
  if (!it.key && !it.beats && !anyLex) return { sections, pieces };
  const pool: Hit[] = [];
  let scanned = 0;
  const need = (limit + skip) * 3;
  outer: for (const { i, sc } of chosen) {
    for (const lv of levels) {
      const [a, b] = rangeOf(inst, i, lv);
      for (let n = a; n <= b; n++) {
        if (++scanned > SCAN_CAP) break outer;
        const p = getPiece(inst, n);
        if (!p) continue;
        if (it.key && !keyMatches(p.score.key.label, it.key)) continue;
        if (it.beats && p.score.beats !== it.beats) continue;
        const l = lex(it.words, `${p.title} ${p.sub}`);
        const tempoBonus = it.tempo ? Math.max(0, 1 - Math.abs(p.bpm - it.tempo) / 60) : 0;
        pool.push({
          id: `piece:${inst}:${n}`,
          kind: 'piece',
          title: `${name} № ${n}: ${p.title}`,
          sub: `${p.sub}. ${p.bpm} BPM, ${p.score.bars} ${plural(p.score.bars, 'такт', 'такта', 'тактов')}.`,
          badge: p.score.key.label,
          route: `/piece/${inst}/${n}`,
          score: sc * 2 + l + tempoBonus - n / 1e6,
        });
        if (pool.length >= need) break outer;
      }
    }
  }
  pool.sort((x, y) => y.score - x.score);
  return { sections, pieces: pool.slice(skip, skip + limit) };
}

function drumHits(it: Intent, limit: number, skip: number): { sections: Hit[]; pieces: Hit[] } {
  const scored = DRUM_SECTIONS.map((s, i) => ({ i, sc: lex(it.words, `${s.label} ${s.about}`) }));
  const anyLex = it.words.length > 0 && scored.some((x) => x.sc > 0);
  const chosen = (anyLex ? scored.filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc) : scored).slice(0, anyLex ? 3 : 4);
  const lv = it.levels[0] ?? 0;
  const sections: Hit[] = [];
  const pieces: Hit[] = [];
  for (const { i, sc } of chosen) {
    const ids = filterLibrary({ section: i, level: lv, need: 0, query: '' });
    if (!ids.length) continue;
    const e = entryAt(ids[0]);
    sections.push({
      id: `dsec:${i}:${lv}`,
      kind: 'section',
      title: `Барабаны: ${DRUM_SECTIONS[i].label}`,
      sub: `${DRUM_SECTIONS[i].about} ${lv ? `Уровень ${lv}` : 'Все уровни'}, упражнений: ${ids.length}.`,
      badge: lv ? `Ур. ${lv}` : undefined,
      route: `/rhythm/${e.id}`,
      score: sc + (anyLex ? 1 : 0),
    });
    if (anyLex) {
      for (const idx of ids.slice(skip, skip + Math.min(limit, 3))) {
        const x = entryAt(idx);
        pieces.push({
          id: `dpiece:${x.id}`,
          kind: 'piece',
          title: `Барабаны № ${x.num}: ${x.section.label}`,
          sub: `Уровень ${x.level}, ${x.n} долей в такте.`,
          route: `/rhythm/${x.id}`,
          score: sc,
        });
      }
    }
  }
  return { sections, pieces: pieces.slice(0, limit) };
}

const SOUND_SYN: Record<string, string> = {
  kick: 'бочка бас-бочка kick удар низкий барабан',
  snare: 'малый снейр snare барабан',
  hat: 'хэт хай-хэт hihat закрытый тарелка',
  ohat: 'хэт открытый hihat тарелка',
  clap: 'хлопок клэп клап clap хлопки',
  tom: 'том том-том tom барабан',
  cow: 'ковбелл колокольчик cowbell перкуссия',
  shaker: 'шейкер маракасы перкуссия шуршание',
  sub: 'бас 808 саб суббас басс низкий',
  bass: 'бас синтбас bass синтезатор',
  stab: 'аккорд стаб удар синтезатор stab',
  pluck: 'щипок мелодия пэд лид pluck синтезатор',
};
const GROOVE_SYN = 'ритм барабаны грув бит';

function studioHits(it: Intent): Hit[] {
  const out: Hit[] = [];
  const w = it.words;
  for (const s of SOUNDS) {
    const sc = lex(w, `${s.name} ${SOUND_SYN[s.id] ?? ''}`);
    if (sc > 0) out.push({ id: `snd:${s.id}`, kind: 'sound', title: `Звук: ${s.name}`, sub: 'В студии: «Добавить» → «Звук». Рисунок из 16 шагов, можно выбрать ноту.', route: '/studio', score: sc });
  }
  GROOVES.forEach((g, i) => {
    const sc = lex(w, `${g.name} ${GROOVE_SYN}`);
    if (sc > 0) out.push({ id: `grv:${i}`, kind: 'groove', title: `Ритм барабанов: ${g.name}`, sub: `В студии: «Добавить» → «Барабаны». Обычно около ${g.bpm} BPM.`, route: '/studio', score: sc });
  });
  for (const m of MASTER_PRESETS) {
    const sc = lex(w, `${m.name} ${m.hint} мастеринг громкость`);
    if (sc > 0) out.push({ id: `mst:${m.id}`, kind: 'master', title: `Мастеринг: ${m.name}`, sub: `${m.hint}. Цель ${m.s.lufs} LUFS.`, route: '/studio', score: sc });
  }
  // «барабан» без других слов: покажем основные удары, если поиск про звуки
  if (!out.length && it.insts.includes('dr') && it.wants.sounds) {
    for (const id of ['kick', 'snare', 'hat']) {
      const s = SOUNDS.find((x) => x.id === id);
      if (s) out.push({ id: `snd:${id}`, kind: 'sound', title: `Звук: ${s.name}`, sub: 'В студии: «Добавить» → «Звук».', route: '/studio', score: 0.1 });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}

function pluginHits(it: Intent): Hit[] {
  const out: Hit[] = [];
  const w = it.words;
  const fromInst: string[] = [];
  if (it.insts.includes('eg')) fromInst.push('гитар', 'усили');
  if (it.insts.includes('sy')) fromInst.push('синте');
  if (it.insts.includes('dr')) fromInst.push('бараб');
  const ww = w.concat(fromInst.map((x) => stem(x)));
  for (const p of PLUGINS) {
    const sc = lex(ww, `${p.name} ${p.kw} ${p.what}`);
    if (sc > 0) {
      out.push({
        id: `plg:${p.id}`,
        kind: 'plugin',
        title: p.name,
        sub: `${KIND_LABEL[p.kind]}. ${p.what}`,
        badge: 'бесплатно',
        url: p.url ?? `https://duckduckgo.com/?q=${enc(`${p.name} ${p.maker} free download`)}`,
        score: sc,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

function helpHits(it: Intent): Hit[] {
  const out: Hit[] = [];
  const w = it.words.length ? it.words : [];
  for (const k of KB) {
    const sc = lex(w, `${k.title} ${k.title} ${k.kw}`);
    if (sc > 0) out.push({ id: `kb:${k.id}`, kind: 'kb', title: k.title, sub: k.text, route: k.go?.route, badge: k.go?.label, score: sc });
  }
  for (const f of FEATURES) {
    const sc = lex(w, `${f.title} ${f.kw}`);
    if (sc > 0) out.push({ id: `ft:${f.id}`, kind: 'feature', title: f.title, sub: f.short, route: f.route, badge: 'Функция', score: sc * 0.9 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Ссылки на поиск сторонних сервисов; сами сервисы и их лицензии приложение не проверяет */
export function webLinks(it: Intent): WebLink[] {
  const ru = [...it.insts.map((k) => INST_NAME[k].toLowerCase()), ...norm(it.raw).split(' ').filter((x) => x.length > 2)].join(' ');
  const base = it.raw;
  const en = toEnglish(it.raw) || toEnglish(ru) || base;
  const qEn = enc(en);
  const out: WebLink[] = [];
  if (it.wants.notes) {
    out.push({ id: 'musescore', group: 'notes', title: 'MuseScore: ноты', note: 'Большая база нот и табулатур, часть бесплатная', url: `https://musescore.com/sheetmusic?text=${qEn}` });
    out.push({ id: 'imslp', group: 'notes', title: 'IMSLP: классические ноты', note: 'Ноты, на которые закончились авторские права', url: `https://imslp.org/index.php?search=${qEn}&title=Special%3ASearch` });
  }
  if (it.wants.tracks) {
    out.push({ id: 'yt', group: 'tracks', title: 'YouTube: минусовки и бэкинг-треки', note: 'Играй под готовую фонограмму', url: `https://www.youtube.com/results?search_query=${enc(`${norm(base)} минус backing track`)}` });
    out.push({ id: 'fma', group: 'tracks', title: 'Free Music Archive', note: 'Музыка со свободными лицензиями', url: `https://freemusicarchive.org/search?quicksearch=${qEn}` });
    out.push({ id: 'jamendo', group: 'tracks', title: 'Jamendo', note: 'Независимые исполнители, лицензии Creative Commons', url: `https://www.jamendo.com/search?q=${qEn}` });
    out.push({ id: 'pixabay-m', group: 'tracks', title: 'Pixabay: музыка', note: 'Бесплатная музыка для видео и проектов', url: `https://pixabay.com/music/search/${enc(en.replace(/\s+/g, '-'))}/` });
  }
  if (it.wants.sounds) {
    out.push({ id: 'freesound', group: 'sounds', title: 'Freesound: звуки и семплы', note: 'Огромная база звуков, у каждого своя лицензия', url: `https://freesound.org/search/?q=${qEn}` });
  }
  if (it.wants.plugins) {
    out.push({ id: 'plugins-web', group: 'plugins', title: 'Искать бесплатные плагины', note: 'Результаты поисковой системы, проверяй сайт производителя', url: `https://duckduckgo.com/?q=${enc(`free VST3 plugin ${en}`)}` });
  }
  return out;
}

export interface SearchOptions {
  /** Сколько упражнений показывать */
  limit?: number;
  /** Сколько упражнений пропустить («показать ещё») */
  skip?: number;
}

export function runSearch(it: Intent, opt: SearchOptions = {}): SearchResult {
  const limit = opt.limit ?? 6;
  const skip = opt.skip ?? 0;
  const sections: Hit[] = [];
  const pieces: Hit[] = [];
  if (it.wants.notes) {
    const all: InstKey[] = it.insts.length ? it.insts : ['gt', 'eg', 'bs', 'sy', 'dr'];
    const per = it.insts.length ? Math.max(2, Math.ceil(limit / it.insts.length)) : 2;
    for (const k of all) {
      const r = k === 'dr' ? drumHits(it, per, skip) : pieceHits(k, it, per, skip);
      sections.push(...r.sections.slice(0, it.insts.length ? 3 : 1));
      pieces.push(...r.pieces);
    }
  }
  return {
    intent: it,
    sections: sections.sort((a, b) => b.score - a.score).slice(0, it.insts.length ? 6 : 5),
    pieces: pieces.sort((a, b) => b.score - a.score).slice(0, limit),
    studio: it.wants.sounds || it.wants.tracks ? studioHits(it) : [],
    plugins: it.wants.plugins ? pluginHits(it) : [],
    help: helpHits(it),
    web: webLinks(it),
  };
}

export function search(q: string, opt?: SearchOptions): SearchResult {
  return runSearch(parseQuery(q), opt);
}

/** Слить разбор нейросети (уже проверенный) с правилами: нейросеть дополняет, но не стирает то, что понято правилами */
export function mergeIntent(base: Intent, patch: Partial<Pick<Intent, 'insts' | 'levels' | 'key' | 'beats' | 'tempo'>> & { words?: string[] }): Intent {
  const next: Intent = { ...base, understood: [...base.understood] };
  if (patch.insts?.length && !base.insts.length) {
    next.insts = patch.insts;
    patch.insts.forEach((k) => next.understood.push(INST_NAME[k]));
  }
  if (patch.levels?.length && !base.levels.length) {
    next.levels = patch.levels;
    next.understood.push(patch.levels.length === 1 ? `Уровень ${patch.levels[0]}` : `Уровни ${patch.levels[0]}–${patch.levels[patch.levels.length - 1]}`);
  }
  if (patch.key && !base.key) {
    next.key = patch.key;
    next.understood.push(`${patch.key.root} ${patch.key.mode === 'major' ? 'мажор' : 'минор'}`);
  }
  if (patch.beats && !base.beats) next.beats = patch.beats;
  if (patch.tempo && !base.tempo) next.tempo = patch.tempo;
  if (patch.words?.length) {
    const extra = tokens(patch.words.join(' '));
    next.words = [...new Set([...base.words, ...extra])];
  }
  return next;
}

