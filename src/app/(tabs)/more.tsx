import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Legend } from '../../components/Diagrams';
import { Btn, Card, Screen, Stepper, T, Toggle } from '../../components/ui';
import { useStore } from '../../lib/store';
import { useTheme } from '../../lib/theme';
import { useCacheCleanup } from '../../lib/cacheCleanup';

export default function MoreScreen() {
  const c = useTheme();
  const router = useRouter();
  const { tempo, setTempo, metronome, setMetronome, learned, resetProgress, teacher, setTeacher, appearance, setAppearance, limeGlow, setLimeGlow } = useStore();
  const [confirming, setConfirming] = useState(false);
  const { enabled: cacheReviewEnabled, setEnabled: setCacheReviewEnabled, openReview: openCacheReview } = useCacheCleanup();

  return (
    <Screen>
      <T v="eyebrow">ИИ и справка</T>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="h3">ИИ-учитель</T>
            <T v="small" muted>
              Совет на каждом экране и ответы на вопросы. Включается и выключается этим переключателем или кнопкой в шапке.
            </T>
          </View>
          <Toggle value={teacher} onValueChange={setTeacher} accessibilityLabel="ИИ-учитель" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="Настройки ИИ" onPress={() => router.push('/ai')} style={{ flex: 1 }} />
          <Btn label="Инструкция" onPress={() => router.push('/help')} style={{ flex: 1 }} />
        </View>
      </Card>
      <Card style={{ gap: 10 }}>
        <T>Тюнер для гитары и баса и тренировка под свой трек.</T>
        <Btn label="Открыть аудиотриммер" onPress={() => router.push('/trim')} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="Тюнер" onPress={() => router.push('/tuner')} style={{ flex: 1 }} />
          <Btn label="Свой трек" onPress={() => router.push('/track')} style={{ flex: 1 }} />
        </View>
      </Card>

      <T v="eyebrow">Внешний вид</T>
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <T v="h3">Тема приложения</T>
          <T v="small" muted>Выбери тёмный или светлый фон. Настройка сохраняется на этом устройстве и действует во всех разделах.</T>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="Тёмная" kind={appearance === 'dark' ? 'ink' : 'plain'} onPress={() => setAppearance('dark')} style={{ flex: 1 }} />
          <Btn label="Светлая" kind={appearance === 'light' ? 'ink' : 'plain'} onPress={() => setAppearance('light')} style={{ flex: 1 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <T v="h3">Включить лаймовый свет</T>
            <T v="small" muted>Мягкая зелёная подсветка по нижнему краю фона. Её можно выключить отдельно от темы.</T>
          </View>
          <Toggle value={limeGlow} onValueChange={setLimeGlow} accessibilityLabel="Включить нижнюю лаймовую подсветку" />
        </View>
      </Card>

      <T v="eyebrow">Настройки</T>
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 4 }}>
          <T v="h3">Темп барабанных ритмов</T>
          <T v="small" muted>
            С него начинается каждый барабанный ритм. У упражнений гитары, баса и синтезатора свой рекомендуемый темп: его можно менять на экране упражнения.
          </T>
        </View>
        <Stepper value={tempo} onChange={setTempo} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="h3">Метроном</T>
            <T v="small" muted>
              Щелчок на каждой доле, на первой выше. Действует у всех инструментов.
            </T>
          </View>
          <Toggle
            value={metronome}
            onValueChange={setMetronome}
            accessibilityLabel="Метроном"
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
        <Btn label="Ноты барабанщика" onPress={() => router.push('/notation')} />
      </Card>
      <Card style={{ gap: 10 }}>
        <T>Ноты и табулатура гитары, баса и синтезатора: длительности, аккорды, хаммер-он, слайды, подтяжки.</T>
        <Btn label="Ноты и табулатура" onPress={() => router.push('/reading')} />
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
        <T>Music Master: барабаны, гитара, электрогитара, бас-гитара и синтезатор. Все упражнения и звуки находятся внутри приложения, интернет нужен только для видеоуроков и ссылок из поиска. Аккаунт не нужен, прогресс хранится на телефоне. Микрофон используется только тюнером и Студией, пока они включены. Если подключить нейросеть по своему ключу, на сервер Anthropic уходят только вопросы учителя и поисковые запросы.</T>
        <T v="small" muted>
          Звук синтезируется на телефоне. Он нужен для счёта, темпа и проверки себя, а не заменяет живое звучание инструментов. Упражнения создаются программой по номеру: они разные, но не написаны вручную преподавателем. Проверяй трудные места со своим педагогом. Видеоуроки принадлежат
          их авторам и открываются в браузере. Часть материалов платная, это указано в пометке под названием.
        </T>
      </Card>

      <T v="eyebrow">Кэш и временные файлы</T>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <T v="h3">Проверять кэш при выходе</T>
            <T v="small" muted>
              После сворачивания и следующего открытия будет показан список временных файлов. Автоматического удаления без твоего подтверждения нет.
            </T>
          </View>
          <Toggle value={cacheReviewEnabled} onValueChange={setCacheReviewEnabled} accessibilityLabel="Проверять временный кэш при выходе" />
        </View>
        <Btn label="Просмотреть кэш сейчас" onPress={openCacheReview} />
        <T v="small" muted>Сохранённые проекты, WAV-записи в Documents и прогресс обучения не удаляются.</T>
      </Card>

      <T v="eyebrow">Прогресс</T>
      <Card style={{ gap: 12 }}>
        <T v="small" muted>{`Отмечено выученного: ${learned.size}. Прогресс хранится только на этом телефоне.`}</T>
        {confirming ? (
          <View style={{ gap: 8 }}>
            <T style={{ fontWeight: '700' }}>Сбросить все отметки «выучено»?</T>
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
