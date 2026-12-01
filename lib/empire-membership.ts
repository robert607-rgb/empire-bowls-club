export const membershipTypes = ["Full member", "Junior member", "Social member", "RIP"] as const;

export type MembershipType = (typeof membershipTypes)[number];

export function normalizeMembershipType(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return membershipTypes.find((type) => type.toLowerCase() === normalized);
}

export function playingMembership(type: unknown) {
  const membership = normalizeMembershipType(type);
  return membership === "Full member" || membership === "Junior member";
}

export function activeMemberSql(alias: string) {
  return `upper(trim(${alias}.membership_type)) <> 'RIP'
    AND NOT EXISTS (SELECT 1 FROM empire_inactive_members inactive WHERE inactive.member_id = ${alias}.id)
    AND EXISTS (SELECT 1 FROM empire_member_credentials credential WHERE credential.member_id = ${alias}.id)`;
}

export function playingMemberSql(alias: string) {
  return `lower(trim(${alias}.membership_type)) IN ('full member', 'junior member') AND ${activeMemberSql(alias)}`;
}

export const playerDirectorySections = ["bookings", "competitions", "team-sheets"] as const;

export const recoveryReasons = {
  lost: "Member has reported their passcode lost",
  unavailable: "Current passcode cannot be retrieved for handover",
} as const;

export type RecoveryReason = keyof typeof recoveryReasons;
