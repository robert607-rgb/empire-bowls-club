import { activeMemberSql, recoveryReasons, type RecoveryReason } from "../../../../lib/empire-membership";
import { apiError, getEmpireDatabase, getEmpireSession, readJson, recoverEmpireMemberCode, sameOrigin } from "../_server";

const headers = { "cache-control": "private, no-store", vary: "Cookie" };

async function mayRecover(request: Request) {
  const session = await getEmpireSession(request);
  return session?.access === "admin" && session.member_id === null;
}

function forbidden() {
  return Response.json({ error: "Credential recovery requires the main administrator." }, { status: 403, headers });
}

export async function GET(request: Request) {
  try {
    if (!(await mayRecover(request))) return forbidden();
    const db = await getEmpireDatabase();
    const result = await db.prepare(`SELECT m.id, m.name FROM empire_members m
      WHERE ${activeMemberSql("m")} ORDER BY m.name COLLATE NOCASE`).all();
    return Response.json({ members: result.results ?? [] }, { headers });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!(await mayRecover(request)) || !sameOrigin(request)) return forbidden();
    const input = await readJson(request);
    const id = Number(input.memberId);
    if (!Number.isSafeInteger(id) || id < 1 || typeof input.reason !== "string" || !Object.hasOwn(recoveryReasons, input.reason) || input.confirm !== true) {
      return Response.json({ error: "Select a member, choose a recovery reason and confirm replacement." }, { status: 400, headers });
    }
    const loginCode = await recoverEmpireMemberCode(await getEmpireDatabase(), id, input.reason as RecoveryReason);
    if (!loginCode) return Response.json({ error: "The credential could not be recovered for that reason. Check the current member record." }, { status: 409, headers });
    return Response.json({ loginCode }, { headers });
  } catch (error) {
    return apiError(error);
  }
}
