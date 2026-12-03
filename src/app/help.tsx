import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { FEATURES } from '../ai/features';
import { Btn, Card, Screen, T } from '../components/ui';

const QUICK = [
  'Нажми «Каталог»: выбери инструмент, раздел и уровень. Играй медленно с метрономом, три чистых повтора — отмечай «Выучено».',
  'Кнопка «Учитель» в шапке включает и выключает подсказки на любом экране.',
  'Поиск понимает обычные слова: «лёгкий рифф в ми миноре», «бас 808», «бесплатный компрессор».',
  'В «Студии» можно записать голос, добавить инструменты и звуки, свести дорожки и сделать мастеринг.',
  'Гитару и бас настраивай в «Тюнере»: микрофон слышит струну и показывает, выше она или ниже.',
];

export default function HelpScreen() {
  const router = useRouter();
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <T v="eyebrow">Краткая инструкция</T>
        <T v="h2" accessibilityRole="header">
          Что умеет Music Master
        </T>
      </View>
      <Card style={{ gap: 8 }}>
        <T v="eyebrow">Главное за минуту</T>
        {QUICK.map((q, i) => (
          <T key={q} v="small">{`${i + 1}. ${q}`}</T>
        ))}
      </Card>
      {FEATURES.map((f) => (
        <Card key={f.id} style={{ gap: 8 }}>
          <T v="h3">{f.title}</T>
          <T v="small" muted>
            {f.short}
          </T>
          {f.steps.map((s, i) => (
            <T key={s} v="small">{`${i + 1}. ${s}`}</T>
          ))}
          <Btn small label="Открыть" onPress={() => router.push(f.route)} style={{ alignSelf: 'flex-start' }} />
        </Card>
      ))}
    </Screen>
  );
}
