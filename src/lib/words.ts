const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

/** Small counts as words ("seven summers"); larger ones stay numerals. */
export function countWord(n: number, { capital = false } = {}) {
  const word = WORDS[n] ?? String(n)
  return capital ? word[0].toUpperCase() + word.slice(1) : word
}
