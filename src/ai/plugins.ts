/**
 * Справочник бесплатных программ и плагинов для музыки. Список составлен вручную (по обзорам 2026 года): приложение
 * не заходит в интернет само, поэтому цены и условия могут измениться, проверяй на странице производителя.
 * Плагины (VST3, AU, CLAP) ставятся в программу для записи музыки на компьютере, а не в телефон.
 */
export type PluginKind = 'synth' | 'sampler' | 'fx' | 'drums' | 'amp' | 'meter' | 'daw';

export interface PluginInfo {
  id: string;
  name: string;
  maker: string;
  kind: PluginKind;
  /** Что это и зачем */
  what: string;
  /** Слова для поиска */
  kw: string;
  /** Официальная страница, если она проверена; иначе ссылка строится как поиск по названию */
  url?: string;
}

export const KIND_LABEL: Record<PluginKind, string> = {
  synth: 'Синтезатор',
  sampler: 'Семплер',
  fx: 'Эффект',
  drums: 'Барабаны',
  amp: 'Гитарный усилитель',
  meter: 'Измерение',
  daw: 'Программа для записи',
};

export const PLUGINS: PluginInfo[] = [
  { id: 'vital', name: 'Vital', maker: 'Vital Audio', kind: 'synth', what: 'Современный синтезатор на таблицах волн: пэды, басы, лиды. Есть бесплатная версия.', kw: 'синтезатор синт wavetable пэд бас лид звуки пресеты', url: 'https://vital.audio/' },
  { id: 'surge', name: 'Surge XT', maker: 'Surge Synth Team', kind: 'synth', what: 'Мощный синтезатор с открытым кодом: много волн, фильтров и эффектов.', kw: 'синтезатор синт открытый звуки пресеты бас лид пэд', url: 'https://surge-synthesizer.github.io/' },
  { id: 'supermassive', name: 'Valhalla Supermassive', maker: 'Valhalla DSP', kind: 'fx', what: 'Бесплатная реверберация и эхо: от комнаты до космоса.', kw: 'реверб реверберация эхо дилей пространство эффект голос', url: 'https://valhalladsp.com/shop/reverb/valhalla-supermassive/' },
  { id: 'nova', name: 'TDR Nova', maker: 'Tokyo Dawn Records', kind: 'fx', what: 'Эквалайзер, который реагирует на громкость: чистит мутность и резкость.', kw: 'эквалайзер эквализация тембр динамический частоты мастеринг мутный', url: 'https://www.tokyodawn.net/tdr-nova/' },
  { id: 'kotelnikov', name: 'TDR Kotelnikov', maker: 'Tokyo Dawn Records', kind: 'fx', what: 'Бесплатный компрессор для мастеринга и сведения: ровный, «чистый» звук.', kw: 'компрессор сжатие мастеринг плотность динамика' },
  { id: 'ott', name: 'OTT', maker: 'Xfer Records', kind: 'fx', what: 'Многополосный компрессор: делает звук ярким и плотным. Сильный эффект, добавляй понемногу.', kw: 'компрессор сжатие яркий плотный электронная музыка эффект', url: 'https://xferrecords.com/freeware' },
  { id: 'span', name: 'Voxengo SPAN', maker: 'Voxengo', kind: 'meter', what: 'Анализатор спектра: показывает, какие частоты слишком громкие.', kw: 'анализатор спектр частоты измерение мастеринг сведение глаз' },
  { id: 'youlean', name: 'Youlean Loudness Meter', maker: 'Youlean', kind: 'meter', what: 'Измеритель громкости в LUFS: проверь, что мастеринг дал нужные цифры. Есть бесплатная версия.', kw: 'громкость lufs луфс измеритель мастеринг стриминг пик нормализация' },
  { id: 'kilohearts', name: 'Kilohearts Essentials', maker: 'Kilohearts', kind: 'fx', what: 'Набор бесплатных эффектов: фильтры, искажение, хор, эхо и другое.', kw: 'эффекты набор фильтр искажение хор эхо дилей дистошн модуляция' },
  { id: 'splice', name: 'Splice INSTRUMENT', maker: 'Splice', kind: 'sampler', what: 'Бесплатный проигрыватель звуков и семплов с набором встроенных инструментов.', kw: 'семплер сэмплер инструменты звуки сэмплы семплы пресеты', url: 'https://splice.com/instrument' },
  { id: 'decent', name: 'Decent Sampler', maker: 'Decent Samples', kind: 'sampler', what: 'Бесплатный проигрыватель семплов: ставишь и открываешь бесплатные библиотеки инструментов, от пианино до гитар.', kw: 'семплер сэмплер библиотеки пианино гитара пресеты звуки инструменты' },
  { id: 'nam', name: 'Neural Amp Modeler и TONE3000', maker: 'NAM, TONE3000', kind: 'amp', what: 'Бесплатные «слепки» гитарных усилителей и педалей: подключи электрогитару и получи звук рок-усилителя.', kw: 'гитара электрогитара усилитель комбик гитарный амп педаль дисторшн овердрайв перегруз звук рифф нейросеть' },
  { id: 'hydrogen', name: 'Hydrogen', maker: 'Hydrogen team', kind: 'drums', what: 'Бесплатная барабанная машина с открытым кодом: пиши ритмы кликами.', kw: 'барабаны драм машина ритм биты секвенсор ударные', url: 'https://www.hydrogen-music.org/' },
  { id: 'audacity', name: 'Audacity', maker: 'Audacity Team', kind: 'daw', what: 'Бесплатный редактор звука: запись голоса, чистка шума, обрезка, простая обработка.', kw: 'запись голоса редактор звука шум обрезать подкаст вокал программа компьютер', url: 'https://www.audacityteam.org/' },
  { id: 'lmms', name: 'LMMS', maker: 'LMMS', kind: 'daw', what: 'Бесплатная программа для создания музыки: ритмы, синтезаторы, сведение.', kw: 'программа музыка создание сочинять сводить секвенсор ритм бит daw студия', url: 'https://lmms.io/' },
  { id: 'ardour', name: 'Ardour', maker: 'Ardour', kind: 'daw', what: 'Программа для записи и сведения многодорожечных записей. Условия получения проверь на сайте.', kw: 'запись сведение многодорожечная программа daw студия вокал гитара', url: 'https://ardour.org/' },
];

export const pluginById = (id: string): PluginInfo | undefined => PLUGINS.find((p) => p.id === id);
