import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { DrumLibrary } from '../../components/DrumLibrary';
import { InstrumentCatalog } from '../../components/InstrumentCatalog';
import { Chip } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { INSTRUMENTS } from '../../music/catalog';
import type { InstId } from '../../music/core';

export type CatalogInst = 'dr' | InstId;
const TABS: { id: CatalogInst; label: string }[] = [{ id: 'dr', label: 'Барабаны' }, ...INSTRUMENTS.map((i) => ({ id: i.id as CatalogInst, label: i.short }))];

export default function LibraryScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ inst?: string; t?: string }>();
  const [inst, setInst] = useState<CatalogInst>('dr');

  // Переход с главного экрана: выбрать инструмент из адреса
  useEffect(() => {
    const p = params.inst;
    if (p && TABS.some((t) => t.id === p)) setInst(p as CatalogInst);
  }, [params.inst, params.t]);

  const selector = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} accessibilityRole="tablist">
      {TABS.map((t) => (
        <Chip key={t.id} label={t.label} on={inst === t.id} onPress={() => setInst(t.id)} />
      ))}
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ width: '100%', maxWidth: 720, alignSelf: 'center', flex: 1 }}>
        {inst === 'dr' ? <DrumLibrary header={selector} /> : <InstrumentCatalog key={inst} inst={inst} header={selector} />}
      </View>
    </View>
  );
}
