import { playingMembership, type MembershipType } from "./empire-membership";

export type MemberHandover = { name: string; email: string; loginCode: string; membershipType: MembershipType };

const clubUrl = "https://empirebowlsclub.co.uk/";

export function memberHandover(member: MemberHandover) {
  const firstName = member.name.trim().split(/\s+/)[0];
  if (!firstName || member.membershipType === "RIP" || !/^\d{4}$/.test(member.loginCode)) return null;
  const subject = "Your Empire Bowls Club Members Zone login details";
  const body = [
    `Hello ${firstName},`,
    "",
    "Welcome to Empire Bowls Club.",
    "",
    `Go to ${clubUrl} and choose Member Zone, then Member login.`,
    `First name: ${firstName}`,
    `Four-digit member code: ${member.loginCode}`,
    "",
    "In the Members Zone you can read club documents and updates and find contact details in the member directory.",
    ...(playingMembership(member.membershipType) ? ["You can also book a rink, enter club competitions, sign up for matches, mark your unavailability and view team sheets."] : []),
    "",
    "Please keep your code private. Contact the club secretary if you need help signing in.",
  ].join("\n");
  const email = member.email.trim();
  const address = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email) ? email : "";
  const mailto = address ? `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  return { body, mailto };
}
