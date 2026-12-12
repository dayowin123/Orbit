import React, { PropsWithChildren, ReactNode, useCallback, useEffect, useRef } from 'react'
import {
  ActivityIndicator,
  Dimensions,
  Linking,
  Pressable,
  Text as RNText,
  TextInput as RNTextInput,
  ScrollView,
  StyleProp,
  StyleSheet,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, fontForWeight, fonts, radius, space, type } from '@/constants/theme'
import { COINGECKO_ATTRIBUTION, GECKOTERMINAL_ATTRIBUTION } from '@/lib/config'
import { friendlyError, isNetworkError } from '@/lib/net-errors'
import { Icon, IconName } from './icon'
import { TopGlow } from './top-glow'
import { FocusedTeza8Logo } from './teza8-logo-animated'
import { emitInputFocus, onInputFocus, useKeyboard } from '@/services/keyboard'

/**
 * App text. Always renders in the bundled Inter font (some phones, e.g. Samsung with a handwriting
 * system font, would otherwise draw every label in that font). fontWeight is mapped to the matching
 * Inter family because Android ignores weights for custom fonts. An explicit fontFamily (monospace) wins.
 */
export function Text({ style, ...rest }: TextProps) {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle
  const { fontWeight, fontFamily, ...others } = flat
  return (
    <RNText
      {...rest}
      style={[
        { color: colors.text, fontSize: type.body.fontSize },
        others,
        { fontFamily: fontFamily ?? fontForWeight(fontWeight) },
      ]}
    />
  )
}

export function TextInput(props: TextInputProps) {
  return (
    <RNTextInput
      placeholderTextColor={colors.faint}
      {...props}
      onFocus={(e) => {
        emitInputFocus()
        props.onFocus?.(e)
      }}
      style={[{ fontFamily: fonts.regular }, props.style]}
    />
  )
}

/**
 * A ScrollView that never lets the keyboard cover the field being typed in: it pads its bottom by
 * the keyboard height and scrolls the focused input up into view (on open, and when moving between
 * fields). Used by every scrolling screen.
 */
export const KeyboardAwareScrollView = React.forwardRef<
  any,
  React.ComponentProps<typeof ScrollView> & { extraBottom?: number }
>(function KeyboardAwareScrollView({ contentContainerStyle, extraBottom = 48, onScroll, children, ...rest }, outer) {
  const ref = useRef<any>(null)
  const offset = useRef(0)
  const kb = useKeyboard()
  const kbRef = useRef(kb)
  useEffect(() => {
    kbRef.current = kb
  }, [kb])

  const reveal = useCallback(() => {
    const k = kbRef.current
    if (!k.height) return
    const input = (RNTextInput as any).State?.currentlyFocusedInput?.()
    if (!input?.measureInWindow || !ref.current) return
    input.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      const keyboardTop = k.top ?? Dimensions.get('window').height - k.height
      const limit = keyboardTop - 24
      if (y + h > limit) ref.current?.scrollTo({ y: offset.current + (y + h - limit), animated: true })
      else if (y < 80) ref.current?.scrollTo({ y: Math.max(0, offset.current - (80 - y)), animated: true })
    })
  }, [])

  // Keyboard opened (or changed size): reveal the focused field once the padding has applied.
  useEffect(() => {
    if (!kb.height) return
    const t = setTimeout(reveal, 80)
    return () => clearTimeout(t)
  }, [kb.height, reveal])
  // Moved to another field while the keyboard is already open.
  useEffect(
    () =>
      onInputFocus(() => {
        setTimeout(reveal, 250)
      }),
    [reveal],
  )

  return (
    <ScrollView
      ref={(r: any) => {
        ref.current = r
        if (typeof outer === 'function') outer(r)
        else if (outer) outer.current = r
      }}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={32}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y
        onScroll?.(e)
      }}
      contentContainerStyle={[contentContainerStyle, { paddingBottom: extraBottom + kb.height }]}
      {...rest}
    >
      {children}
    </ScrollView>
  )
})

export function Screen({ children, scroll = true }: PropsWithChildren<{ scroll?: boolean }>) {
  const body = <View style={styles.body}>{children}</View>
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <TopGlow />
      {scroll ? <KeyboardAwareScrollView>{body}</KeyboardAwareScrollView> : body}
    </SafeAreaView>
  )
}

export function Display({
  children,
  style,
  numberOfLines,
}: PropsWithChildren<{ style?: StyleProp<TextStyle>; numberOfLines?: number }>) {
  return (
    <Text style={[styles.display, style]} numberOfLines={numberOfLines} adjustsFontSizeToFit={!!numberOfLines}>
      {children}
    </Text>
  )
}
export function H1({ children, style }: PropsWithChildren<{ style?: StyleProp<TextStyle> }>) {
  return <Text style={[styles.h1, style]}>{children}</Text>
}
export function H2({ children, style }: PropsWithChildren<{ style?: StyleProp<TextStyle> }>) {
  return <Text style={[styles.h2, style]}>{children}</Text>
}
export function Label({ children, style }: PropsWithChildren<{ style?: StyleProp<TextStyle> }>) {
  return <Text style={[styles.label, style]}>{children}</Text>
}
export function Muted({
  children,
  style,
  onPress,
  numberOfLines,
}: PropsWithChildren<{ style?: StyleProp<TextStyle>; onPress?: () => void; numberOfLines?: number }>) {
  return (
    <Text
      style={[styles.muted, onPress && { color: colors.accent }, style]}
      onPress={onPress}
      numberOfLines={numberOfLines}
      accessibilityRole={onPress ? 'link' : undefined}
    >
      {children}
    </Text>
  )
}
export function Body({
  children,
  style,
  numberOfLines,
}: PropsWithChildren<{ style?: StyleProp<TextStyle>; numberOfLines?: number }>) {
  return (
    <Text style={[styles.text, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  )
}
/** Numbers (prices, amounts): tabular figures so digits line up and do not jump while refreshing. */
export function Num({
  children,
  style,
  numberOfLines,
}: PropsWithChildren<{ style?: StyleProp<TextStyle>; numberOfLines?: number }>) {
  return (
    <Text style={[styles.text, styles.tabular, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  )
}

/** A 24h (or any) percent change. Green and red are used only for price moves. */
export function Change({
  pct,
  suffix,
  style,
}: {
  pct: number | null | undefined
  suffix?: string
  style?: StyleProp<TextStyle>
}) {
  if (pct == null || !Number.isFinite(pct)) return null
  const up = pct >= 0
  return (
    <Text style={[styles.small, styles.tabular, { color: up ? colors.green : colors.red }, style]}>
      {up ? '+' : '−'}
      {Math.abs(pct).toFixed(2)}%{suffix ? ` ${suffix}` : ''}
    </Text>
  )
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Row({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.row, style]}>{children}</View>
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: space.xs }} />
}

/**
 * Grouped settings list: an uppercase caption over one rounded card of rows separated by hairlines
 * (the pattern system settings use on Android and iOS).
 */
export function ListSection({ title, footer, children }: PropsWithChildren<{ title?: string; footer?: string }>) {
  const items = React.Children.toArray(children).filter(Boolean)
  return (
    <View style={{ gap: space.sm }}>
      {title ? <Text style={[styles.label, { marginLeft: space.xs, marginTop: space.sm }]}>{title}</Text> : null}
      <View style={styles.listCard}>
        {items.map((child, i) => (
          <View key={i}>
            {i > 0 ? <View style={styles.listDivider} /> : null}
            {child}
          </View>
        ))}
      </View>
      {footer ? <Text style={[styles.muted, { marginHorizontal: space.xs, fontSize: 12 }]}>{footer}</Text> : null}
    </View>
  )
}

/** One settings row: tinted icon tile, title and optional subtitle, then a value, a switch or a chevron. */
export function ListRow({
  icon,
  title,
  subtitle,
  value,
  right,
  onPress,
  destructive,
  tint = colors.accent,
  chevron,
  leading,
  loading,
}: {
  icon?: IconName
  title: string
  subtitle?: string
  value?: string
  right?: ReactNode
  onPress?: () => void
  destructive?: boolean
  tint?: string
  chevron?: boolean
  leading?: ReactNode
  loading?: boolean
}) {
  const fg = destructive ? colors.red : colors.text
  const content = (
    <View style={styles.listRow}>
      {leading ??
        (icon ? (
          <View style={[styles.listIcon, { backgroundColor: (destructive ? colors.red : tint) + '26' }]}>
            <Icon name={icon} size={18} color={destructive ? colors.red : tint} />
          </View>
        ) : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.text, { color: fg, fontWeight: '500' }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? <Text style={[styles.muted, { fontSize: 12.5 }]}>{subtitle}</Text> : null}
      </View>
      {value ? (
        <Text style={[styles.muted, styles.tabular]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {loading ? <ActivityIndicator color={colors.muted} /> : right}
      {(chevron ?? (onPress && !right)) ? <Icon name="chevronRight" size={16} color={colors.faint} /> : null}
    </View>
  )
  if (!onPress) return content
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={loading}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.cardAlt : 'transparent' })}
    >
      {content}
    </Pressable>
  )
}

/** Small tinted label (status). Tint is a theme colour; the background is the same at 15%. */
export function Pill({ label, tint = colors.accent, icon }: { label: string; tint?: string; icon?: IconName }) {
  return (
    <View style={[styles.pill, { backgroundColor: tint + '26' }]}>
      {icon ? <Icon name={icon} size={12} color={tint} /> : null}
      <Text style={[styles.pillText, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}

/** Tab screen title: H1 with an optional action on the right and a subtitle under it. */
export function ScreenHeader({
  title,
  subtitle,
  right,
  logo,
}: {
  title: string
  subtitle?: string
  right?: ReactNode
  /** Show the living Teza8 8 before the title (tab screens). */
  logo?: boolean
}) {
  return (
    <View style={{ gap: 2 }}>
      <Row style={{ justifyContent: 'flex-start', gap: space.md }}>
        {logo ? <FocusedTeza8Logo size={30} /> : null}
        <H1 style={{ flex: 1 }}>{title}</H1>
        {right}
      </Row>
      {subtitle ? <Muted>{subtitle}</Muted> : null}
    </View>
  )
}

/** Thin progress bar (0..1). */
export function ProgressBar({ value, tint = colors.accent }: { value: number; tint?: string }) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  return (
    <View
      style={styles.progressTrack}
      accessibilityRole="progressbar"
      accessibilityValue={{ now: Math.round(pct * 100), min: 0, max: 100 }}
    >
      <View style={[styles.progressFill, { width: `${pct * 100}%`, backgroundColor: tint }]} />
    </View>
  )
}

/** One figure in a stats row: caption over a tabular number. */
export function Stat({ label, value, tint }: { label: string; value: string; tint?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[styles.muted, { fontSize: 12 }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.text, styles.tabular, { fontWeight: '600', color: tint ?? colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  )
}

/** Section title with an optional action on the right ("See all"). */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <Row style={{ marginTop: space.sm }}>
      <H2>{title}</H2>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.small, { color: colors.accent }]}>{action}</Text>
        </Pressable>
      ) : null}
    </Row>
  )
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  icon,
  accessibilityLabel,
  style,
}: {
  title: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  disabled?: boolean
  loading?: boolean
  icon?: IconName
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
}) {
  const bg =
    variant === 'primary'
      ? colors.accent
      : variant === 'ghost'
        ? 'transparent'
        : variant === 'danger'
          ? colors.card
          : colors.cardAlt
  const fg = variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.red : colors.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        variant === 'danger' && { borderWidth: 1, borderColor: colors.border },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  )
}

/** Round icon-only button (36dp, 44dp touch area). */
export function IconButton({
  name,
  onPress,
  label,
  active,
  size = 36,
  disabled,
}: {
  name: IconName
  onPress: () => void
  label: string
  active?: boolean
  size?: number
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? colors.accent : colors.cardAlt,
        opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
      })}
    >
      <Icon name={name} size={Math.round(size * 0.5)} color={active ? colors.onAccent : colors.text} />
    </Pressable>
  )
}

export function Field(props: TextInputProps & { label?: string; right?: ReactNode; left?: ReactNode }) {
  const { label, style, right, left, ...rest } = props
  return (
    <View style={{ gap: 6 }}>
      {label ? <Label>{label}</Label> : null}
      <View style={styles.inputWrap}>
        {left}
        <TextInput style={[styles.input, style]} {...rest} />
        {right}
      </View>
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
      <Text numberOfLines={1} style={[styles.small, { fontWeight: '500', color: active ? colors.text : colors.muted }]}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Compact segmented control (chart ranges, sort order). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, on && { backgroundColor: colors.cardAlt }]}
          >
            <Text style={[styles.small, { fontWeight: '600', color: on ? colors.text : colors.muted }]}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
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

/**
 * One short line for a failure. Network and server failures never show raw text: they read
 * "Can't reach Teza8 right now. Retrying…" in a calm colour while the query retries.
 */
export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  const msg = friendlyError(error)
  const calm = isNetworkError(error)
  return <Text style={[styles.small, { color: calm ? colors.muted : colors.red }]}>{msg}</Text>
}

/** A clear error with a Retry button (wallet connect, price service). */
export function ErrorCard({
  title,
  message,
  onRetry,
  retryLabel = 'Retry',
  secondary,
}: {
  title: string
  message: string
  onRetry?: () => void
  retryLabel?: string
  secondary?: { label: string; onPress: () => void }
}) {
  return (
    <View style={styles.errorCard} accessibilityRole="alert">
      <Row style={{ justifyContent: 'flex-start', gap: space.sm }}>
        <Icon name="alert" size={18} color={colors.red} />
        <Text style={[styles.text, { fontWeight: '600', flex: 1 }]}>{title}</Text>
      </Row>
      <Text style={styles.muted}>{friendlyError(message)}</Text>
      {onRetry || secondary ? (
        <Row style={{ gap: space.sm }}>
          {onRetry ? <Button title={retryLabel} icon="refresh" onPress={onRetry} style={{ flex: 1 }} /> : null}
          {secondary ? (
            <Button title={secondary.label} variant="secondary" onPress={secondary.onPress} style={{ flex: 1 }} />
          ) : null}
        </Row>
      ) : null}
    </View>
  )
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { padding: space.lg, gap: space.md },
  display: { ...type.display, color: colors.text, fontVariant: ['tabular-nums'] },
  h1: { ...type.h1, color: colors.text },
  h2: { ...type.h2, color: colors.text },
  text: { ...type.body, color: colors.text },
  small: { ...type.small, color: colors.text },
  muted: { ...type.small, color: colors.muted },
  label: { ...type.label, color: colors.muted, textTransform: 'uppercase' },
  tabular: { fontVariant: ['tabular-nums'] },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  listCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: 13,
    minHeight: 56,
  },
  listIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  listDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 60 },
  button: {
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontFamily: fonts.semibold },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: space.md,
    gap: space.sm,
    minHeight: 48,
  },
  input: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 10 },
  // alignSelf/flexGrow keep chips pill-sized inside horizontal ScrollViews (which stretch children by default)
  chip: {
    alignSelf: 'center',
    flexGrow: 0,
    flexShrink: 0,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: radius.sm + 2,
    padding: 3,
    gap: 2,
    alignSelf: 'flex-start',
  },
  segment: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'center',
    paddingVertical: 3,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
  },
  pillText: { fontSize: 11, lineHeight: 14, fontFamily: fonts.semibold, letterSpacing: 0.2 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.cardAlt, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  attribution: { ...type.small, fontSize: 12, color: colors.faint, textDecorationLine: 'underline' },
  errorCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
    borderWidth: 1,
    borderColor: '#4A2326',
  },
})
