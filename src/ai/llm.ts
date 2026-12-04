/**
 * Необязательный режим «нейросеть»: учитель и поиск спрашивают модель Claude через API Anthropic.
 * Нужен собственный ключ пользователя (BYOK): он вводится в приложении, хранится только на устройстве и уходит
 * только на api.anthropic.com. В приложении нет встроенных ключей. Без ключа всё работает без интернета, на правилах.
 * Запросу уходят вопрос, название экрана и число выученных упражнений. Ноты, записи и файлы не отправляются.
 */
import type { Intent, InstKey } from './search';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
export const ENDPOINT = 'https://api.anthropic.com/v1/messages';

export interface LlmConfig {
  key: string;
  model: string;
  /** Только для проверок на тестовом сервере; в приложении не задаётся */
  endpoint?: string;
}

export type LlmErrorCode = 'key' | 'model' | 'limit' | 'net' | 'timeout' | 'bad';

export class LlmError extends Error {
  code: LlmErrorCode;
  constructor(code: LlmErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const llmErrorText = (e: unknown): string => {
  if (e instanceof LlmError) return e.message;
  return 'Нейросеть не ответила. Показываю ответ без неё.';
};

export const cleanKey = (s: string): string => s.replace(/\s+/g, '');
export const keyLooksValid = (s: string): boolean => cleanKey(s).length >= 20 && /^[\x21-\x7e]+$/.test(cleanKey(s));

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

interface Opt {
  maxTokens?: number;
  timeoutMs?: number;
  temperature?: number;
}

export async function complete(cfg: LlmConfig, system: string, turns: Turn[], opt: Opt = {}): Promise<string> {
  const key = cleanKey(cfg.key);
  if (!keyLooksValid(key)) throw new LlmError('key', 'Ключ не введён или записан неверно.');
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), opt.timeoutMs ?? 25000) : null;
  let res: Response;
  try {
    res = await fetch(cfg.endpoint ?? ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: cfg.model || DEFAULT_MODEL,
        max_tokens: opt.maxTokens ?? 400,
        temperature: opt.temperature ?? 0.4,
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
      }),
      signal: ctl?.signal,
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    const aborted = (e as { name?: string })?.name === 'AbortError';
    throw new LlmError(aborted ? 'timeout' : 'net', aborted ? 'Нейросеть слишком долго отвечает.' : 'Нет связи с нейросетью. Проверь интернет.');
  }
  if (timer) clearTimeout(timer);
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new LlmError('key', 'Ключ не подошёл. Проверь его в настройках ИИ.');
    if (res.status === 404) throw new LlmError('model', 'Такой модели нет. Проверь название модели в настройках ИИ.');
    if (res.status === 429 || res.status === 529) throw new LlmError('limit', 'Слишком много запросов или закончился лимит. Попробуй позже.');
    throw new LlmError('bad', `Нейросеть вернула ошибку ${res.status}.`);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new LlmError('bad', 'Нейросеть прислала непонятный ответ.');
  }
  const blocks = (data as { content?: { type?: string; text?: string }[] })?.content;
  const text = Array.isArray(blocks) ? blocks.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim() : '';
  if (!text) throw new LlmError('bad', 'Нейросеть прислала пустой ответ.');
  return text;
}

// ------------------------------------------------------------------------------------------------ учитель

export interface TeacherCtx {
  /** Название текущего экрана */
  screen: string;
  /** Короткая сводка прогресса, например «Гитара: 12 из 10000» */
  progress: string;
}

export const teacherSystem = (ctx: TeacherCtx): string =>
  [
    'Ты учитель музыки в приложении Music Master. В приложении: каталог по 10 000 упражнений для гитары, электрогитары, бас-гитары, синтезатора и барабанов (ноты, табулатура, звук, метроном), тюнер, «Студия» (запись голоса, дорожки, микс, мастеринг, экспорт WAV), «Поиск» и «Инструкция».',
    'Отвечай по-русски, простыми словами, не длиннее 120 слов, без Markdown и без списков из звёздочек. Давай конкретные шаги и числа (темп, число повторов, минуты).',
    'Отвечай только про обучение музыке, технику игры, ноты, запись, мастеринг, настройку инструмента и функции приложения. На другие темы вежливо скажи, что это вне твоей темы.',
    'Не выдумывай функции приложения, которых нет в списке выше. Если не уверен, так и скажи.',
    `Сейчас открыт экран: ${ctx.screen}. Прогресс ученика: ${ctx.progress}.`,
  ].join('\n');

export async function askTeacherLlm(cfg: LlmConfig, question: string, ctx: TeacherCtx, history: Turn[] = []): Promise<string> {
  const turns: Turn[] = [...history.slice(-6), { role: 'user', text: question.slice(0, 1200) }];
  // API требует, чтобы первое сообщение было от пользователя и роли чередовались
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const fixed: Turn[] = [];
  for (const t of turns) {
    const last = fixed[fixed.length - 1];
    if (last && last.role === t.role) last.text += `\n${t.text}`;
    else fixed.push({ ...t });
  }
  return complete(cfg, teacherSystem(ctx), fixed, { maxTokens: 450 });
}

// ------------------------------------------------------------------------------------------------ поиск

export type IntentPatch = Partial<Pick<Intent, 'insts' | 'levels' | 'key' | 'beats' | 'tempo'>> & { words?: string[] };

const INSTS: InstKey[] = ['dr', 'gt', 'eg', 'bs', 'sy'];
const ROOTS = ['До', 'Ре', 'Ми', 'Фа', 'Соль', 'Ля', 'Си'];

/** Ответ модели не доверяем: оставляем только известные значения */
export function sanitizePatch(raw: unknown): IntentPatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const out: IntentPatch = {};
  if (Array.isArray(o.insts)) {
    const v = o.insts.filter((x): x is InstKey => typeof x === 'string' && (INSTS as string[]).includes(x));
    if (v.length) out.insts = [...new Set(v)].slice(0, 3);
  }
  if (Array.isArray(o.levels)) {
    const v = o.levels.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 1 && x <= 5);
    if (v.length) out.levels = [...new Set(v)].sort().slice(0, 5);
  }
  const k = o.key as { root?: unknown; mode?: unknown } | null | undefined;
  if (k && typeof k.root === 'string' && (k.mode === 'major' || k.mode === 'minor')) {
    const m = /^(До|Ре|Ми|Фа|Соль|Ля|Си)(-диез|-бемоль)?$/.exec(k.root);
    if (m && ROOTS.includes(m[1])) out.key = { root: k.root, mode: k.mode };
  }
  if (o.beats === 3 || o.beats === 4) out.beats = o.beats;
  if (typeof o.tempo === 'number' && Number.isFinite(o.tempo)) out.tempo = Math.max(40, Math.min(240, Math.round(o.tempo)));
  if (Array.isArray(o.words)) {
    const w = o.words.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase().replace(/[^a-zа-яё0-9 -]/g, '').trim()).filter((x) => x.length >= 2 && x.length <= 24);
    if (w.length) out.words = w.slice(0, 6);
  }
  return Object.keys(out).length ? out : null;
}

export function extractJson(text: string): unknown {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

const UNDERSTAND_SYSTEM =
  'Ты разбираешь поисковый запрос музыканта. Верни ТОЛЬКО один JSON без пояснений и Markdown: ' +
  '{"insts":["dr|gt|eg|bs|sy"],"levels":[числа 1-5],"key":{"root":"Ми","mode":"minor"} или null,"beats":3 или 4 или null,"tempo":число или null,"words":["ключевые слова по-русски"]}. ' +
  'dr барабаны, gt акустическая гитара, eg электрогитара, bs бас-гитара, sy синтезатор. Уровень 1-2 лёгкий, 3 средний, 4-5 сложный. root: До, Ре, Ми, Фа, Соль, Ля, Си, можно с -диез или -бемоль. Пропусти то, чего в запросе нет.';

export async function understandQuery(cfg: LlmConfig, q: string): Promise<IntentPatch | null> {
  const text = await complete(cfg, UNDERSTAND_SYSTEM, [{ role: 'user', text: q.slice(0, 400) }], { maxTokens: 220, temperature: 0, timeoutMs: 15000 });
  return sanitizePatch(extractJson(text));
}
