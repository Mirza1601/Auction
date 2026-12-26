export const minimumMatches = 8

// Owner-approved player IDs survive display name and alias changes.
const exceptions = new Set([
  'sheet_ae23344c-ce32-4bd3-95ef-fbf080c0cc74', // Ali
  'sheet_189ddabd-71e8-40cc-85b0-be973c3587d5', // Junaid
])

export const eligible = (id, matches) =>
  matches >= minimumMatches || (matches > 0 && exceptions.has(id))

export const experience = (matches) => 0.8 + 0.2 * Math.min(matches / 30, 1)
