import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { Legend } from '../../components/Diagrams';
import { Btn, Card, Screen, Stepper, T } from '../../components/ui';
import { useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';

export default function MoreScreen() {
  const c = useTheme();
  const router = useRouter();
  const { tempo, setTempo, metronome, setMetronome, learned, resetProgress } = useStore();
  const [confirming, setConfirming] = useState(false);

  return (
    <Screen>
      <T v="eyebrow">Настройки</T>
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 4 }}>
          <T v="h3">Темп по умолчанию</T>
          <T v="small" muted>
            С него начинается каждый ритм. Менять темп можно и на экране ритма.
          </T>
        </View>
        <Stepper value={tempo} onChange={setTempo} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="h3">Метроном</T>
            <T v="small" muted>
              Щелчок на каждой доле, на первой выше.
            </T>
          </View>
          <Switch
            value={metronome}
            onValueChange={setMetronome}
            accessibilityLabel="Метроном"
            trackColor={{ false: c.line, true: c.ink }}
            thumbColor={c.surface}
          />
        </View>
      </Card>

      <T v="eyebrow">Обозначения на схемах</T>
      <Card style={{ gap: 12 }}>
        <Legend />
        <T v="small" muted>
          Каждая колонка схемы — одна нота такта 4/4. Цифра справа от строки — сколько ударов этого голоса в одном такте. Если рядом
          есть второе число с плюсом, это тихие удары.
        </T>
      </Card>

      <T v="eyebrow">Ноты</T>
      <Card style={{ gap: 10 }}>
        <T>Как записаны барабаны на нотном стане, что значат крестики, паузы, триоли и тихие ноты.</T>
        <Btn label="Как читать ноты" onPress={() => router.push('/notation')} />
      </Card>

      <T v="eyebrow">Как считать</T>
      <Card style={{ gap: 6 }}>
        <T>
          <T style={{ fontWeight: '700' }}>Восьмые: </T>раз-и, два-и, три-и, четыре-и.
        </T>
        <T>
          <T style={{ fontWeight: '700' }}>Шестнадцатые: </T>раз-е-и-а, два-е-и-а, три-е-и-а, четыре-е-и-а.
        </T>
        <T>
          <T style={{ fontWeight: '700' }}>Триоли: </T>раз-и-а, два-и-а, три-и-а, четыре-и-а.
        </T>
        <T v="small" muted>
          Считай вслух: так проще заметить, где рука или нога сбивается.
        </T>
      </Card>

      <T v="eyebrow">О приложении</T>
      <Card style={{ gap: 8 }}>
        <T>Все ритмы и звуки находятся внутри приложения, интернет нужен только для открытия видеоуроков. Аккаунт не нужен, данные никуда не отправляются.</T>
        <T v="small" muted>
          Звук синтезируется на телефоне. Он нужен для счёта и темпа и не заменяет живое звучание барабанов. Видеоуроки принадлежат
          их авторам и открываются в браузере. Часть материалов платная, это указано в пометке под названием.
        </T>
      </Card>

      <T v="eyebrow">Прогресс</T>
      <Card style={{ gap: 12 }}>
        <T v="small" muted>{`Отмечено выученных ритмов: ${learned.size}. Прогресс хранится только на этом телефоне.`}</T>
        {confirming ? (
          <View style={{ gap: 8 }}>
            <T style={{ fontWeight: '700' }}>Сбросить все отметки «выучил»?</T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn
                label="Сбросить"
                kind="ink"
                style={{ flex: 1 }}
                onPress={() => {
                  resetProgress();
                  setConfirming(false);
                }}
              />
              <Btn label="Отмена" style={{ flex: 1 }} onPress={() => setConfirming(false)} />
            </View>
          </View>
        ) : (
          <Btn label="Сбросить прогресс" disabled={learned.size === 0} onPress={() => setConfirming(true)} />
        )}
      </Card>
    </Screen>
  );
}
