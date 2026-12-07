/** NFKC, collapsed whitespace, and removed Hebrew cantillation/niqqud. */
export function displayName(raw: string): string {
  return raw.normalize('NFKC').replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '').trim().replace(/\s+/g, ' ');
}
export const normalizeName = (raw: string): string => displayName(raw).toLowerCase();
// Same HE/EN folded-fragment approach as BEP; authored locally, no dependency.
const blocked = ['fuck','shit','bitch','cunt','nigger','nigga','faggot','retard','slut','whore','asshole','porn','hitler','nazi',
  'זין','זונה','שרמוטה','מניאק','מנייאק','חרא','כוסאמק','כוסעמק','בנזונה','מזדיין','נאצי','היטלר'];
export function nicknameError(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 80) return 'Use 3-16 letters or digits.';
  const name = displayName(raw);
  if (name.length < 3 || name.length > 16) return 'Use 3-16 characters.';
  if (!/^[A-Za-z0-9\u05D0-\u05EA _-]+$/.test(name)) return 'Use English or Hebrew letters, digits, spaces, _ or -.';
  const folded = name.toLowerCase().replace(/[ _-]/g, '');
  return blocked.some(word => folded.includes(word)) ? "That name isn't allowed." : null;
}
