// Adapted from Cricsheet match 1298150 (23 October 2022), ODC-By 1.0.
// https://cricsheet.org/downloads/ · https://opendatacommons.org/licenses/by/1-0/
// Each row contains the bowler and the deliveries, including every extra.
// Keep the unplayed script on the server. Totals and strike are computed at runtime.
import type { Outcome, Dismissal } from '../shared/cricket.ts'

type Over = [string, (Outcome | Dismissal)[]]
const overs: Over[] = [
  // Pakistan
  ['Bhuvneshwar Kumar', [0, 0, 0, 0, 0, 'Wd', 0]],
  ['Arshdeep Singh', ['lbw', 0, 0, 0, 1, 4]],
  ['Bhuvneshwar Kumar', ['Wd', 0, 0, 2, 0, 1, 0]],
  ['Arshdeep Singh', [4, 1, 0, 0, 0, 'caught']],
  ['Bhuvneshwar Kumar', [0, 3, 2, 0, 4, 0]],
  ['Mohammed Shami', [0, 0, 4, 3, 0, 1]],
  ['Hardik Pandya', [0, 3, 0, 1, 1, 4]],
  ['Mohammed Shami', ['Wd', 0, 'Lb', 1, 0, 0, 0]],
  ['Ravichandran Ashwin', ['Lb', 0, 1, 2, 1, 1]],
  ['Hardik Pandya', [2, 1, 1, 4, 1, 'Lb']],
  ['Ravichandran Ashwin', [1, 0, 2, 0, 6, 1]],
  ['Axar Patel', [6, 0, 6, 6, 0, 3]],
  ['Mohammed Shami', [0, 'lbw', 0, 4, 0, 1]],
  ['Hardik Pandya', [0, 'caught', 0, 2, 0, 'caught']],
  ['Ravichandran Ashwin', [1, 'Wd', 0, 1, 2, 2, 1]],
  ['Hardik Pandya', [1, 4, 0, 4, 'caught', 1]],
  ['Arshdeep Singh', [1, 2, 1, 'caught', 2, 'Wd', 2]],
  ['Mohammed Shami', [0, 4, 4, 0, 1, 1]],
  ['Arshdeep Singh', [1, 1, 6, 4, 'Lb', 1]],
  ['Bhuvneshwar Kumar', ['Wd', 1, 'caught and bowled', 6, 0, 0, '2B']],

  // India
  ['Shaheen Shah Afridi', [0, 1, 1, 1, 0, 2]],
  ['Naseem Shah', [0, 0, 2, 0, 'bowled', 0]],
  ['Shaheen Shah Afridi', [0, 1, 0, 2, 0, 0]],
  ['Haris Rauf', [0, 'caught', 4, 3, 0, 0]],
  ['Naseem Shah', [0, 0, 3, 1, 0, 1]],
  ['Haris Rauf', [0, 4, 'caught', 2, 'Lb', 2]],
  ['Shadab Khan', ['run out', 0, 1, 0, 1, 0]],
  ['Mohammad Nawaz', [1, 0, 1, 1, 1, 1]],
  ['Shadab Khan', [1, 1, 0, 0, 0, 1]],
  ['Mohammad Nawaz', [0, 1, 2, 0, 0, 1]],
  ['Shadab Khan', [0, 4, 1, 1, 1, 2]],
  ['Mohammad Nawaz', [6, 1, 0, 6, 1, 6]],
  ['Shaheen Shah Afridi', [1, 2, 1, 4, 1, 0]],
  ['Shadab Khan', [4, 1, 0, 1, 0, 1]],
  ['Naseem Shah', [2, 1, 1, 4, 1, 1]],
  ['Haris Rauf', [0, 1, 0, 1, '3Wd', 0, 1]],
  ['Naseem Shah', [1, 2, 0, 1, 0, 2]],
  ['Shaheen Shah Afridi', [4, 'Wd', 2, 4, 1, 1, 4]],
  ['Haris Rauf', [1, 1, 0, 1, 6, 6]],
  ['Mohammad Nawaz', ['caught', 1, 2, 'Nb6', 'Wd', '3B', 'stumped', 'Wd', 1]],
]
export const replay = overs.flatMap(([bowler, deliveries]) =>
  deliveries.map((event) => ({ bowler, event })),
)
