export const Colors = {
  // Brand purple - neutral/info embed color
  Primary: 0x7b3fa0,

  // Logo gold - pending/processing embeds, Prime score tier
  Pending: 0xc9a84c,

  // Teal-green - success embeds, Standard score tier
  Success: 0x27ae60,

  // Gold-amber - warning embeds, Fair score tier
  Warning: 0xe6a817,

  // Red - error embeds, Subprime score tier
  Error: 0xc0392b,

  // Bright gold - Perfect score (850) only, not used in embeds
  ScorePerfect: 0xffd700,
} as const;

export function toHex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
