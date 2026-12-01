/** Persisted permission keys stay stable; labels are shared by grants and tabs. */
export const ADMIN_SECTIONS = [
 ["members", "Members"],
 ["competitions", "Competitions"],
 ["fixtures", "Fixtures"],
 ["team-sheets", "Team Sheets"],
 ["bookings", "Bookings"],
 ["player-signups", "Sign Up"],
 ["news", "News"],
 ["gallery", "Gallery"],
 ["documents", "Documents"],
 ["sponsors", "Sponsors"],
 ["notices", "Notices"],
 ["committee", "Committee/Officers"],
 ["champions", "Club champions"],
] as const;
export type AdminSection=typeof ADMIN_SECTIONS[number][0];
export const ADMIN_SECTION_LABELS = Object.fromEntries(ADMIN_SECTIONS) as Record<AdminSection,string>;
