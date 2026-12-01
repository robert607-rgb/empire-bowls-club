export async function loadMemberHome(headers: HeadersInit, request: typeof fetch = fetch) {
  const read = async (path: string) => {
    const response = await request(`/api/empire/${path}`, { headers, cache: "no-store" });
    if (!response.ok) throw new Error("Member data request failed");
    return response.json();
  };

  const home = await read("member-home");
  const playing = home.playing !== false;
  const [directory, files, teams, players] = await Promise.all([
    read("members"),
    read("uploads"),
    playing ? read("team-sheets") : { sheets: [] },
    playing ? read("members?view=players") : { members: [] },
  ]);
  return {
    members: directory.members ?? [],
    files: files.files ?? [],
    sheets: teams.sheets ?? [],
    playerMembers: players.members ?? [],
    member: home.member,
    alerts: home.alerts ?? [],
    playing,
  };
}
