import { Converter } from 'opencc-js/t2cn'
const convert = Converter({ from: 'tw', to: 'cn' })
export const simplify = value => convert(String(value || ''))
