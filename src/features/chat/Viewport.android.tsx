import { BlurTargetView } from 'expo-blur';
import { useMemo, useRef, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardInsets } from '../../components/keyboard-insets';
import { ChatGlassBackdrop } from '../../components/depth-glass';
import { useOpaqueMaterial } from '../../components/liquid-access';
import { isLiquidGlass } from '../../demo/mode';
import { useAppearance } from '../../components/appearance';
import { WallpaperImage, WallpaperVisible } from './background/WallpaperImage';
import { useChatBackgrounds } from './background/store';
import { colors } from '../../theme';
import { chatLayout } from './ui';

export { KeyboardInsets };

export function ChatViewport({ children, floatingChrome, peer }: { children: ReactNode; floatingChrome?: boolean; peer?: string }) {
  const { bottom } = useSafeAreaInsets();
  const { scheme } = useAppearance();
  const picture = useChatBackgrounds().resolve(peer);
  const target = useRef<ComponentRef<typeof BlurTargetView>>(null);
  const opaque = useOpaqueMaterial();
  const backdrop = useMemo(() => isLiquidGlass && picture && !opaque ? { target, opaque } : undefined, [picture, opaque]);
  return <SafeAreaView style={[local.safe, floatingChrome && local.floating,
    scheme === 'light' && (isLiquidGlass && !picture ? local.defaultBackdrop : local.white)]} edges={['top', 'left', 'right']}>
    <View style={[chatLayout.page, scheme === 'dark' && local.floating]}>
      {picture && (backdrop
        ? <BlurTargetView ref={target} pointerEvents="none" style={StyleSheet.absoluteFill}>
          <WallpaperImage picture={picture} style={StyleSheet.absoluteFill} />
        </BlurTargetView>
        : <WallpaperImage picture={picture} style={StyleSheet.absoluteFill} />)}
      <WallpaperVisible.Provider value={!!picture}>
        <ChatGlassBackdrop.Provider value={backdrop}>
          <KeyboardInsets bottom={bottom}>{children}</KeyboardInsets>
        </ChatGlassBackdrop.Provider>
      </WallpaperVisible.Provider>
    </View>
  </SafeAreaView>;
}

const local = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.panel },
  floating: { backgroundColor: colors.backdrop },
  white: { backgroundColor: '#FFFFFF' },
  defaultBackdrop: { backgroundColor: '#F1F1F1' },
});
