import { View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { TrackView } from '../../track/TrackView';

export default function TrackScreen() {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TrackView />
    </View>
  );
}
