import React, { PropsWithChildren } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, space } from '@/constants/theme'
import { COINGECKO_ATTRIBUTION, GECKOTERMINAL_ATTRIBUTION } from '@/lib/config'

export function Screen({
  children,
  scroll = true,
  onRefresh,
}: PropsWithChildren<{ scroll?: boolean; onRefresh?: () => void }>) {
  const body = <View style={styles.body}>{children}</View>
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {scroll ? <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>{body}</ScrollView> : body}
    </SafeAreaView>
  )
}

export function H1({ children }: PropsWithChildren) {
  return <Text style={styles.h1}>{children}</Text>
}
export function H2({ children }: PropsWithChildren) {
  return <Text style={styles.h2}>{children}</Text>
}
export function Muted({ children, style, onPress }: PropsWithChildren<{ style?: any; onPress?: () => void }>) {
  return (
    <Text
      style={[styles.muted, style, onPress && { textDecorationLine: 'underline' }]}
      onPress={onPress}
      accessibilityRole={onPress ? 'link' : undefined}
    >
      {children}
    </Text>
  )
}
export function Body({ children, style }: PropsWithChildren<{ style?: any }>) {
  return <Text style={[styles.text, style]}>{children}</Text>
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Row({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.row, style]}>{children}</View>
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  accessibilityLabel,
}: {
  title: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  loading?: boolean
  accessibilityLabel?: string
}) {
  const bg = variant === 'primary' ? colors.accent : variant === 'danger' ? '#3A1A1F' : colors.cardAlt
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}
    >
      {loading ? (
        <ActivityIndicator color={colors.text} />
      ) : (
        <Text style={[styles.buttonText, variant === 'danger' && { color: colors.red }]}>{title}</Text>
      )}
    </Pressable>
  )
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, style]} {...rest} />
    </View>
  )
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[styles.chip, active && { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
    >
      <Text numberOfLines={1} style={[styles.text, { fontSize: 14 }]}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Required on every screen that shows CoinGecko (or GeckoTerminal) data. */
export function Attribution({ onchain }: { onchain?: boolean }) {
  return (
    <View style={{ alignItems: 'center', gap: 2, marginTop: space.sm }}>
      <Text
        accessibilityRole="link"
        style={styles.attribution}
        onPress={() => Linking.openURL(COINGECKO_ATTRIBUTION.url)}
      >
        {COINGECKO_ATTRIBUTION.text}
      </Text>
      {onchain ? (
        <Text
          accessibilityRole="link"
          style={styles.attribution}
          onPress={() => Linking.openURL(GECKOTERMINAL_ATTRIBUTION.url)}
        >
          {GECKOTERMINAL_ATTRIBUTION.text}
        </Text>
      ) : null}
    </View>
  )
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  const msg = error instanceof Error ? error.message : String(error)
  return <Text style={{ color: colors.red }}>{msg}</Text>
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { padding: space.lg, gap: space.md },
  h1: { color: colors.text, fontSize: 28, fontWeight: '700' },
  h2: { color: colors.text, fontSize: 18, fontWeight: '600' },
  text: { color: colors.text, fontSize: 16 },
  muted: { color: colors.muted, fontSize: 14 },
  label: { color: colors.muted, fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: space.lg,
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  button: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  input: {
    backgroundColor: colors.cardAlt,
    color: colors.text,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  // alignSelf/flexGrow keep chips pill-sized inside horizontal ScrollViews (which stretch children by default)
  chip: {
    alignSelf: 'center',
    flexGrow: 0,
    flexShrink: 0,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  attribution: { color: colors.muted, fontSize: 12, textDecorationLine: 'underline' },
})
