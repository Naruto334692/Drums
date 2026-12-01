import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Btn, Card, Screen, T } from '../../components/ui';
import { learnedInLibrary, LIB_SIZE } from '../../data/library';
import { patterns } from '../../data/course';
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

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export default function HomeScreen() {
  const c = useTheme();
  const router = useRouter();
  const { learned } = useStore();
  const open = (inst: string) => router.push({ pathname: '/library', params: { inst, t: String(Date.now()) } });
  const courseDone = patterns.filter((p) => learned.has(p.id)).length;

  return (
    <Screen>
      <View style={{ gap: 10, paddingTop: 4 }}>
        <T v="eyebrow">Школа музыки в телефоне</T>
        <T v="h1" accessibilityRole="header" style={{ fontSize: 36, lineHeight: 40 }}>
          Music Master
        </T>
        <T>
          Пять инструментов: барабаны, гитара, электрогитара, бас-гитара и синтезатор. Каждое упражнение показано нотами (у струнных ещё и
          табулатурой), играет со звуком и метрономом и подсвечивает ноту, которая звучит. Есть тюнер и тренировка под свой трек.
        </T>
      </View>

      <Card style={{ gap: 10 }}>
        <T v="h3">Барабаны</T>
        <T v="small" muted>
          {`Курс из ${patterns.length} ритмов с видеоуроками и подсчётом ударов, плюс ${fmt(LIB_SIZE)} упражнений для тренировки.`}
        </T>
        <T v="small" style={{ fontWeight: '600' }}>{`Курс: выучено ${courseDone} из ${patterns.length} · упражнения: ${learnedInLibrary(learned)} из ${fmt(LIB_SIZE)}`}</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn kind="ink" label="Курс" onPress={() => router.push('/course')} style={{ flex: 1 }} />
          <Btn label="Упражнения" onPress={() => open('dr')} style={{ flex: 1 }} />
        </View>
      </Card>

      {INSTRUMENTS.map((i) => (
        <Card key={i.id} onPress={() => open(i.id)} accessibilityLabel={`${i.name}: ${fmt(PIECES_PER_INST)} упражнений`}>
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

      <T v="eyebrow">Инструменты</T>
      <Card style={{ gap: 10 }}>
        <T v="h3">Тюнер</T>
        <T v="small" muted>
          Настрой гитару или бас по микрофону: приложение показывает, какую ноту слышит и насколько она выше или ниже. Есть эталонные звуки струн.
        </T>
        <Btn label="Открыть тюнер" onPress={() => router.push('/tuner')} />
      </Card>
      <Card style={{ gap: 10 }}>
        <T v="h3">Играй под свой трек</T>
        <T v="small" muted>
          Загрузи песню: приложение найдёт темп, поставит метроном в долю и поможет убрать или выделить барабаны. Файл остаётся на устройстве.
        </T>
        <Btn label="Открыть трек" onPress={() => router.push('/track')} />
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
