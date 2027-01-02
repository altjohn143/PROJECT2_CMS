export type Rule = { from: string; to: string };
export type Dictionary = { version: number; rules: Rule[] };
export const defaults = `colour=color
colours=colors
organisation=organization
organisations=organizations
centre=center
centres=centers
labour=labor
cheque=check
programme=program
defence=defense
globalisation=globalization
globalise=globalize
globalised=globalized
centralise=centralize
centralised=centralized
decentralise=decentralize
canalise=canalize
trade union=labor union
trade unions=labor unions
goods train=freight train
behaviour=behavior
favour=favor
neighbour=neighbor
travelling=traveling
theatre=theater
metre=meter
kilometre=kilometer
analyse=analyze
recognise=recognize
licence=license`;

export function parseRules(input: string): Rule[] {
  const rules: Rule[] = [];
  const seen = new Set<string>();
  for (const [index, line] of input.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const parts = line.split("=").map(s => s.trim());
    const [from, to] = parts;
    if (parts.length !== 2 || parts.some(s => !s || s.length > 100 || /[\p{Cc}<>]/u.test(s)) ||
        !/^[\p{L}\p{N}]/u.test(from) || from === to)
      throw Error(`Line ${index + 1} needs two different terms, each up to 100 characters, like colour = color. Start with a letter or number.`);
    if (seen.has(from.toLowerCase())) throw Error(`Duplicate rule for “${from}” on line ${index + 1}.`);
    seen.add(from.toLowerCase());
    rules.push({from, to});
    if (rules.length > 5000) throw Error("The dictionary supports up to 5,000 rules.");
  }
  return rules;
}

// Literal prefix lookup keeps imported rules out of regular expressions.
export function scanner(rules: Rule[]) {
  const lookup = new Map(rules.map(r => [r.from.toLowerCase(), r]));
  const max = rules.reduce((n, r) => Math.max(n, r.from.length), 0);
  return (text: string) => {
    const hits: (Rule & {start: number})[] = [];
    const word = /[\p{L}\p{N}\p{M}_]/u;
    const tokens = /(?:https?:\/\/|www\.)\S+|[^\s@]{1,254}@[^\s@]+|[\p{L}\p{N}]+/giu;
    let end = 0;
    for (const token of text.matchAll(tokens)) {
      const start = token.index;
      if (start < end || word.test(text[start-1] || "") || /@|^https?:\/\/|^www\./i.test(token[0])) continue;
      for (let len = Math.min(max, text.length-start); len >= token[0].length; len--) {
        if (word.test(text[start+len] || "")) continue;
        const from = text.slice(start, start+len);
        const rule = lookup.get(from.toLowerCase());
        if (!rule) continue;
        let to = rule.to;
        if (rule.from === rule.from.toLowerCase() && to === to.toLowerCase()) {
          if (from === from.toUpperCase()) to = to.toUpperCase();
          else if (from[0] !== from[0].toLowerCase()) to = to[0].toUpperCase() + to.slice(1);
        }
        if (from !== to) hits.push({from, to, start});
        end = start+len;
        break;
      }
    }
    return hits;
  };
}
