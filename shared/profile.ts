// Only the fan and their authenticated account endpoints see this data.
export const ageRanges = ['Under 18', '18–24', '25–34', '35–44', '45–54', '55+'] as const
export type Preferences = {
  country?: string
  team?: string
  league?: string
  leagueTeam?: string
  ageRange?: string
}

export const deletedMessage = 'This user deleted this message.'
export const deletedAccount = 'Deleted account'
