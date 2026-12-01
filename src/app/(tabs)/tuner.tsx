import { View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { TunerView } from '../../tuner/TunerView';

export default function TunerScreen() {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TunerView />
    </View>
  );
}
