import { builder, type IpadicFeatures, type Tokenizer } from '@sglkc/kuromoji'
import { romanize } from 'es-hangul'
import { pinyin } from 'pinyin-pro'
import { toRomaji } from 'wanakana'
import type { RomanizationInput, RomanizationRequest, RomanizationResult } from './lyricRomanization'

let japanese: Promise<Tokenizer<IpadicFeatures>> | undefined
function getJapanese() {
  return japanese ??= new Promise<Tokenizer<IpadicFeatures>>((resolve, reject) => {
    builder({ dicPath: '/lyric-dictionary' }).build((error, tokenizer) => error ? reject(error) : resolve(tokenizer))
  }).catch(error => { japanese = undefined; throw error })
}

function japaneseReading(text: string, tokenizer?: Tokenizer<IpadicFeatures>) {
  if (!tokenizer) return toRomaji(text)
  return tokenizer.tokenize(text).map(token => {
    const { pos, pos_detail_1, surface_form: surface, pronunciation, reading } = token
    if (!/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(surface)) return surface
    const sound = toRomaji(pronunciation || reading || surface)
    // Keep inflections with their verb, and separate particles and words.
    return pos === '助動詞' || pos_detail_1 === '接尾' ? sound : ` ${sound}`
  }).join('')
}

const mandarinReading = (text: string) => pinyin(text, { nonZh: 'consecutive', traditional: true })

type JyutpingList = typeof import('to-jyutping').getJyutpingList
function cantoneseReading(text: string, getJyutpingList: JyutpingList) {
  let result = ''
  let previousSyllable = false
  for (const [character, syllable] of getJyutpingList(text)) {
    if ((syllable && /[\p{L}\p{N}]$/u.test(result)) || (previousSyllable && /[\p{L}\p{N}]/u.test(character))) result += ' '
    result += syllable || character
    previousSyllable = !!syllable
  }
  return result
}

function readingFor({ text, language }: RomanizationInput, tokenizer?: Tokenizer<IpadicFeatures>, getJyutpingList?: JyutpingList) {
  const converters = {
    ja: () => japaneseReading(text, tokenizer),
    ko: () => romanize(text),
    zh: () => mandarinReading(text),
    yue: () => getJyutpingList ? cantoneseReading(text, getJyutpingList) : '',
  }
  const reading = converters[language]().replace(/\s+([,.!?;:，。！？；：、])/g, '$1').replace(/\s+/g, ' ').trim()
  return reading !== text.trim() && /\p{Script=Latin}/u.test(reading) ? reading : ''
}

self.addEventListener('message', async ({ data }: MessageEvent<RomanizationRequest>) => {
  const { id, inputs } = data
  const [tokenizer, jyutping] = await Promise.all([
    inputs.some(input => input?.language === 'ja') ? getJapanese().catch(() => undefined) : undefined,
    inputs.some(input => input?.language === 'yue') ? import('to-jyutping').catch(() => undefined) : undefined,
  ])
  const readings = inputs.map(input => input ? readingFor(input, tokenizer, jyutping?.getJyutpingList) : '')
  self.postMessage({ id, readings } satisfies RomanizationResult)
})
