/** Calendar dates as the Studio shows them. A YYYY-MM-DD key is read as that calendar day, whatever the time zone. */
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** "Wed, Nov 4" for a YYYY-MM-DD key, read as a calendar date. */
export const shortDate = (key: string) => weekday.format(new Date(`${key}T12:00:00Z`));
export const fullDate = (key: string) => longDay.format(new Date(`${key}T12:00:00Z`));
