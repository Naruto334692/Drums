import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * Лёгкая молния для главного экрана.
 * Один SVG-слой и один нативный opacity-аниматор вместо двух быстрых циклов.
 */
export function LightningBackdrop({ color = '#FCEE0A' }: { color?: string }) {
  const pulse = useRef(new Animated.Value(0.3)).current;

  useFocusEffect(
    useCallback(() => {
      const animation = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 0.48, duration: 900, useNativeDriver: true }),
          Animated.delay(1500),
          Animated.timing(pulse, { toValue: 0.22, duration: 1100, useNativeDriver: true }),
          Animated.delay(1900),
        ]),
      );
      animation.start();
      return () => {
        animation.stop();
        pulse.setValue(0.3);
      };
    }, [pulse]),
  );

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: pulse }]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 900" preserveAspectRatio="xMidYMid slice">
          <Path
            d="M-12 0 L18 50 L5 88 L40 132 L22 178 L52 223 L30 268 L58 315 L24 356 L44 402 L16 451 L39 500 L20 548 L50 592 L23 635 L43 688 L14 731 L34 779 L8 828 L30 900"
            fill="none" stroke={color} strokeWidth="2.4" strokeOpacity={0.72} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M412 -20 L385 38 L399 72 L365 120 L387 170 L352 218 L378 260 L348 310 L382 354 L360 400 L390 446 L365 492 L390 542 L354 588 L380 635 L350 680 L387 730 L360 775 L390 820 L370 900"
            fill="none" stroke={color} strokeWidth="2.4" strokeOpacity={0.72} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M0 105 L28 116 L43 104 L61 130 L83 136 M400 188 L373 200 L356 184 L338 213 L317 220 M0 670 L29 652 L47 669 L67 640 L89 630 M400 755 L372 741 L351 759 L333 730 L312 722"
            fill="none" stroke={color} strokeWidth="1.8" strokeOpacity={0.56} strokeLinecap="round" strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}
