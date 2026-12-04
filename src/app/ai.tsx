import { useState } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import { complete, DEFAULT_MODEL, keyLooksValid, llmErrorText } from '../ai/llm';
import { secretsPersist } from '../ai/secret';
import { Btn, Card, Screen, T, Toggle } from '../components/ui';
import { useStore } from '../lib/store';
import { MONO, useTheme } from '../lib/theme';

export default function AiSettingsScreen() {
  const c = useTheme();
  const { teacher, setTeacher, neural, setNeural, model, setModel, apiKey, setApiKey } = useStore();
  const [key, setKey] = useState('');
  const [modelText, setModelText] = useState(model);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const hasKey = !!apiKey;

  const input = {
    minHeight: 48,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.bg,
    color: c.fg,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: MONO,
  } as const;

  const saveKey = async () => {
    if (!keyLooksValid(key)) {
      setMsg({ text: 'Ключ выглядит неверно: он длинный, без пробелов и русских букв.', bad: true });
      return;
    }
    const ok = await setApiKey(key);
    if (ok) {
      setKey('');
      setMsg({ text: secretsPersist ? 'Ключ сохранён на этом телефоне.' : 'Ключ принят до перезагрузки страницы: в браузере он нигде не хранится.' });
    } else setMsg({ text: 'Не удалось сохранить ключ.', bad: true });
  };

  const removeKey = async () => {
    await setApiKey('');
    setNeural(false);
    setMsg({ text: 'Ключ удалён, нейросеть выключена.' });
  };

  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const t = await complete({ key: apiKey, model: modelText.trim() || DEFAULT_MODEL }, 'Ты помощник. Отвечай одним словом.', [{ role: 'user', text: 'Скажи «ок».' }], { maxTokens: 20, timeoutMs: 15000 });
      setMsg({ text: `Связь есть. Нейросеть ответила: ${t.slice(0, 40)}` });
    } catch (e) {
      setMsg({ text: llmErrorText(e), bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ gap: 6 }}>
        <T v="eyebrow">Настройки ИИ</T>
        <T v="h2" accessibilityRole="header">
          Учитель и нейросеть
        </T>
      </View>

      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="h3">ИИ-учитель</T>
            <T v="small" muted>
              Совет под шапкой и окно с вопросами. То же делает кнопка «Учитель» в верхней строке.
            </T>
          </View>
          <Toggle value={teacher} onValueChange={setTeacher} accessibilityLabel="ИИ-учитель" />
        </View>
      </Card>

      <Card style={{ gap: 8 }}>
        <T v="h3">Встроенный помощник</T>
        <T v="small" muted>
          Работает всегда, без интернета и без ключа. Отвечает по готовой базе советов, ищет по каталогу правилами и составляет план занятий. Это не нейросеть: он не придумывает новые ответы и может не понять сложный вопрос.
        </T>
      </Card>

      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T v="h3">Нейросеть Claude (по желанию)</T>
            <T v="small" muted>
              Отвечает на свободные вопросы и лучше понимает поисковые запросы. Нужен твой собственный ключ от Anthropic.
            </T>
          </View>
          <Toggle
            value={neural && hasKey}
            disabled={!hasKey}
            onValueChange={setNeural}
            accessibilityLabel="Использовать нейросеть"
          />
        </View>

        <T v="small" muted>
          {hasKey ? 'Ключ задан.' : 'Ключ не задан.'}
          {!secretsPersist ? ' В веб-версии ключ живёт только до перезагрузки страницы.' : ''}
        </T>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder={hasKey ? 'Ввести другой ключ' : 'Вставь ключ'}
          placeholderTextColor={c.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Ключ нейросети"
          style={input}
        />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Btn small kind="ink" label="Сохранить ключ" onPress={() => void saveKey()} disabled={!key.trim()} />
          <Btn small label="Проверить связь" onPress={() => void test()} disabled={!hasKey || busy} />
          <Btn small label="Удалить ключ" onPress={() => void removeKey()} disabled={!hasKey} />
        </View>

        <View style={{ gap: 6 }}>
          <T v="small" muted>
            Модель
          </T>
          <TextInput
            value={modelText}
            onChangeText={setModelText}
            onBlur={() => {
              setModel(modelText);
              setModelText(modelText.trim() || DEFAULT_MODEL);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Название модели"
            style={input}
          />
          <T v="small" muted>
            {`По умолчанию ${DEFAULT_MODEL}: быстрая и недорогая. Название можно сменить, если у тебя другая модель.`}
          </T>
        </View>

        {msg ? (
          <Text style={{ color: msg.bad ? c.danger : c.ok, fontSize: 14, lineHeight: 20 }} accessibilityLiveRegion="polite">
            {msg.text}
          </Text>
        ) : null}
      </Card>

      <Card style={{ gap: 8 }}>
        <T v="h3">Что и куда отправляется</T>
        <T v="small" muted>
          Только когда нейросеть включена: твой вопрос, название экрана и число выученных упражнений уходят на сервер Anthropic (api.anthropic.com). Записи, ноты и файлы не отправляются. Ключ хранится в защищённом хранилище телефона и уходит только туда же. В приложении нет встроенных ключей.
        </T>
        <T v="small" muted>
          Запросы оплачиваются с твоего аккаунта Anthropic по их тарифам. Никому не показывай ключ. Если он попал не туда, отзови его в консоли и создай новый.
        </T>
        <Btn small label="Где взять ключ" onPress={() => void Linking.openURL('https://console.anthropic.com/').catch(() => undefined)} style={{ alignSelf: 'flex-start' }} />
      </Card>
    </Screen>
  );
}
