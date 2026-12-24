// This inexpensive first pass also runs when the provider is unavailable.
// Ask separately restricts the entire question to a supported cricket scope.
export function abusive(text: string) {
  const clean = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cf}\p{Mn}]/gu, '')
    .replace(/[013@$]/g, (c) => ({ '0': 'o', '1': 'i', '3': 'e', '@': 'a', $: 's' })[c]!)
  const insults =
    /\b(f+u+c+k\w*|f\*+[c]?k\w*|fck\w*|fcku|fcuk|fcu?k?u|sh[i*]t\w*|bullshit|assholes?|bitch\w*|bastards?|idiots?|morons?|stupid|losers?|dumbass|cunts?|dickheads?|chutiy\w*|bh?ehe?nchod|bhenchod|madarchod|harami|kys|kill yourself|i hate you|you suck|go die|i will kill you|son of a bitch)\b/i
  return (
    insults.test(clean) ||
    /(?:चूतिय|मादरचोद|बहनचोद)/u.test(clean) ||
    /(?:fuck|bitch|asshole|madarchod|bhenchod|chutiya|killyourself)/.test(
      clean.replace(/[\W_]+/g, ''),
    ) ||
    /\bs[\W_]*h[\W_]*i[\W_]*t\b/.test(clean)
  )
}
