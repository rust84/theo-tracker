const USER_NAMES: Record<string, string> = {
  '7e7f1d6f-bbe9-466e-b1b1-7b4c4c68a78a': 'Annie',
  '04de887d-8cc1-4971-a2b8-b872762bc4ab': 'Russell',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function displayName(author: string): string {
  return USER_NAMES[author] ?? author
}

export function formatAuditTimestamp(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value

  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
