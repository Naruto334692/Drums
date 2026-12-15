import type { IconName } from '../components/Icon';

export type PracticeInstrument = 'dr' | 'gt' | 'eg' | 'bs' | 'sy';
export type QuickAccessSection =
  | 'Навигация'
  | 'Практика'
  | 'Создание'
  | 'Инструменты'
  | 'Помощь';

export interface QuickAccessItem {
  id: string;
  title: string;
  description: string;
  section: QuickAccessSection;
  icon: IconName;
  route?: string;
  instrument?: PracticeInstrument;
  action?: 'teacher';
  keywords: string[];
}

export const QUICK_ACCESS_SECTIONS: QuickAccessSection[] = [
  'Навигация',
  'Практика',
  'Создание',
  'Инструменты',
  'Помощь',
];

export const QUICK_ACCESS_ITEMS: QuickAccessItem[] = [
  { id: 'home', title: 'Главная', description: 'Общий экран и продолжение обучения', section: 'Навигация', icon: 'home', route: '/', keywords: ['старт', 'домой', 'начало'] },
  { id: 'catalog', title: 'Каталог упражнений', description: 'Все инструменты и библиотека занятий', section: 'Навигация', icon: 'library', route: '/library', keywords: ['упражнения', 'библиотека', 'уроки'] },
  { id: 'studio', title: 'Студия', description: 'Мультитрек, запись, эффекты и мастеринг', section: 'Навигация', icon: 'studio', route: '/studio', keywords: ['запись', 'микшер', 'сведение', 'мастеринг'] },
  { id: 'search', title: 'Умный поиск', description: 'Поиск уроков, нот, звуков и функций', section: 'Навигация', icon: 'search', route: '/search', keywords: ['найти', 'поиск', 'звук', 'плагин'] },
  { id: 'more', title: 'Ещё и настройки', description: 'Общие параметры и прогресс', section: 'Навигация', icon: 'more', route: '/more', keywords: ['настройки', 'прогресс', 'параметры'] },
  { id: 'drums', title: 'Барабаны', description: 'Ритмы, техника и упражнения', section: 'Практика', icon: 'course', instrument: 'dr', keywords: ['ударные', 'ритм', 'барабанщик'] },
  { id: 'guitar', title: 'Акустическая гитара', description: 'Аккорды, бой, перебор и гаммы', section: 'Практика', icon: 'library', instrument: 'gt', keywords: ['гитара', 'акустика', 'струны'] },
  { id: 'electric-guitar', title: 'Электрогитара', description: 'Риффы, соло, блюз и техники', section: 'Практика', icon: 'library', instrument: 'eg', keywords: ['электрогитара', 'рифф', 'соло', 'гитара'] },
  { id: 'bass', title: 'Бас-гитара', description: 'Басовые линии, грувы и ноты', section: 'Практика', icon: 'track', instrument: 'bs', keywords: ['бас', 'бас-гитара', 'низкие ноты'] },
  { id: 'synth-lessons', title: 'Синтезатор — уроки', description: 'Ноты, аккорды и упражнения на клавишах', section: 'Практика', icon: 'keyboard', instrument: 'sy', keywords: ['синтезатор', 'пианино', 'клавиши', 'клавиатура'] },
  { id: 'drum-course', title: 'Курс барабанов', description: 'Пошаговая программа обучения', section: 'Практика', icon: 'course', route: '/course', keywords: ['курс', 'обучение', 'дорожная карта'] },
  { id: 'rhythm-course', title: 'Чувство ритма', description: '10 000 упражнений: пульс, счёт, синкопы и триоли', section: 'Практика', icon: 'course', route: '/rhythm-course', keywords: ['ритм', 'счёт', 'метр', 'синкопа', 'триоли'] },
  { id: 'vocal', title: 'Школа вокала', description: '10 000 занятий по постановке и развитию голоса', section: 'Практика', icon: 'course', route: '/vocal', keywords: ['вокал', 'голос', 'пение', 'постановка', 'постановка голоса', 'дыхание', 'распевка', 'дикция'] },
  { id: 'electronic', title: 'Электронная клавиатура', description: 'Играй касанием: 16 голосов и 4 тембра', section: 'Практика', icon: 'keyboard', route: '/electronic', keywords: ['электронный инструмент', 'синт', 'клавиши', 'реальное время', 'низкая задержка'] },
  { id: 'track', title: 'Играй под свой трек', description: 'Тренировка с метрономом под музыку', section: 'Создание', icon: 'track', route: '/track', keywords: ['песня', 'аудио', 'минусовка', 'метроном'] },
  { id: 'trim', title: 'Аудиотриммер', description: 'Обрезка аудио, выделение фрагмента и экспорт WAV', section: 'Создание', icon: 'track', route: '/trim', keywords: ['обрезать', 'нарезать', 'нарезка', 'фрагмент', 'вырезать', 'аудио'] },
  { id: 'tuner', title: 'Тюнер', description: 'Настройка гитары и баса по микрофону', section: 'Инструменты', icon: 'tuner', route: '/tuner', keywords: ['строй', 'частота', 'настройка'] },
  { id: 'reading', title: 'Ноты и табулатура', description: 'Как читать музыкальную запись', section: 'Инструменты', icon: 'library', route: '/reading', keywords: ['ноты', 'таб', 'табулатура', 'чтение'] },
  { id: 'drum-notation', title: 'Ноты барабанщика', description: 'Обозначения ударных и ритмические рисунки', section: 'Инструменты', icon: 'course', route: '/notation', keywords: ['ноты', 'ударные', 'обозначения'] },
  { id: 'plan', title: 'План занятий', description: 'Расписание тренировок на 12 недель', section: 'Инструменты', icon: 'plan', route: '/plan', keywords: ['расписание', 'план', 'занятия'] },
  { id: 'teacher', title: 'ИИ-учитель', description: 'Задать вопрос и получить подсказку', section: 'Помощь', icon: 'spark', action: 'teacher', keywords: ['помощник', 'совет', 'вопрос', 'нейросеть'] },
  { id: 'ai-settings', title: 'Настройки ИИ', description: 'Ключ, модель и режим помощника', section: 'Помощь', icon: 'spark', route: '/ai', keywords: ['нейросеть', 'ключ', 'claude'] },
  { id: 'help', title: 'Инструкция', description: 'Объяснение функций приложения', section: 'Помощь', icon: 'help', route: '/help', keywords: ['справка', 'помощь', 'руководство'] },
];

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е').normalize('NFKC');
}

export function filterQuickAccessItems(query: string): QuickAccessItem[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return QUICK_ACCESS_ITEMS;

  return QUICK_ACCESS_ITEMS.filter((item) => {
    const searchable = normalize([
      item.title,
      item.description,
      item.section,
      ...item.keywords,
    ].join(' '));
    return tokens.every((token) => searchable.includes(token));
  });
}
