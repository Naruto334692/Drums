import { View } from 'react-native';
import { useTheme } from '../lib/theme';
import { TrimView } from '../trim/TrimView';

export default function TrimScreen() {
  const c = useTheme();
  return <View style={{ flex: 1, backgroundColor: c.bg }}><TrimView /></View>;
}
