import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { Kit } from '../../components/Diagrams';
import { Icon } from '../../components/Icon';
import { Card, Screen, T } from '../../components/ui';
import { ROW_TAG, getModule, patternsOf } from '../../data/course';
import { rhythmsWord } from '../../lib/format';
import { useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';

export default function ModuleScreen() {
  const c = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { learned } = useStore();
  const m = getModule(Number(id));

  if (!m) {
    return (
      <Screen>
        <T>Такого модуля нет.</T>
      </Screen>
    );
  }
  const ps = patternsOf(m.id);

  return (
    <Screen>
      <Stack.Screen options={{ title: `Модуль ${m.id}` }} />
      <View style={{ gap: 8 }}>
        <T v="eyebrow">{`Модуль ${m.id} · ${rhythmsWord(ps.length)}`}</T>
        <T v="h2" accessibilityRole="header">
          {m.title}
        </T>
        <T>{m.goal}</T>
        <T v="small" muted>
          {m.how}
        </T>
      </View>

      {m.id === 1 && (
        <Card style={{ gap: 8 }}>
          <T v="h3">Установка сверху: где что стоит</T>
          <Kit />
          <T v="small" muted>
            Правая рука играет хай-хэт, левая играет малый, правая нога нажимает педаль бочки, левая нога открывает и закрывает
            хай-хэт. Если ты левша, зеркально поменяй руки и ноги.
          </T>
        </Card>
      )}

      {m.videos.length > 0 && (
        <>
          <T v="eyebrow">Видеоуроки и материалы</T>
          {m.videos.map((v) => (
            <Card key={v.u} onPress={() => router.push({ pathname: '/lesson-resource', params: { url: v.u, title: v.t, source: v.s } })} accessibilityLabel={`${v.t}. ${v.s}. ${v.k}. Открыть учебный материал`} style={{ gap: 2 }}>
              <T v="eyebrow" style={{ fontSize: 11 }}>
                {v.k}
              </T>
              <T style={{ fontWeight: '700' }}>{v.t}</T>
              <T v="small" muted>
                {v.s}
              </T>
            </Card>
          ))}
        </>
      )}

      <T v="eyebrow">Ритмы</T>
      {ps.map((p) => {
        const counts = p.info.map((r) => `${ROW_TAG[r.k]} ×${r.total}`).join(' · ');
        const done = learned.has(p.id);
        return (
          <Card key={p.id} onPress={() => router.push(`/rhythm/${p.id}`)} accessibilityLabel={`Ритм ${p.id}. ${p.title}${done ? '. Выучен' : ''}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <T v="mono" muted style={{ width: 34 }}>{`№${String(p.id).padStart(2, '0')}`}</T>
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ fontWeight: '700' }}>{p.title}</T>
                <T v="mono" muted>
                  {counts}
                </T>
              </View>
              {done && <Icon name="check" color={c.TM} size={22} />}
              <Icon name="chevron" color={c.muted} size={22} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
