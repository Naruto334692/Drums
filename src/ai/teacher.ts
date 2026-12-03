/**
 * ИИ-учитель без интернета: подсказки по текущему экрану, ответы из базы знаний, «что учить дальше» по выученному и
 * план занятия на нужное число минут. Это не нейросеть: ответы берутся из заранее написанных советов. Нейросеть
 * (по желанию, со своим ключом) подключается в src/ai/llm.ts и отвечает вместо базы знаний.
 */
import { LIB_FIRST, LIB_LAST } from '../data/library';
import { learnId, learnedCount, PIECES_PER_INST, SECTIONS, metaOf } from '../music/catalog';
import type { InstId } from '../music/core';
import type { Go } from './kb';
import { KB } from './kb';
import { lex } from './search';
import { norm, tokens } from './text';

export type TeacherInst = 'dr' | InstId;

export const TEACHER_INST_NAME: Record<TeacherInst, string> = {
  dr: 'Барабаны',
  gt: 'Гитара',
  eg: 'Электрогитара',
  bs: 'Бас-гитара',
  sy: 'Синтезатор',
};

// ------------------------------------------------------------------------------------------------ подсказки по экранам

export interface Tip {
  /** Короткий заголовок */
  title: string;
  lines: string[];
  go?: Go;
}

const TIPS: { test: (p: string) => boolean; tip: Tip }[] = [
  {
    test: (p) => p === '/' || p === '',
    tip: {
      title: 'Главная',
      lines: ['Выбери инструмент в «Каталоге» и начни с упражнения №1.', 'Нужно настроить гитару? Открой «Тюнер».', 'Записать голос или собрать трек можно в «Студии».'],
      go: { label: 'Открыть каталог', route: '/library' },
    },
  },
  {
    test: (p) => p.startsWith('/library'),
    tip: {
      title: 'Каталог',
      lines: ['Выбери раздел и уровень. Начинай с первого уровня, даже если кажется, что он лёгкий.', 'Нужное упражнение можно найти через «Поиск»: напиши, например, «лёгкий рифф в ми миноре».'],
      go: { label: 'Открыть поиск', route: '/search' },
    },
  },
  {
    test: (p) => p.startsWith('/piece/'),
    tip: {
      title: 'Упражнение',
      lines: ['Сначала сыграй медленно, 50–60 ударов в минуту, и следи за подсвеченной нотой.', 'Три чистых повтора подряд: прибавь 5 ударов в минуту. Потом отметь «Выучено».', 'Сложный такт разбери отдельно и повтори его 5 раз.'],
    },
  },
  {
    test: (p) => p.startsWith('/rhythm/'),
    tip: {
      title: 'Ритм на барабанах',
      lines: ['Сначала прохлопай ритм руками под метроном, потом садись за барабаны.', 'Считай вслух: «раз-и, два-и, три-и, четыре-и». Бочка и малый должны попадать на счёт.', 'Три чистых повтора: прибавь темп на 5.'],
    },
  },
  {
    test: (p) => p.startsWith('/tuner'),
    tip: {
      title: 'Тюнер',
      lines: ['Разреши микрофон и сыграй одну открытую струну, остальные пусть молчат.', 'Стрелка в центре и зелёный цвет значат, что струна настроена. Подтягивай строй снизу, от низкого звука к нужному.', 'После настройки всех струн проверь первую ещё раз: гриф «плывёт».'],
    },
  },
  {
    test: (p) => p.startsWith('/studio'),
    tip: {
      title: 'Студия',
      lines: ['Для голоса надень наушники, иначе микрофон запишет музыку из колонок.', 'Следи, чтобы громкость на индикаторе не доходила до красного. Лучше записать тише, чем с перегрузкой.', 'Мастеринг в конце: сравни «Микс» и «Мастер» на одной громкости.'],
      go: { label: 'Как делать мастеринг', route: '/search?q=мастеринг' },
    },
  },
  {
    test: (p) => p.startsWith('/track'),
    tip: {
      title: 'Свой трек',
      lines: ['Загрузи свою композицию и играй поверх неё. Включи метроном, чтобы остаться в темпе.', 'Если трек быстрый, замедли его, не меняя высоты звука, и разучи по частям.'],
    },
  },
  {
    test: (p) => p.startsWith('/search'),
    tip: {
      title: 'Поиск',
      lines: ['Пиши обычными словами: «бас 808», «бесплатный компрессор», «вальс для синтезатора до мажор».', 'Для нот и треков вне приложения ниже будут ссылки на внешние сервисы.'],
    },
  },
  {
    test: (p) => p.startsWith('/help'),
    tip: {
      title: 'Инструкция',
      lines: ['Нажми на функцию, чтобы увидеть три шага и перейти к ней.', 'Если не нашёл нужное, спроси учителя или загляни в «Поиск».'],
    },
  },
  {
    test: (p) => p.startsWith('/plan'),
    tip: { title: 'План', lines: ['Лучше заниматься по 15–20 минут каждый день, чем по два часа раз в неделю.'] },
  },
  {
    test: (p) => p.startsWith('/course') || p.startsWith('/module'),
    tip: { title: 'Курс барабанов', lines: ['Иди по модулям по порядку: каждый следующий ритм опирается на предыдущий.', 'Не переходи дальше, пока не получается три чистых повтора подряд.'] },
  },
  {
    test: (p) => p.startsWith('/reading') || p.startsWith('/notation'),
    tip: { title: 'Чтение нот', lines: ['Читай по одной ноте, а не по буквам: смотри на форму группы нот.', 'Если ноты пока тяжело читать, играй по табулатуре и подсвеченным нотам.'] },
  },
];

const DEFAULT_TIP: Tip = { title: 'Совет', lines: ['Занимайся понемногу каждый день. Чистота важнее скорости.'] };

export function tipFor(pathname: string): Tip {
  return TIPS.find((t) => t.test(pathname))?.tip ?? DEFAULT_TIP;
}

// ------------------------------------------------------------------------------------------------ что учить дальше

export interface NextStep {
  inst: TeacherInst;
  name: string;
  /** Номер следующего упражнения, 1…10000; 0, если всё выучено */
  n: number;
  learned: number;
  total: number;
  /** Раздел следующего упражнения, если известен */
  section?: string;
  route: string;
}

const learnedDrums = (learned: Set<number>): number => {
  let c = 0;
  learned.forEach((id) => {
    if (id >= LIB_FIRST && id <= LIB_LAST) c++;
  });
  return c;
};

export function nextStep(learned: Set<number>, inst: TeacherInst): NextStep {
  const name = TEACHER_INST_NAME[inst];
  if (inst === 'dr') {
    const done = learnedDrums(learned);
    let i = 0;
    while (i < 10000 && learned.has(LIB_FIRST + i)) i++;
    const n = i >= 10000 ? 0 : i + 1;
    return { inst, name, n, learned: done, total: 10000, route: n ? `/rhythm/${LIB_FIRST + i}` : '/library' };
  }
  let n = 1;
  while (n <= PIECES_PER_INST && learned.has(learnId(inst, n))) n++;
  const done = learnedCount(learned, inst);
  if (n > PIECES_PER_INST) return { inst, name, n: 0, learned: done, total: PIECES_PER_INST, route: '/library' };
  const meta = metaOf(inst, n);
  return { inst, name, n, learned: done, total: PIECES_PER_INST, section: SECTIONS[inst][meta.section]?.label, route: `/piece/${inst}/${n}` };
}

/** По каждому инструменту: следующий шаг. Сначала идут те, где уже есть прогресс (человек учит именно это) */
export function nextSteps(learned: Set<number>): NextStep[] {
  const all = (['dr', 'gt', 'eg', 'bs', 'sy'] as TeacherInst[]).map((i) => nextStep(learned, i));
  return all.sort((a, b) => b.learned - a.learned);
}

// ------------------------------------------------------------------------------------------------ план занятия

export interface PlanBlock {
  minutes: number;
  title: string;
  text: string;
  go?: Go;
}

export function buildPlan(minutes: number, learned: Set<number>, inst?: TeacherInst): PlanBlock[] {
  const total = Math.max(5, Math.min(120, Math.round(minutes)));
  const focus = inst ?? nextSteps(learned)[0].inst;
  const nx = nextStep(learned, focus);
  const name = nx.name.toLowerCase();
  const parts = (share: number) => Math.max(1, Math.round(total * share));
  const warm = parts(0.2);
  const fresh = parts(0.45);
  const review = parts(0.2);
  const play = Math.max(1, total - warm - fresh - review);
  const out: PlanBlock[] = [];
  if (focus === 'gt' || focus === 'eg' || focus === 'bs') {
    out.push({ minutes: 1, title: 'Настрой инструмент', text: 'Открой тюнер и проверь все струны. Настроенный инструмент учит слух.', go: { label: 'Тюнер', route: '/tuner' } });
  }
  out.push({ minutes: warm, title: 'Разминка', text: 'Простое упражнение или гамма на 50–60 ударах в минуту: расслабь руки, без спешки.' });
  out.push({
    minutes: fresh,
    title: nx.n ? `Новое: ${name}, упражнение № ${nx.n}` : `Новое: ${name}`,
    text: nx.n ? `${nx.section ? `Раздел «${nx.section}». ` : ''}Разбери по частям, по 1–2 такта, и сыграй целиком с метрономом. Три чистых повтора: отметь «Выучено».` : 'Все упражнения выучены. Открой каталог и вернись к самым сложным уровням.',
    go: { label: nx.n ? 'Открыть упражнение' : 'Каталог', route: nx.route },
  });
  out.push({ minutes: review, title: 'Повтори вчерашнее', text: 'Сыграй то, что учил в прошлый раз, на 5 ударов в минуту быстрее. Если сбиваешься, вернись на прежний темп.' });
  out.push({ minutes: play, title: 'Для удовольствия', text: 'Поиграй под свой трек или просто импровизируй. Записать себя можно в «Студии»: так слышны ошибки.', go: { label: 'Студия', route: '/studio' } });
  return out;
}

// ------------------------------------------------------------------------------------------------ вопросы

export interface Answer {
  /** Откуда ответ: база знаний, план, «что дальше» или ничего не найдено */
  kind: 'kb' | 'plan' | 'next' | 'greet' | 'none';
  title: string;
  text: string;
  go?: Go;
  /** Похожие темы (названия) */
  related: { id: string; title: string }[];
  plan?: PlanBlock[];
  next?: NextStep[];
}

const GREET = /^(привет|здравствуй|здравствуйте|добрый день|добрый вечер|доброе утро|хай|hello|hi)(?:[^а-яa-z0-9]|$)/;
const NEXT = /(?:^|[^а-яa-z0-9])(?:что (?:мне |теперь )*(?:дальше|учить|играть|разучи[а-я]*)|чему учиться|следующ[а-я]* упражн|с чего продолж|продолж[а-я]* обучен|на чем остан)/;
const PLAN = /(?:^|[^а-яa-z0-9])(?:план|расписан)/;
const MIN = /(\d{1,3})\s*(?:мин|минут)/;

export interface AskContext {
  learned: Set<number>;
}

export function ask(q: string, ctx: AskContext): Answer {
  const n = norm(q);
  if (!n) return { kind: 'none', title: 'Задай вопрос', text: 'Напиши, что тебя интересует: например, «как играть баррэ» или «как убрать шум на записи».', related: [] };
  if (GREET.test(n) && n.length < 24) {
    return { kind: 'greet', title: 'Привет!', text: 'Я учитель. Могу подсказать по технике, нотам, записи и мастерингу, составить план занятия («план на 20 минут») и посоветовать, что учить дальше.', related: [] };
  }
  if (NEXT.test(n) || (n.split(' ').length <= 3 && /(?:^|[^а-я])дальше/.test(n))) {
    const steps = nextSteps(ctx.learned);
    const best = steps[0];
    const lead = best.n ? `Продолжай: ${best.name.toLowerCase()}, упражнение № ${best.n}${best.section ? ` (раздел «${best.section}»)` : ''}. Выучено ${best.learned} из ${best.total}.` : `${best.name}: все упражнения выучены.`;
    return { kind: 'next', title: 'Что учить дальше', text: lead, go: { label: 'Открыть', route: best.route }, related: [], next: steps };
  }
  if (PLAN.test(n)) {
    const m = MIN.exec(n);
    const mins = m ? Number(m[1]) : n.includes('полчаса') ? 30 : n.includes('час') ? 60 : 20;
    const plan = buildPlan(mins, ctx.learned);
    return { kind: 'plan', title: `План на ${mins} минут`, text: 'Вот как распределить занятие. Время подобрано под твои выученные упражнения.', related: [], plan };
  }
  const words = tokens(n);
  const scored = KB.map((e) => ({ e, sc: lex(words, `${e.title} ${e.title} ${e.kw}`) * 2 + lex(words, e.text) * 0.5 })).filter((x) => x.sc >= 1.9).sort((a, b) => b.sc - a.sc);
  if (!scored.length) {
    return {
      kind: 'none',
      title: 'Готового ответа нет',
      text: 'Я отвечаю на вопросы про технику, ноты, настройку, запись и мастеринг. Попробуй переформулировать или найди нужное через «Поиск».',
      go: { label: 'Искать в приложении', route: `/search?q=${encodeURIComponent(q.trim())}` },
      related: [],
    };
  }
  const top = scored[0].e;
  return { kind: 'kb', title: top.title, text: top.text, go: top.go, related: scored.slice(1, 4).map((x) => ({ id: x.e.id, title: x.e.title })) };
}

export function answerById(id: string): Answer | null {
  const e = KB.find((k) => k.id === id);
  return e ? { kind: 'kb', title: e.title, text: e.text, go: e.go, related: [] } : null;
}
