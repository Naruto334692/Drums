import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  normalizeLessonSettings,
  parseLessonSettings,
  type LessonSettings,
} from '../music/playback';

const STORAGE_KEY = 'music-master.lesson-player.v1';

/** Загружает общие для уроков настройки скорости и громкости. */
export async function loadLessonSettings(): Promise<LessonSettings> {
  try {
    return parseLessonSettings(await AsyncStorage.getItem(STORAGE_KEY));
  } catch {
    return parseLessonSettings(null);
  }
}

/** Сохраняет только нормализованные значения; false означает, что запись не удалась. */
export async function saveLessonSettings(value: LessonSettings): Promise<boolean> {
  try {
    const safe = normalizeLessonSettings(value);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
    return true;
  } catch {
    return false;
  }
}
