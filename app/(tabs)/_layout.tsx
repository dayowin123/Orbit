import { Tabs } from 'expo-router'
import { ColorValue } from 'react-native'
import { Icon, IconName } from '@/components/icon'
import { colors, fonts } from '@/constants/theme'

const icon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} size={22} color={color} />
  }

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Hide the tab bar while the keyboard is up so inputs (Ask) sit right above it.
        tabBarHideOnKeyboard: true,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, borderTopWidth: 0.5 },
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11 },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.faint,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="discover" options={{ title: 'Discover', tabBarIcon: icon('discover') }} />
      <Tabs.Screen name="circles" options={{ title: 'Circles', tabBarIcon: icon('circles') }} />
      <Tabs.Screen name="wallet" options={{ title: 'Wallet', tabBarIcon: icon('wallet') }} />
      <Tabs.Screen name="voice" options={{ title: 'Ask', tabBarIcon: icon('ask') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon('settings') }} />
    </Tabs>
  )
}
