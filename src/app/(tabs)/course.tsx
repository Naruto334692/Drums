import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Btn, Card, ProgressBar, Screen, T } from '../../components/ui';
import { modules, patterns, patternsOf } from '../../data/course';
import { rhythmsWord } from '../../lib/format';
import { countLearned, useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';

export default function CourseScreen() {
  const c = useTheme();
  const router = useRouter();
  const { learned } = useStore();
  const next = patterns.find((p) => !learned.has(p.id));

  return (
    <Screen>
      <View style={{ gap: 10, paddingTop: 4 }}>
        <T v="eyebrow">Курс для начинающих · ударная установка</T>
        <T v="h1" accessibilityRole="header">
          Барабаны с нуля
        </T>
        <T>
          {`${patterns.length} ритмов в ${modules.length} модулях. Для каждого видно, сколько ударов у хай-хэта, малого и бочки в одном такте. Нажми «Играть», послушай и повторяй вместе со схемой.`}
        </T>
      </View>

      <Card style={{ gap: 12 }}>
        <T v="small" muted>
          {`Выучено ${learned.size} из ${patterns.length}`}
        </T>
        <ProgressBar value={learned.size} total={patterns.length} />
        {next ? (
          <Btn
            kind="ink"
            label={learned.size === 0 ? `Начать с ритма №${next.id}` : `Продолжить с ритма №${next.id}`}
            onPress={() => router.push(`/rhythm/${next.id}`)}
          />
        ) : (
          <T style={{ fontWeight: '700' }}>Все ритмы выучены. Повторяй их в разном темпе.</T>
        )}
      </Card>

      <Card style={{ gap: 10 }}>
        <T v="h3">Библиотека упражнений</T>
        <T v="small" muted>
          Ещё 10 000 ритмов для тренировки: грувы, тихие ноты, открытый хай-хэт, триоли, заполнения, аппликатура. С поиском по номеру и фильтрами.
        </T>
        <Btn label="Открыть библиотеку" onPress={() => router.push({ pathname: '/library', params: { inst: 'dr', t: String(Date.now()) } })} />
      </Card>

      <Card style={{ gap: 10 }}>
        <T v="h3">Играй под свой трек</T>
        <T v="small" muted>
          Загрузи песню: приложение найдёт темп, поставит метроном в долю и поможет убрать или выделить барабаны. Файл остаётся на устройстве.
        </T>
        <Btn label="Открыть трек" onPress={() => router.push('/track')} />
      </Card>

      {modules.map((m) => {
        const ps = patternsOf(m.id);
        const done = countLearned(learned, ps[0].id, ps[ps.length - 1].id);
        return (
          <Card key={m.id} onPress={() => router.push(`/module/${m.id}`)} accessibilityLabel={`Модуль ${m.id}. ${m.title}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <T v="h2" muted style={{ width: 30, textAlign: 'center' }}>
                {m.id}
              </T>
              <View style={{ flex: 1, gap: 4 }}>
                <T v="h3">{m.title}</T>
                <T v="small" muted>
                  {m.goal}
                </T>
                <T v="small" style={{ fontWeight: '600' }}>
                  {`${rhythmsWord(ps.length)} · выучено ${done}`}
                </T>
              </View>
              <Icon name="chevron" color={c.muted} size={22} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
