/** "Lead over 2nd" -> "LEAD OVER 2ND": the site's label style. */
export const tag = (text: string): string => text.trim().toUpperCase().replace(/\s+/g, " ");
