const skip = <path d="M1.4 6.15C1.4 5.24 2 4.94 2.78 5.38L9.94 9.44V6.15C9.94 5.24 10.54 4.94 11.32 5.38L18.07 9.21C18.96 9.72 18.96 10.28 18.07 10.79L11.32 14.62C10.54 15.06 9.94 14.76 9.94 13.85V10.56L2.78 14.62C2 15.06 1.4 14.76 1.4 13.85Z" />

const quote = <path d="M8.6 8a.97 .97 0 0 0 -.08 1.94c-.03 .4-.22 .72-.51 1.01.94-.18 1.59-1.04 1.59-1.95 0-.57-.42-1-1-1Z" />

const glyphs = {
  previous: <g transform="translate(20 0) scale(-1 1)">{skip}</g>,
  next: skip,
  pause: <>
    <rect x="5.2" y="3.4" width="3.85" height="13.2" rx=".95" />
    <rect x="10.95" y="3.4" width="3.85" height="13.2" rx=".95" />
  </>,
  play: <path d="M5.35 4.8C5.35 3.49 6.21 3.04 7.34 3.7L16.18 8.83C17.37 9.52 17.37 10.48 16.18 11.17L7.34 16.3C6.21 16.96 5.35 16.51 5.35 15.2Z" />,
  lyrics: <>
    <path fill="none" stroke="currentColor" strokeWidth="1.08" strokeLinejoin="round" d="M7.6 13.05H7.4C5.95 13.05 5.1 12.2 5.1 10.75V7.6C5.1 6.15 5.95 5.3 7.4 5.3H12.6C14.05 5.3 14.9 6.15 14.9 7.6V10.75C14.9 12.2 14.05 13.05 12.6 13.05H10.1L7.6 15.1Z" />
    {quote}<g transform="translate(2.8 0)">{quote}</g>
  </>,
  more: <>
    <circle cx="5.3" cy="10.4" r="1.1" />
    <circle cx="10" cy="10.4" r="1.1" />
    <circle cx="14.7" cy="10.4" r="1.1" />
  </>,
}

export default function LyricControlIcon({ name }: { name: keyof typeof glyphs }) {
  return <svg viewBox="0 0 20 20" width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false">{glyphs[name]}</svg>
}
