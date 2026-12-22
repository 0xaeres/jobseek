// Turns the plain text of a posting into blocks. Every string is rendered as a text node.
const mark = /^(?:[-*•·●▪◦–]|\d{1,2}[.)])\s+/
const known = /^(?:about|the role|the team|role|who (?:you|we)|what (?:you|we)|why |how (?:you|we)|key |your |our |you(?:'|’)?(?:ll| will| have| are| bring)|responsibilit|requirement|qualification|minimum|preferred|basic|must[- ]have|nice[- ]to|good to have|bonus|benefits|perks|compensation|location|skills|experience|in this role|the impact|you should apply|equal)/i
const lists = /responsib|require|qualif|skills|you(?:'|’)?(?:ll| will| have| are| bring)|look(?:ing)? for|nice[- ]to|good to have|must[- ]have|bonus|benefits|perks|offer|impact|apply if|what .*do\b/i

// Postings shout their headings; sentence case keeps names of one word readable enough.
function calm(text) {
  if (text !== text.toUpperCase() || !/[A-Z]{4}/.test(text)) return text
  const lower = text.toLowerCase().replace(/\b(?:ai|ml|india|us|uk)\b/g, w => w.length < 3 ? w.toUpperCase() : 'India')
  return (lower[0].toUpperCase() + lower.slice(1)).replace(/^(About )(?!the\b|you\b|us\b|this\b)(\w)/, (_, about, letter) => about + letter.toUpperCase())
}

export function blocks(description = '') {
  const result = []
  let listing = false, previousBlank = true
  const lines = description.split('\n').map(s => s.trim())
  lines.forEach((line, i) => {
    if (!line) { previousBlank = true; return }
    const last = result.at(-1)
    const short = line.length <= 80 && !/[.!,;]$/.test(line) && !mark.test(line)
    const shouting = line === line.toUpperCase() && /[A-Z]{4}/.test(line)
    const next = lines.slice(i + 1).find(Boolean)
    const titled = !listing && /^[A-Z]/.test(line) && line.split(/\s+/).length <= 5 && next?.length > line.length
    if (short && next && (line.endsWith(':') || shouting || known.test(line) && line.split(/\s+/).length <= 8 || titled)) {
      const text = calm(line.replace(/\s*:$/, ''))
      result.push({ type: 'heading', text })
      listing = lists.test(text)
    } else if (mark.test(line) || (listing && line.length <= 320 && !(previousBlank && last?.type === 'list'))) {
      const item = line.replace(mark, '')
      if (last?.type === 'list') last.items.push(item)
      else result.push({ type: 'list', items: [item] })
    } else result.push({ type: 'text', text: line })
    previousBlank = false
  })
  // One unmarked line under a heading is a sentence, not a list.
  return result.map(block => block.items?.length === 1 ? { type: 'text', text: block.items[0] } : block)
}
