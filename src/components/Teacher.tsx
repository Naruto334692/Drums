import { usePathname, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { askTeacherLlm, llmErrorText, type Turn } from '../ai/llm';
import type { Go } from '../ai/kb';
import { answerById, ask, nextSteps, tipFor, type Answer, type NextStep, type PlanBlock } from '../ai/teacher';
import { useStore } from '../lib/store';
import { MONO, SANS, useTheme } from '../lib/theme';
import { Icon } from './Icon';
import { Btn, T } from './ui';

// ------------------------------------------------------------------------------------------------ состояние окна

interface Msg {
  id: number;
  from: 'me' | 'teacher';
  text: string;
  title?: string;
  go?: Go;
  plan?: PlanBlock[];
  next?: NextStep[];
  related?: { id: string; title: string }[];
  /** Пояснение под ответом, например почему ответила не нейросеть */
  note?: string;
  via?: 'local' | 'neural';
}

interface Ctx {
  open: () => void;
}

const TeacherCtx = createContext<Ctx>({ open: () => undefined });
export const useTeacher = (): Ctx => useContext(TeacherCtx);

function progressLine(learned: Set<number>): string {
  const parts = nextSteps(learned)
    .filter((s) => s.learned > 0)
    .map((s) => `${s.name}: выучено ${s.learned}`);
  return parts.length ? parts.join('; ') : 'пока ничего не выучено';
}

export function TeacherProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const value = useMemo<Ctx>(
    () => ({
      open: () => {
        setHasOpened(true);
        setVisible(true);
      },
    }),
    [],
  );
  return (
    <TeacherCtx.Provider value={value}>
      {children}
      {hasOpened ? <TeacherSheet visible={visible} onClose={() => setVisible(false)} /> : null}
    </TeacherCtx.Provider>
  );
}

// ------------------------------------------------------------------------------------------------ кнопка и полоска совета

/** Одна кнопка: включает и выключает учителя везде в приложении */
export function TeacherToggle() {
  const c = useTheme();
  const { teacher, setTeacher } = useStore();
  return (
    <Pressable
      onPress={() => setTeacher(!teacher)}
      accessibilityRole="switch"
      accessibilityState={{ checked: teacher }}
      accessibilityLabel={teacher ? 'ИИ-учитель включён. Нажми, чтобы выключить' : 'ИИ-учитель выключен. Нажми, чтобы включить'}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 36,
        paddingHorizontal: 10,
        borderWidth: 1,
        borderRadius: 18,
        borderColor: teacher ? c.accent : c.line,
        backgroundColor: teacher ? c.accent : c.band,
        opacity: pressed ? 0.82 : 1,
      })}
    >
      <Icon name="spark" color={teacher ? c.onInk : c.muted} size={16} />
      <Text style={{ color: teacher ? c.onInk : c.muted, fontFamily: SANS, fontWeight: '700', fontSize: 11.5, letterSpacing: 0.1 }}>
        {teacher ? 'УЧИТЕЛЬ: ВКЛ' : 'УЧИТЕЛЬ: ВЫКЛ'}
      </Text>
    </Pressable>
  );
}

/** Узкая полоска под шапкой: короткий совет для текущего экрана; нажатие открывает окно учителя */
export function TipBar() {
  const c = useTheme();
  const pathname = usePathname();
  const { open } = useTeacher();
  const tip = tipFor(pathname);
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`Совет учителя: ${tip.lines[0]}. Нажми, чтобы открыть окно учителя`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 32, backgroundColor: c.band, borderTopWidth: 1, borderTopColor: c.line }}
    >
      <Text style={{ color: c.accent, fontFamily: SANS, fontWeight: '800', fontSize: 11, letterSpacing: 1.1 }}>СОВЕТ</Text>
      <Text numberOfLines={1} style={{ flex: 1, color: c.fg, fontSize: 14, lineHeight: 19, fontFamily: SANS }}>
        {tip.lines[0]}
      </Text>
      <Icon name="chevron" color={c.muted} size={16} />
    </Pressable>
  );
}

interface HeaderProps {
  options: { title?: string };
  route: { name: string };
  back?: unknown;
  navigation: { goBack: () => void };
}

/** Шапка во всём приложении: название, кнопка учителя и (когда он включён) полоска совета */
export function AppHeader({ options, route, back, navigation }: HeaderProps) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { teacher } = useStore();
  const router = useRouter();
  const pathname = usePathname();
  const lastQuickPress = useRef(0);
  const title = options.title ?? route.name;
  const openQuickAccess = () => {
    const now = Date.now();
    if (pathname === '/quick' || now - lastQuickPress.current < 280) return;
    lastQuickPress.current = now;
    router.push('/quick');
  };
  return (
    <View style={{ backgroundColor: c.surface, paddingTop: insets.top, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingHorizontal: 14, gap: 10 }}>
        {back ? (
          <Pressable onPress={navigation.goBack} accessibilityRole="button" accessibilityLabel="Назад" hitSlop={8} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.band }}>
            <Icon name="back" color={c.ink} size={22} />
          </Pressable>
        ) : (
          <View accessibilityElementsHidden style={{ width: 30, height: 30, borderRadius: 10, borderWidth: 1, borderColor: c.line, backgroundColor: c.band, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }}><View style={{ width: 5, height: 15, borderRadius: 3, backgroundColor: c.ink }} /><View style={{ width: 5, height: 10, borderRadius: 3, backgroundColor: c.accent }} /></View>
        )}
        <Text numberOfLines={1} accessibilityRole="header" style={{ flex: 1, color: c.fg, fontFamily: SANS, fontWeight: '800', fontSize: 16, letterSpacing: 0.15 }}>
          {title}
        </Text>
        <Pressable
          onPress={openQuickAccess}
          accessibilityRole="button"
          accessibilityLabel="Быстрый доступ ко всем разделам"
          hitSlop={6}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 12,
            borderWidth: 1,
            borderColor: pathname === '/quick' ? c.accent : c.line,
            backgroundColor: pathname === '/quick' ? c.band : 'transparent',
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Icon name="grid" color={pathname === '/quick' ? c.accent : c.muted} size={19} />
        </Pressable>
        <TeacherToggle />
      </View>
      {teacher ? <TipBar /> : null}
    </View>
  );
}

// ------------------------------------------------------------------------------------------------ окно учителя

const toMsg = (a: Answer, id: number): Msg => ({ id, from: 'teacher', text: a.text, title: a.title, go: a.go, plan: a.plan, next: a.next, related: a.related, via: 'local' });

function TeacherSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const c = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { learned, teacher, setTeacher, neural, apiKey, model } = useStore();
  const [thread, setThread] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const idRef = useRef(1);
  const scroller = useRef<ScrollViewInstance>(null);
  const tip = tipFor(pathname);
  const neuralOn = neural && !!apiKey;

  const push = useCallback((m: Omit<Msg, 'id'>) => {
    setThread((t) => [...t, { ...m, id: idRef.current++ }]);
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 60);
  }, []);

  const go = (g: Go) => {
    onClose();
    router.push(g.route);
  };

  const send = async (raw: string) => {
    const q = raw.trim();
    if (!q || busy) return;
    setText('');
    push({ from: 'me', text: q });
    const local = ask(q, { learned });
    const structured = local.kind === 'plan' || local.kind === 'next' || local.kind === 'greet';
    if (!neuralOn || structured) {
      push(toMsg(local, 0));
      return;
    }
    setBusy(true);
    const history: Turn[] = thread.slice(-6).map((m) => ({ role: m.from === 'me' ? 'user' : 'assistant', text: m.text }));
    try {
      const answer = await askTeacherLlm({ key: apiKey, model }, q, { screen: tip.title, progress: progressLine(learned) }, history);
      push({ from: 'teacher', via: 'neural', text: answer, go: local.kind === 'kb' ? local.go : undefined });
    } catch (e) {
      push({ ...toMsg(local, 0), note: llmErrorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const openRelated = (id: string) => {
    const a = answerById(id);
    if (a) push(toMsg(a, 0));
  };

  const quick: { label: string; run: () => void }[] = [
    { label: 'Что дальше?', run: () => void send('Что учить дальше?') },
    { label: 'План 15 мин', run: () => void send('План занятия на 15 минут') },
    { label: 'План 30 мин', run: () => void send('План занятия на 30 минут') },
    { label: 'Инструкция', run: () => go({ label: '', route: '/help' }) },
    { label: 'Настройки ИИ', run: () => go({ label: '', route: '/ai' }) },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.62)' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Закрыть окно учителя" />
        <View
          accessibilityViewIsModal
          style={{ maxHeight: '86%', backgroundColor: c.surface, borderTopWidth: 2, borderTopColor: c.accent, paddingBottom: Math.max(insets.bottom, 8), width: '100%', maxWidth: 720, alignSelf: 'center' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line }}>
            <Icon name="spark" color={c.ink} size={20} />
            <View style={{ flex: 1 }}>
              <T v="eyebrow">ИИ-учитель</T>
              <T v="small" muted>
                {neuralOn ? 'Режим: нейросеть Claude, твой ключ' : 'Режим: встроенный помощник, без интернета'}
              </T>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Закрыть" hitSlop={8} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.line }}>
              <Icon name="close" color={c.fg} size={20} />
            </Pressable>
          </View>

          <ScrollView ref={scroller} style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
            <View style={{ borderWidth: 1, borderColor: c.line, borderLeftWidth: 3, borderLeftColor: c.accent, padding: 12, gap: 6, backgroundColor: c.bg }}>
              <T v="eyebrow">{`Совет: ${tip.title}`}</T>
              {tip.lines.map((l) => (
                <T key={l} v="small">{`▸ ${l}`}</T>
              ))}
              {tip.go ? <Btn small label={tip.go.label} onPress={() => go(tip.go as Go)} style={{ alignSelf: 'flex-start', marginTop: 4 }} /> : null}
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {quick.map((q) => (
                <Btn key={q.label} small label={q.label} onPress={q.run} disabled={busy && q.label.startsWith('План')} />
              ))}
            </View>

            {thread.map((m) =>
              m.from === 'me' ? (
                <View key={m.id} style={{ alignSelf: 'flex-end', maxWidth: '86%', borderWidth: 1, borderColor: c.ink, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ color: c.fg, fontFamily: SANS, fontSize: 15, lineHeight: 22 }}>{m.text}</Text>
                </View>
              ) : (
                <View key={m.id} style={{ borderWidth: 1, borderColor: c.line, borderLeftWidth: 3, borderLeftColor: c.ink, padding: 12, gap: 8, backgroundColor: c.bg }}>
                  {m.title ? <T v="h3">{m.title}</T> : null}
                  <T>{m.text}</T>
                  {m.plan?.map((b, i) => (
                    <View key={`${b.title}${i}`} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8, gap: 3 }}>
                      <T v="mono" style={{ color: c.accent, fontWeight: '700' }}>{`${b.minutes} МИН · ${b.title}`}</T>
                      <T v="small">{b.text}</T>
                      {b.go ? <Btn small label={b.go.label} onPress={() => go(b.go as Go)} style={{ alignSelf: 'flex-start' }} /> : null}
                    </View>
                  ))}
                  {m.next?.map((s) => (
                    <Pressable key={s.inst} onPress={() => go({ label: '', route: s.route })} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                      <View style={{ flex: 1 }}>
                        <T v="mono" style={{ fontWeight: '700' }}>{s.name}</T>
                        <T v="small" muted>{s.n ? `Выучено ${s.learned}. Дальше: № ${s.n}${s.section ? `, ${s.section}` : ''}` : 'Всё выучено'}</T>
                      </View>
                      <Icon name="chevron" color={c.muted} size={18} />
                    </Pressable>
                  ))}
                  {m.go ? <Btn small kind="ink" label={m.go.label} onPress={() => go(m.go as Go)} style={{ alignSelf: 'flex-start' }} /> : null}
                  {m.related?.length ? (
                    <View style={{ gap: 4 }}>
                      <T v="small" muted>
                        Ещё по теме:
                      </T>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {m.related.map((r) => (
                          <Btn key={r.id} small label={r.title} onPress={() => openRelated(r.id)} />
                        ))}
                      </View>
                    </View>
                  ) : null}
                  {m.note ? <T v="small" style={{ color: c.danger }}>{m.note}</T> : null}
                  <T v="small" muted>
                    {m.via === 'neural' ? 'Ответ нейросети. Проверяй важное у педагога.' : 'Ответ из готовой базы советов, это не нейросеть.'}
                  </T>
                </View>
              ),
            )}
            {busy ? <T v="mono" style={{ color: c.accent }}>Учитель думает…</T> : null}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line }}>
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => void send(text)}
              placeholder="Задай вопрос: как играть баррэ?"
              placeholderTextColor={c.muted}
              returnKeyType="send"
              accessibilityLabel="Вопрос учителю"
              maxLength={400}
              style={{ flex: 1, minHeight: 48, borderWidth: 1, borderColor: c.line, backgroundColor: c.bg, color: c.fg, paddingHorizontal: 12, fontFamily: SANS, fontSize: 16, lineHeight: 22, borderRadius: 12 }}
            />
            <Pressable
              onPress={() => void send(text)}
              disabled={busy || !text.trim()}
              accessibilityRole="button"
              accessibilityLabel="Спросить"
              style={{ width: 52, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent, borderRadius: 12, opacity: busy || !text.trim() ? 0.4 : 1 }}
            >
              <Icon name="send" color={c.onInk} size={22} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 8 }}>
            <Btn
              small
              label={teacher ? 'Выключить учителя' : 'Включить учителя'}
              onPress={() => {
                setTeacher(!teacher);
                if (teacher) onClose();
              }}
              style={{ flex: 1 }}
            />
            <Btn small label="Очистить чат" onPress={() => setThread([])} disabled={!thread.length} style={{ flex: 1 }} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
