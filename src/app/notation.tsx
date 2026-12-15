import { Stack } from 'expo-router';
import { View } from 'react-native';
import { Staff, StaffKey } from '../components/Staff';
import { Card, Screen, T } from '../components/ui';
import { buildPattern } from '../data/build';
import { getPattern } from '../data/course';
import type { Pattern } from '../data/types';

let nextId = 900000;
function demo(title: string, n: number, rows: Pattern['rows'], st?: string): Pattern {
  return buildPattern({ id: nextId++, mod: 0, title, n, tip: '', rows, st });
}

const QUARTERS = demo('Четверти', 4, { HH: 'xxxx' });
const EIGHTHS = demo('Восьмые', 8, { HH: 'xxxxxxxx' });
const SIXTEENTHS = demo('Шестнадцатые', 16, { HH: 'xxxxxxxxxxxxxxxx' });
const TRIPLETS = demo('Триоли', 12, { HH: 'xxxxxxxxxxxx' });
const RESTS = demo('Паузы', 8, { SD: 'x-x---x-' });
const MARKS = demo('Открытый хай-хэт и тихие удары', 8, { HH: 'xxxoxxxx', SD: '--g-x-g-' });
const ROCK = getPattern(8);
const PARADIDDLE = getPattern(70);

function Example({ title, text, pattern }: { title: string; text: string; pattern?: Pattern }) {
  if (!pattern) return null;
  return (
    <Card style={{ gap: 6, paddingHorizontal: 10 }}>
      <View style={{ paddingHorizontal: 4, gap: 2 }}>
        <T v="h3">{title}</T>
        <T v="small" muted>
          {text}
        </T>
      </View>
      <Staff pattern={pattern} />
    </Card>
  );
}

export default function NotationScreen() {
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Как читать ноты' }} />
      <View style={{ gap: 6 }}>
        <T v="eyebrow">Нотная запись барабанов</T>
        <T v="h2" accessibilityRole="header">
          Как читать ноты барабанщика
        </T>
        <T>
          В обычной музыке высота ноты — это высота звука. У барабанов звуков по высоте нет, поэтому каждая линейка и каждый
          промежуток стана означает свой инструмент установки. Читай снизу вверх.
        </T>
      </View>

      <Card style={{ gap: 8, paddingHorizontal: 10 }}>
        <View style={{ paddingHorizontal: 4 }}>
          <T v="h3">Где что записывается</T>
        </View>
        <StaffKey />
        <View style={{ paddingHorizontal: 4, gap: 4 }}>
          <T v="small" muted>
            Промежутки считаем снизу. Бочка — первый, напольный том — второй, малый барабан — третий (над средней линейкой),
            малый том — четвёртый. Райд — крестик на верхней линейке, хай-хэт — крестик над ней, крэш — на добавочной линейке
            ещё выше.
          </T>
          <T v="small" muted>
            Две вертикальные палочки в начале стана — знак ударных вместо скрипичного ключа. Цифры 4/4 — в такте четыре
            четверти.
          </T>
        </View>
      </Card>

      <Example
        title="Два голоса: руки и ноги"
        text="Руки (хай-хэт, малый, томы, тарелки) пишутся со штилями вверх, ноги (бочка) со штилями вниз. Если ноты стоят друг под другом, они звучат одновременно."
        pattern={ROCK}
      />

      <T v="eyebrow">Сколько длится нота</T>
      <Example title="Четверти" text="Один удар на счёт: 1, 2, 3, 4. Ноты со штилем, без балки." pattern={QUARTERS} />
      <Example title="Восьмые" text="Два удара на счёт: 1 и 2 и 3 и 4 и. Ноты связаны балкой по две." pattern={EIGHTHS} />
      <Example
        title="Шестнадцатые"
        text="Четыре удара на счёт: 1 е и а 2 е и а. Две балки, ноты группируются по четыре."
        pattern={SIXTEENTHS}
      />
      <Example title="Триоли" text="Три удара на счёт: 1 и а 2 и а. Над группой стоит цифра 3 со скобкой." pattern={TRIPLETS} />

      <T v="eyebrow">Паузы и особые значки</T>
      <Example
        title="Паузы"
        text="Пауза — это тишина на этой доле. В голосе рук мы пишем их, в голосе ног для простоты пропускаем. Четвертная пауза стоит на всю долю, восьмая и шестнадцатая обозначают половину и четверть доли."
        pattern={RESTS}
      />
      <Example
        title="Открытый хай-хэт и тихие ноты"
        text="Кружок над крестиком — открытый хай-хэт, педаль отпущена, звук звенит. Нота в скобках — тихий (призрачный) удар малого, он едва слышен."
        pattern={MARKS}
      />
      <Example
        title="Аппликатура"
        text="Буквы под счётом показывают, какой рукой бить: R — правой, L — левой. Так записаны рудименты, например парадидл."
        pattern={PARADIDDLE}
      />

      <Card style={{ gap: 6 }}>
        <T v="h3">Как это связано со схемами</T>
        <T>
          В каждом ритме приложение показывает две записи: схему по строкам с числом ударов на каждый инструмент и те же ноты на
          стане. Число нотных головок одного инструмента в такте равно числу справа от его строки на схеме.
        </T>
      </Card>
    </Screen>
  );
}
