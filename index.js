// Teza8
import './polyfill'
import { registerWidgetTaskHandler } from 'react-native-android-widget'
import { widgetTaskHandler } from './widget/task-handler'
import './services/background'

registerWidgetTaskHandler(widgetTaskHandler)

// expo-router must be imported last
import 'expo-router/entry'
