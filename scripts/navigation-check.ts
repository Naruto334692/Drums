import {
  filterQuickAccessItems,
  QUICK_ACCESS_ITEMS,
} from '../src/navigation/quickAccess';

let failures = 0;

function check(name: string, value: boolean): void {
  console.log(`${value ? 'OK   ' : 'FAIL '}${name}`);
  if (!value) failures += 1;
}

const ids = QUICK_ACCESS_ITEMS.map((item) => item.id);
check('quick-access item IDs are unique', new Set(ids).size === ids.length);
check(
  'every shortcut has a destination or a supported action',
  QUICK_ACCESS_ITEMS.every((item) => !!item.route || !!item.instrument || item.action === 'teacher'),
);
check(
  'all five instrument practice destinations are available',
  ['dr', 'gt', 'eg', 'bs', 'sy'].every((instrument) =>
    QUICK_ACCESS_ITEMS.some((item) => item.instrument === instrument)),
);
check(
  'global screen destinations are present',
  ['/studio', '/search', '/tuner', '/track', '/trim', '/course', '/rhythm-course', '/vocal', '/reading', '/notation', '/plan', '/help', '/ai', '/electronic']
    .every((route) => QUICK_ACCESS_ITEMS.some((item) => item.route === route)),
);
check(
  'empty search returns every shortcut',
  filterQuickAccessItems('').length === QUICK_ACCESS_ITEMS.length,
);
check(
  'Russian uppercase and ё normalize for search',
  filterQuickAccessItems('ЭЛЕКТРОГИТАРА').some((item) => item.id === 'electric-guitar') &&
    filterQuickAccessItems('ЕЩЕ').some((item) => item.id === 'more'),
);
check(
  'multiword search matches title and description',
  filterQuickAccessItems('электронная клавиатура').some((item) => item.id === 'electronic') &&
    filterQuickAccessItems('постановка голоса').some((item) => item.id === 'vocal') &&
    filterQuickAccessItems('чувство ритма').some((item) => item.id === 'rhythm-course'),
);
check(
  'instrument aliases find the matching practice area',
  filterQuickAccessItems('бас').some((item) => item.instrument === 'bs') &&
    filterQuickAccessItems('акустика').some((item) => item.instrument === 'gt'),
);
check(
  'unknown query returns an empty result without throwing',
  filterQuickAccessItems('несуществующий раздел').length === 0,
);
check(
  'teacher shortcut opens its action and does not invent a route',
  QUICK_ACCESS_ITEMS.some((item) => item.id === 'teacher' && item.action === 'teacher' && !item.route),
);

check('audio trimming shortcut is searchable by Russian aliases',
  filterQuickAccessItems('нарезка аудио').some((item) => item.route === '/trim') &&
  filterQuickAccessItems('триммер').some((item) => item.route === '/trim'));

console.log(
  failures === 0
    ? 'All navigation checks passed.'
    : `Navigation checks failed: ${failures}`,
);
if (failures > 0) process.exitCode = 1;
