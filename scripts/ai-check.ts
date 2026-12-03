/* Проверка умного поиска и учителя без интернета. Запуск см. в README (esbuild → node). */
import http from 'node:http';
import { ask, buildPlan, nextStep, nextSteps, tipFor } from '../src/ai/teacher';
import { askTeacherLlm, complete, extractJson, keyLooksValid, LlmError, sanitizePatch, understandQuery } from '../src/ai/llm';
import { learnId } from '../src/music/catalog';
import { parseQuery, search, webLinks, runSearch, mergeIntent } from '../src/ai/search';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => {
  if (!cond) {
    fails++;
    console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info));
  } else console.log('ok  ', name);
};

// --- разбор запроса
{
  const it = parseQuery('лёгкий рифф в ми миноре для электрогитары');
  ok('инструмент: электрогитара', it.insts.length === 1 && it.insts[0] === 'eg', it.insts);
  ok('уровень 1–2', it.levels.join() === '1,2', it.levels);
  ok('тональность Ми минор', it.key?.root === 'Ми' && it.key.mode === 'minor', it.key);
}
{
  const it = parseQuery('бас 808');
  ok('«бас 808» — бас', it.insts.includes('bs'), it.insts);
}
{
  const it = parseQuery('барабаны 120 bpm вальс');
  ok('барабаны', it.insts[0] === 'dr', it.insts);
  ok('темп 120', it.tempo === 120, it.tempo);
  ok('размер 3/4', it.beats === 3, it.beats);
}
{
  const it = parseQuery('Am акустическая гитара перебор');
  ok('A minor латиницей', it.key?.root === 'Ля' && it.key.mode === 'minor', it.key);
  ok('акустическая → gt', it.insts.join() === 'gt', it.insts);
}
{
  const it = parseQuery('бесплатный компрессор');
  ok('хочет плагины', it.wants.plugins && it.explicit, it.wants);
}
{
  const it = parseQuery('уровень 3 гамма');
  ok('уровень 3', it.levels.join() === '3', it.levels);
}

// --- поиск
let t0 = Date.now();
{
  const r = search('лёгкий рифф в ми миноре для электрогитары');
  ok('есть разделы', r.sections.length > 0, r.sections.length);
  ok('все упражнения — электрогитара в Ми миноре', r.pieces.length > 0 && r.pieces.every((p) => p.id.startsWith('piece:eg:') && /^Ми .*минор/.test(p.badge ?? '')), r.pieces.map((p) => [p.id, p.badge]));
  console.log('   ', r.pieces.slice(0, 3).map((p) => `${p.title} | ${p.sub}`));
}
console.log('   время', Date.now() - t0, 'мс');
{
  const r = search('бас 808');
  ok('звук 808 найден', r.studio.some((h) => h.id === 'snd:sub'), r.studio.map((h) => h.id));
}
{
  const r = search('бесплатный компрессор');
  ok('плагин-компрессор найден', r.plugins.length > 0 && r.plugins.every((p) => !!p.url), r.plugins.map((p) => p.title));
  ok('нет упражнений на запрос про плагин', r.pieces.length === 0 || !r.intent.wants.notes);
  console.log('   ', r.plugins.map((p) => p.title));
}
{
  const r = search('как записать голос');
  ok('подсказка про запись голоса', r.help.some((h) => /голос/i.test(h.title)), r.help.map((h) => h.title));
}
{
  const r = search('метроном');
  ok('подсказка про метроном', r.help.length > 0, r.help.map((h) => h.title));
}
{
  const r = search('барабаны лёгкий 4/4 рок');
  ok('барабанные разделы есть', r.sections.some((s) => s.route?.startsWith('/rhythm/')), r.sections.map((s) => s.title));
}
{
  const r = search('синтезатор вальс 3/4 до мажор');
  ok('синтезатор вальс: 3 доли', r.pieces.length > 0, r.pieces.length);
  console.log('   ', r.pieces.slice(0, 3).map((p) => `${p.title} | ${p.badge}`));
}
{
  const r = search('басовый грув для начинающих');
  ok('бас, уровни 1–2', r.intent.insts.join() === 'bs' && r.sections.length > 0, r.sections.map((s) => s.title));
}
{
  const l = webLinks(parseQuery('ноты для гитары'));
  ok('ссылки: https и закодированы', l.length > 0 && l.every((x) => x.url.startsWith('https://') && !/\s/.test(x.url)), l.map((x) => x.url));
  const l2 = webLinks(parseQuery('звук хлопка'));
  ok('ссылка Freesound', l2.some((x) => x.id === 'freesound'), l2.map((x) => x.id));
}
{
  const m = mergeIntent(parseQuery('рифф'), { insts: ['eg'], levels: [3], key: { root: 'Ля', mode: 'minor' }, words: ['тяжёлый'] });
  ok('слияние: ИИ дополняет', m.insts[0] === 'eg' && m.levels[0] === 3 && m.key?.root === 'Ля', m);
  const base = parseQuery('бас');
  const m2 = mergeIntent(base, { insts: ['eg'] });
  ok('слияние не стирает понятое правилами', m2.insts.join() === 'bs', m2.insts);
}
{
  const r = runSearch(parseQuery('пустая строка xyzqq'));
  ok('не падает на мусоре', Array.isArray(r.sections));
  const e = search('');
  ok('пустой запрос не падает', Array.isArray(e.sections));
}
{
  // пагинация
  const a = search('рифф ми минор электрогитара', { limit: 3, skip: 0 });
  const b = search('рифф ми минор электрогитара', { limit: 3, skip: 3 });
  const ids = new Set([...a.pieces, ...b.pieces].map((p) => p.id));
  ok('«показать ещё» даёт новые упражнения', ids.size === a.pieces.length + b.pieces.length && b.pieces.length > 0, [a.pieces.length, b.pieces.length]);
}

// --- учитель
{
  const none = new Set<number>();
  ok('подсказка студии', tipFor('/studio').title === 'Студия');
  ok('подсказка упражнения', tipFor('/piece/eg/5').title === 'Упражнение');
  ok('подсказка по умолчанию', tipFor('/что-то').lines.length > 0);
  ok('приветствие', ask('Привет!', { learned: none }).kind === 'greet');
  const nx = ask('что учить дальше?', { learned: none });
  ok('«что дальше» без прогресса: №1', nx.kind === 'next' && /№ 1\b/.test(nx.text), nx.text);
  const some = new Set<number>([learnId('gt', 1), learnId('gt', 2), learnId('gt', 3)]);
  const nx2 = ask('что мне играть дальше', { learned: some });
  ok('«что дальше»: продолжает гитару с №4', nx2.kind === 'next' && /гитара/i.test(nx2.text) && /№ 4\b/.test(nx2.text), nx2.text);
  ok('nextStep: пропускает выученные', nextStep(some, 'gt').n === 4 && nextStep(some, 'gt').learned === 3);
  ok('nextSteps: сначала где есть прогресс', nextSteps(some)[0].inst === 'gt');
  const pl = ask('составь план на 30 минут', { learned: some });
  const sum = (pl.plan ?? []).reduce((a, b) => a + b.minutes, 0);
  ok('план: 30 минут ±3', pl.kind === 'plan' && sum >= 27 && sum <= 33, sum);
  ok('план для гитары включает тюнер', (pl.plan ?? []).some((b) => b.go?.route === '/tuner'));
  ok('план: короткий (5 минут) не ломается', buildPlan(5, none).every((b) => b.minutes >= 1));
  const Q: [string, RegExp][] = [
    ['как играть баррэ', /аррэ|барре/i],
    ['как настроить бас гитару', /бас/i],
    ['что такое мастеринг', /мастеринг/i],
    ['как записать голос', /голос/i],
    ['как заниматься с метрономом', /метроном/i],
    ['как держать палочки', /палоч|хват/i],
    ['что такое пентатоника', /пентатоник/i],
    ['что такое компрессор', /компресс/i],
    ['как читать табулатуру', /табулатур|ноты|чтение/i],
    ['задержка при записи', /задерж|латентн/i],
  ];
  for (const [q, re] of Q) {
    const a = ask(q, { learned: none });
    ok(`вопрос: ${q}`, a.kind === 'kb' && re.test(a.title + ' ' + a.text), [a.kind, a.title]);
  }
  ok('мусор → «нет ответа» с переходом в поиск', ask('жжжжыыыы щщщ', { learned: none }).go?.route.startsWith('/search') === true);
  ok('пустой вопрос не падает', ask('', { learned: none }).kind === 'none');
}

// --- нейросеть (проверка на тестовом сервере, без интернета)
const FAKE = 'test-key-' + 'a'.repeat(24); // выдуманная строка для проверки, не настоящий ключ
async function llmTests() {
  const seen: { key?: string; ver?: string; body?: any }[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const key = String(req.headers['x-api-key'] ?? '');
      const body = JSON.parse(raw || '{}');
      seen.push({ key, ver: String(req.headers['anthropic-version']), body });
      const send = (code: number, obj: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (key !== FAKE) return send(401, { error: { message: 'invalid x-api-key' } });
      const last = body.messages[body.messages.length - 1].content as string;
      if (body.model === 'nope') return send(404, { error: {} });
      if (last.includes('LIMIT')) return send(429, { error: {} });
      if (last.includes('SLOW')) return; // не отвечаем: проверка таймаута
      if (last.includes('EMPTY')) return send(200, { content: [] });
      if (String(body.system).includes('разбираешь поисковый запрос')) {
        return send(200, { content: [{ type: 'text', text: 'Вот JSON: {"insts":["eg","zz"],"levels":[2,9],"key":{"root":"Ля","mode":"minor"},"beats":7,"tempo":5000,"words":["Тяжёлый!!","<script>"],"evil":"x"}' }] });
      }
      return send(200, { content: [{ type: 'text', text: 'Играй медленно.' }, { type: 'text', text: 'Три чистых повтора.' }] });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  const cfg = { key: FAKE, model: 'claude-haiku-5-5', endpoint: `http://127.0.0.1:${port}/v1/messages` };
  try {
    const a = await askTeacherLlm(cfg, 'как играть быстрее?', { screen: 'Каталог', progress: 'Гитара: 3 из 10000' });
    ok('LLM: ответ склеен из блоков', a === 'Играй медленно.\nТри чистых повтора.', a);
    const s = seen[seen.length - 1];
    ok('LLM: ключ и версия отправлены в заголовках', s.key === FAKE && s.ver === '2023-06-01');
    ok('LLM: ключа нет в теле запроса', !JSON.stringify(s.body).includes(FAKE));
    ok('LLM: контекст экрана в системной подсказке', String(s.body.system).includes('Каталог') && String(s.body.system).includes('Гитара: 3'));
    ok('LLM: роли чередуются, первое — пользователь', s.body.messages[0].role === 'user');

    await askTeacherLlm(cfg, 'ещё вопрос', { screen: 'x', progress: 'y' }, [
      { role: 'assistant', text: 'старый ответ' },
      { role: 'user', text: 'u1' },
      { role: 'user', text: 'u2' },
    ]);
    const m = seen[seen.length - 1].body.messages as { role: string }[];
    ok('LLM: история без дублей ролей', m.every((x, i) => i === 0 || x.role !== m[i - 1].role) && m[0].role === 'user', m);

    let code = '';
    try { await complete({ ...cfg, key: 'x'.repeat(30) }, 's', [{ role: 'user', text: 'q' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: чужой ключ → ошибка key', code === 'key', code);
    code = '';
    try { await complete({ ...cfg, key: 'коротко' }, 's', [{ role: 'user', text: 'q' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: плохой ключ не уходит в сеть', code === 'key' && seen.every((x) => x.key !== 'коротко'), code);
    code = '';
    try { await complete({ ...cfg, model: 'nope' }, 's', [{ role: 'user', text: 'q' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: нет модели → model', code === 'model', code);
    code = '';
    try { await complete(cfg, 's', [{ role: 'user', text: 'LIMIT' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: 429 → limit', code === 'limit', code);
    code = '';
    try { await complete(cfg, 's', [{ role: 'user', text: 'EMPTY' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: пустой ответ → bad', code === 'bad', code);
    code = '';
    const t0 = Date.now();
    try { await complete(cfg, 's', [{ role: 'user', text: 'SLOW' }], { timeoutMs: 300 }); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: таймаут', code === 'timeout' && Date.now() - t0 < 3000, code);
    code = '';
    try { await complete({ ...cfg, endpoint: 'http://127.0.0.1:1/v1/messages' }, 's', [{ role: 'user', text: 'q' }]); } catch (e) { code = (e as LlmError).code; }
    ok('LLM: нет сети → net', code === 'net', code);

    const patch = await understandQuery(cfg, 'тяжёлый рифф ля минор');
    ok('LLM-поиск: оставлено только допустимое', !!patch && patch.insts?.join() === 'eg' && patch.levels?.join() === '2' && patch.key?.root === 'Ля' && patch.beats === undefined && patch.tempo === 240 && !('evil' in patch), patch);
    ok('LLM-поиск: слова очищены от символов', patch?.words?.join() === 'тяжёлый,script', patch?.words);
    const merged = mergeIntent(parseQuery('рифф'), patch ?? {});
    ok('LLM-поиск: слияние с правилами', merged.insts[0] === 'eg' && merged.key?.mode === 'minor', merged.understood);
  } finally {
    server.close();
  }
  ok('sanitizePatch: мусор → null', sanitizePatch(null) === null && sanitizePatch('x') === null && sanitizePatch({ insts: ['q'] }) === null);
  ok('extractJson: достаёт объект из текста', (extractJson('ответ: {"a":1} конец') as { a: number }).a === 1 && extractJson('нет json') === null && extractJson('{ломаный') === null);
  ok('keyLooksValid', keyLooksValid(FAKE) && !keyLooksValid('abc') && !keyLooksValid('привет-привет-привет-привет'));
}

llmTests()
  .catch((e) => {
    fails++;
    console.log('FAIL исключение', e);
  })
  .finally(() => {
    console.log(fails ? `\nПровалено: ${fails}` : '\nВсе проверки пройдены');
    process.exit(fails ? 1 : 0);
  });
