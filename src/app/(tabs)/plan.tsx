import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Card, Screen, T } from '../../components/ui';
import { getModule } from '../../data/course';
import { PLAN, PLAN_NOTE, PLAN_RULE, ROUTINE } from '../../data/plan';
import { countLearned, useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';

export default function PlanScreen() {
  const c = useTheme();
  const router = useRouter();
  const { learned } = useStore();

  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <T v="eyebrow">5 занятий в неделю по 25 минут</T>
        <T v="h2" accessibilityRole="header">
          План на 12 недель
        </T>
        <T>{PLAN_NOTE}</T>
      </View>

      <View style={{ gap: 10 }}>
        {ROUTINE.map((r) => (
          <Card key={r.title} style={{ gap: 2 }}>
            <T v="h3">{`${r.min} мин · ${r.title}`}</T>
            <T v="small" muted>
              {r.text}
            </T>
          </Card>
        ))}
      </View>

      <T v="small" muted>
        {PLAN_RULE}
      </T>

      {PLAN.map((w) => {
        const mod = getModule(w.m);
        const done = countLearned(learned, w.a, w.b);
        const total = w.b - w.a + 1;
        return (
          <Card
            key={w.w}
            onPress={() => router.push(`/rhythm/${w.a}`)}
            highlight={done === total}
            accessibilityLabel={`Неделя ${w.w}. ${mod?.title ?? ''}. Выучено ${done} из ${total}`}
          >
            <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
              <View style={{ width: 52, alignItems: 'center' }}>
                <T v="h2" style={{ fontSize: 32, lineHeight: 34 }}>
                  {w.w}
                </T>
                <T v="eyebrow" style={{ fontSize: 10 }}>
                  неделя
                </T>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <T v="h3">{mod?.title ?? ''}</T>
                <T v="small">{`Ритмы №${w.a}–${w.b}. Темп ${w.bpm} BPM.`}</T>
                <T v="small" muted>{`Идём дальше, когда ${w.goal}`}</T>
                <T v="mono" muted style={{ marginTop: 2 }}>{`Выучено ${done} из ${total}`}</T>
              </View>
              <Icon name="chevron" color={c.muted} size={22} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
