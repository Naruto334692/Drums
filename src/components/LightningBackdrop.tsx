import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/**
 * Lightweight, native lightning animation for the home menu.
 * The dark center leaves the cards readable while the electric arcs frame the screen edges.
 */
export function LightningBackdrop() {
  const flash = useRef(new Animated.Value(0.22)).current;
  const branchFlash = useRef(new Animated.Value(0.12)).current;

  useFocusEffect(
    useCallback(() => {
    const mainLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(flash, { toValue: 0.92, duration: 110, useNativeDriver: true }),
        Animated.timing(flash, { toValue: 0.24, duration: 180, useNativeDriver: true }),
        Animated.delay(220),
        Animated.timing(flash, { toValue: 0.78, duration: 80, useNativeDriver: true }),
        Animated.timing(flash, { toValue: 0.16, duration: 360, useNativeDriver: true }),
        Animated.delay(520),
      ]),
    );
    const branchLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(260),
        Animated.timing(branchFlash, { toValue: 0.86, duration: 95, useNativeDriver: true }),
        Animated.timing(branchFlash, { toValue: 0.08, duration: 460, useNativeDriver: true }),
        Animated.delay(380),
      ]),
    );
    mainLoop.start();
    branchLoop.start();
      return () => {
        mainLoop.stop();
        branchLoop.stop();
      };
    }, [branchFlash, flash]),
  );

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: flash }]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 900" preserveAspectRatio="xMidYMid slice">
          <Path
            d="M-12 0 L18 50 L5 88 L40 132 L22 178 L52 223 L30 268 L58 315 L24 356 L44 402 L16 451 L39 500 L20 548 L50 592 L23 635 L43 688 L14 731 L34 779 L8 828 L30 900"
            fill="none" stroke="#fcee0a" strokeWidth="11" strokeOpacity={0.19} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M412 -20 L385 38 L399 72 L365 120 L387 170 L352 218 L378 260 L348 310 L382 354 L360 400 L390 446 L365 492 L390 542 L354 588 L380 635 L350 680 L387 730 L360 775 L390 820 L370 900"
            fill="none" stroke="#fcee0a" strokeWidth="11" strokeOpacity={0.19} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M-12 0 L18 50 L5 88 L40 132 L22 178 L52 223 L30 268 L58 315 L24 356 L44 402 L16 451 L39 500 L20 548 L50 592 L23 635 L43 688 L14 731 L34 779 L8 828 L30 900"
            fill="none" stroke="#fff7a1" strokeWidth="2.2" strokeOpacity={0.92} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M412 -20 L385 38 L399 72 L365 120 L387 170 L352 218 L378 260 L348 310 L382 354 L360 400 L390 446 L365 492 L390 542 L354 588 L380 635 L350 680 L387 730 L360 775 L390 820 L370 900"
            fill="none" stroke="#fff7a1" strokeWidth="2.2" strokeOpacity={0.92} strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M0 105 L28 116 L43 104 L61 130 L83 136 M400 188 L373 200 L356 184 L338 213 L317 220 M0 670 L29 652 L47 669 L67 640 L89 630 M400 755 L372 741 L351 759 L333 730 L312 722"
            fill="none" stroke="#fcee0a" strokeWidth="5" strokeOpacity={0.7} strokeLinecap="round" strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: branchFlash }]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 900" preserveAspectRatio="xMidYMid slice">
          <Path
            d="M0 24 L42 48 L61 72 L88 59 L113 89 L148 102 M400 42 L360 61 L340 91 L313 80 L288 112 L257 124 M0 840 L42 817 L64 788 L91 803 L117 775 L148 758 M400 866 L361 841 L340 812 L312 825 L284 793 L253 778"
            fill="none" stroke="#fff19a" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
          />
          <Path
            d="M28 117 L57 143 L47 164 L72 180 M372 308 L348 328 L360 350 L337 368 M24 528 L52 506 L42 482 L65 462 M375 590 L349 570 L360 548 L336 530"
            fill="none" stroke="#fcee0a" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}
