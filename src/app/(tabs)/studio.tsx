import { View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { StudioView } from '../../studio/StudioView';

export default function StudioScreen() {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StudioView />
    </View>
  );
}
