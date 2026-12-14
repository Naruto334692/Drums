import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { nextSteps } from '../../ai/teacher';
import { Icon, type IconName } from '../../components/Icon';
import { useTeacher } from '../../components/Teacher';
import { Btn, Card, Screen, T } from '../../components/ui';
import { patterns } from '../../data/course';
import { learnedInLibrary, LIB_SIZE } from '../../data/library';
import { useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';
import { INSTRUMENTS, learnedCount, PIECES_PER_INST } from '../../music/catalog';
import type { InstId } from '../../music/core';

const ABOUT: Record<InstId, string> = {
  gt: 'Открытые струны, мелодии, аккорды и бой, баррэ, перебор, гаммы.',
  eg: 'Пауэр-аккорды, пентатоника, лики, блюз, быстрые пассажи, соло. Хаммер-он, слайды, подтяжки, глушение ладонью.',
  bs: 'Корневые ноты, квинты, бас-линии по аккордам, грувы, гаммы, арпеджио, приёмы, мелодии.',
  sy: 'Чтение нот двумя руками, гаммы, аккорды и обращения, аккомпанемент, арпеджио, ритм.',
};

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const TILES: { icon: IconName; title: string; text: string; route: string }[] = [
  { icon: 'studio', title: 'Студия', text: 'Запись голоса, дорожки, мастеринг', route: '/studio' },
  { icon: 'search', title: 'Поиск', text: 'Упражнения, звуки, плагины, ноты', route: '/search' },
  { icon: 'tuner', title: 'Тюнер', text: 'Настройка гитары и баса', route: '/tuner' },
  { icon: 'track', title: 'Свой трек', text: 'Играй под песню с метрономом', route: '/track' },
  { icon: 'track', title: 'Аудиотриммер', text: 'Обрезка и сохранение фрагментов', route: '/trim' },
];

export default function HomeScreen() {
  const c = useTheme();
  const router = useRouter();
  const { open } = useTeacher();
  const { learned, teacher, setTeacher } = useStore();
  const menuGlow = {
    borderColor: c.accent,
    shadowColor: c.accent,
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  };
  const openCatalog = (inst: string) => router.push({ pathname: '/library', params: { inst, t: String(Date.now()) } });
  const courseDone = patterns.filter((p) => learned.has(p.id)).length;
  const next = nextSteps(learned)[0];

  return (
    <Screen lightningBackground>
      <View style={{ gap: 10, paddingTop: 4 }}>
        <T v="eyebrow">Школа музыки в телефоне</T>
        <T v="h1" accessibilityRole="header" style={{ fontSize: 36, lineHeight: 40 }}>
          Music Master
        </T>
        <T>
          Пять инструментов: барабаны, гитара, электрогитара, бас-гитара и синтезатор. Каждое упражнение показано нотами (у струнных ещё и
          табулатурой), играет со звуком и метрономом и подсвечивает ноту, которая звучит.
        </T>
      </View>

      <Card highlight style={[menuGlow, { gap: 10 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="spark" color={teacher ? c.ink : c.muted} size={20} />
          <T v="eyebrow" style={{ color: teacher ? c.accent : c.muted }}>
            {teacher ? 'ИИ-учитель включён' : 'ИИ-учитель выключен'}
          </T>
        </View>
        {teacher ? (
          <>
            <T v="h3">
              {next.n ? `Продолжай: ${next.name.toLowerCase()}, упражнение № ${next.n}` : `${next.name}: всё выучено`}
            </T>
            <T v="small" muted>
              {next.learned > 0 ? `Выучено ${next.learned} из ${fmt(next.total)}. Я подсказываю, что играть дальше, и отвечаю на вопросы.` : 'Начни с первого упражнения: учитель подскажет следующие шаги и ответит на вопросы.'}
            </T>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Btn kind="ink" small label="Продолжить" onPress={() => router.push(next.route)} />
              <Btn small label="Спросить учителя" onPress={open} />
              <Btn small label="Выключить" onPress={() => setTeacher(false)} />
            </View>
          </>
        ) : (
          <>
            <T v="small" muted>
              Включи учителя одной кнопкой: он покажет советы на каждом экране, ответит на вопросы и составит план занятий. Кнопка есть и в шапке.
            </T>
            <Btn kind="ink" small label="Включить учителя" onPress={() => setTeacher(true)} style={{ alignSelf: 'flex-start' }} />
          </>
        )}
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {TILES.map((t) => (
          <Card key={t.route} onPress={() => router.push(t.route)} accessibilityLabel={`${t.title}: ${t.text}`} style={[menuGlow, { flexBasis: '47%', flexGrow: 1, gap: 6, minHeight: 112 }]}>
            <Icon name={t.icon} color={c.ink} size={26} />
            <T v="h3">{t.title}</T>
            <T v="small" muted>
              {t.text}
            </T>
          </Card>
        ))}
      </View>

      <T v="eyebrow">Упражнения по инструментам</T>
      <Card style={[menuGlow, { gap: 10 }]}>
        <T v="h3">Барабаны</T>
        <T v="small" muted>
          {`Курс из ${patterns.length} ритмов с видеоуроками и подсчётом ударов, плюс ${fmt(LIB_SIZE)} упражнений для тренировки.`}
        </T>
        <T v="small" style={{ fontWeight: '600' }}>{`Курс: выучено ${courseDone} из ${patterns.length} · упражнения: ${learnedInLibrary(learned)} из ${fmt(LIB_SIZE)}`}</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn kind="ink" label="Курс" onPress={() => router.push('/course')} style={{ flex: 1 }} />
          <Btn label="Упражнения" onPress={() => openCatalog('dr')} style={{ flex: 1 }} />
        </View>
      </Card>

      {INSTRUMENTS.map((i) => (
        <Card key={i.id} onPress={() => openCatalog(i.id)} accessibilityLabel={`${i.name}: ${fmt(PIECES_PER_INST)} упражнений`} style={menuGlow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <T v="h3">{i.name}</T>
              <T v="small" muted>
                {ABOUT[i.id]}
              </T>
              <T v="small" style={{ fontWeight: '600' }}>{`${fmt(PIECES_PER_INST)} упражнений · выучено ${learnedCount(learned, i.id)}`}</T>
            </View>
            <Icon name="chevron" color={c.muted} size={22} />
          </View>
        </Card>
      ))}

      <T v="eyebrow">Справка</T>
      <Card style={{ gap: 10 }}>
        <T v="h3">Краткая инструкция</T>
        <T v="small" muted>
          Что умеет каждая функция и как ею пользоваться: по три шага на функцию.
        </T>
        <Btn label="Открыть инструкцию" onPress={() => router.push('/help')} />
      </Card>
      <Card style={{ gap: 10 }}>
        <T v="h3">Как читать ноты и табулатуру</T>
        <T v="small" muted>
          Нотный стан, длительности, табулатура, аккорды, хаммер-он, слайды и подтяжки на живых примерах.
        </T>
        <Btn label="Открыть" onPress={() => router.push('/reading')} />
      </Card>
      <Card style={{ gap: 10 }}>
        <T v="h3">План занятий на 12 недель</T>
        <T v="small" muted>
          Расписание для начинающего барабанщика.
        </T>
        <Btn label="Открыть план" onPress={() => router.push('/plan')} />
      </Card>
    </Screen>
  );
}
