import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'tuner'
  | 'course'
  | 'library'
  | 'track'
  | 'plan'
  | 'more'
  | 'chevron'
  | 'back'
  | 'check'
  | 'play'
  | 'stop'
  | 'studio'
  | 'search'
  | 'help'
  | 'spark'
  | 'close'
  | 'send'
  | 'grid'
  | 'keyboard';

interface Props {
  name: IconName;
  color: ColorValue;
  size?: number;
}

export function Icon({ name, color, size = 24 }: Props) {
  const stroke = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === 'course' && (
        <>
          <Path d="M9 6h11M9 12h11M9 18h11" {...stroke} />
          <Circle cx={4.5} cy={6} r={1.3} fill={color} />
          <Circle cx={4.5} cy={12} r={1.3} fill={color} />
          <Circle cx={4.5} cy={18} r={1.3} fill={color} />
        </>
      )}
      {name === 'library' && (
        <>
          <Rect x={3.5} y={3.5} width={7} height={7} rx={2} {...stroke} />
          <Rect x={13.5} y={3.5} width={7} height={7} rx={2} {...stroke} />
          <Rect x={3.5} y={13.5} width={7} height={7} rx={2} {...stroke} />
          <Rect x={13.5} y={13.5} width={7} height={7} rx={2} {...stroke} />
        </>
      )}
      {name === 'track' && <Path d="M3.5 10v4M8 6v12M12.5 3v18M17 7.5v9M21 10.5v3" {...stroke} />}
      {name === 'plan' && (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={3} {...stroke} />
          <Path d="M3 10h18M8 3v4M16 3v4" {...stroke} />
        </>
      )}
      {name === 'more' && (
        <>
          <Circle cx={5} cy={12} r={1.8} fill={color} />
          <Circle cx={12} cy={12} r={1.8} fill={color} />
          <Circle cx={19} cy={12} r={1.8} fill={color} />
        </>
      )}
      {name === 'grid' && (
        <>
          <Rect x={3.5} y={3.5} width={7} height={7} rx={1.5} {...stroke} />
          <Rect x={13.5} y={3.5} width={7} height={7} rx={1.5} {...stroke} />
          <Rect x={3.5} y={13.5} width={7} height={7} rx={1.5} {...stroke} />
          <Rect x={13.5} y={13.5} width={7} height={7} rx={1.5} {...stroke} />
        </>
      )}
      {name === 'keyboard' && (
        <>
          <Rect x={2.5} y={5} width={19} height={14} rx={2} {...stroke} />
          <Path d="M7.25 5v8M12 5v8M16.75 5v8M2.5 13h19" {...stroke} />
          <Rect x={5.8} y={5} width={2.4} height={5} rx={0.5} fill={color} />
          <Rect x={10.8} y={5} width={2.4} height={5} rx={0.5} fill={color} />
          <Rect x={15.8} y={5} width={2.4} height={5} rx={0.5} fill={color} />
        </>
      )}
      {name === 'home' && <Path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6" {...stroke} />}
      {name === 'tuner' && (
        <>
          <Path d="M4 17a8.5 8.5 0 0 1 16 0" {...stroke} />
          <Path d="M12 17l3.5-6" {...stroke} />
          <Circle cx={12} cy={17} r={1.3} fill={color} />
        </>
      )}
      {name === 'chevron' && <Path d="M9 6l6 6-6 6" {...stroke} />}
      {name === 'back' && <Path d="M15 6l-6 6 6 6" {...stroke} />}
      {name === 'close' && <Path d="M6 6l12 12M18 6L6 18" {...stroke} />}
      {name === 'send' && <Path d="M4 12h15M13 6l6 6-6 6" {...stroke} />}
      {name === 'search' && (
        <>
          <Circle cx={10.5} cy={10.5} r={6} {...stroke} />
          <Path d="M15 15l5.5 5.5" {...stroke} />
        </>
      )}
      {name === 'studio' && (
        <>
          <Rect x={9} y={3} width={6} height={11} rx={3} {...stroke} />
          <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" {...stroke} />
        </>
      )}
      {name === 'help' && (
        <>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M9.5 9.5a2.6 2.6 0 1 1 3.9 2.2c-.9.5-1.4 1.1-1.4 2.1" {...stroke} />
          <Circle cx={12} cy={17} r={1.1} fill={color} />
        </>
      )}
      {name === 'spark' && <Path d="M12 3l1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9z" {...stroke} />}
      {name === 'check' && <Path d="M5 12.5l4.5 4.5L19 7" {...stroke} strokeWidth={2.6} />}
      {name === 'play' && <Path d="M7 4.5l12 7.5-12 7.5z" fill={color} />}
      {name === 'stop' && <Rect x={6} y={6} width={12} height={12} rx={2} fill={color} />}
    </Svg>
  );
}
