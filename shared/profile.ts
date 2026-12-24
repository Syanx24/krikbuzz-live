// The avatar ID is public. Cricket preferences stay on authenticated account endpoints.
export const ageRanges = ['Under 18', '18–24', '25–34', '35–44', '45–54', '55+'] as const
export const avatarIds = [
  'cap',
  'buns',
  'glasses',
  'band',
  'beard',
  'ponytail',
  'shades',
  'curls',
] as const
export type AvatarId = (typeof avatarIds)[number]
export function isAvatar(value: unknown): value is AvatarId {
  return avatarIds.some((id) => id === value)
}
export type Preferences = {
  avatar?: AvatarId
  country?: string
  team?: string
  league?: string
  leagueTeam?: string
  ageRange?: string
}

export const deletedMessage = 'This user deleted this message.'
export const deletedAccount = 'Deleted account'
