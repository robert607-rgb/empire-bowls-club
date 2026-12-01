import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMemberHome } from '../lib/member-home-data.ts';

for (const playing of [true, false]) {
  test(`member home loads only the sections permitted for ${playing ? 'playing' : 'social'} members`, async () => {
    const seen = [];
    const fetcher = async url => {
      seen.push(url);
      const values = {
        'members': { members: [{ name: 'Fictional' }] },
        'members?view=players': { members: [{ id: 1, name: 'Fictional' }] },
        'uploads': { files: [] },
        'team-sheets': { sheets: [{ id: 2 }] },
        'member-home': { member: { name: 'Fictional' }, alerts: [], playing },
      };
      return Response.json(values[url.split('/').at(-1)]);
    };
    const data = await loadMemberHome({}, fetcher);
    assert.equal(seen.length, playing ? 5 : 3);
    assert.ok(seen[0].endsWith('/member-home'));
    assert.ok(!seen.some(path => path.includes('bookings')));
    assert.equal(data.playing, playing);
    assert.equal(data.members[0].name, 'Fictional');
    assert.deepEqual(data.sheets, playing ? [{ id: 2 }] : []);
    assert.deepEqual(data.playerMembers, playing ? [{ id: 1, name: 'Fictional' }] : []);
  });
}

test('member home reports unsuccessful data requests', async () => {
  await assert.rejects(() => loadMemberHome({}, async () => new Response('', { status: 403 })), /Member data request failed/);
});
