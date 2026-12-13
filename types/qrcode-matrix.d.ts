// Teza8
/** The QR matrix helper bundled with react-native-qrcode-svg (plain JS, uses the `qrcode` package). */
declare module 'react-native-qrcode-svg/src/genMatrix' {
  const genMatrix: (value: string, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H') => number[][]
  export default genMatrix
}
