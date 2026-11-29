import { StyleSheet, Text, View } from 'react-native';
import { styles } from '../../../theme';
import type { PenliliStageProps } from './types';

export function Stage(_props: PenliliStageProps) {
  return <View style={surface.center}><Text style={styles.muted}>请在移动端体验 Penlili</Text></View>;
}
const surface = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center' },
});
