import { describe, it, expect } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import Session from './Session';
import SessionId from '../value-objects/SessionId';
import TitleId from '../value-objects/TitleId';
import Xuid from '../value-objects/Xuid';
import IpAddress from '../value-objects/IpAddress';
import MacAddress from '../value-objects/MacAddress';
import SessionFlags from '../value-objects/SessionFlags';
import { XOnlineNatType } from '../value-objects/NatCompatibility';

function makeSession(
  publicSlotsCount = 2,
  privateSlotsCount = 1,
  xlast_src = '',
): Session {
  return Session.create({
    id: new SessionId('8000000000000001'),
    titleId: new TitleId('4D5307E6'),
    xuid: new Xuid('0009000000000001'),
    title: 'Test Title',
    mediaId: '00000000',
    version: '1.0',
    flags: new SessionFlags(0x01 | 0x04 | 0x20),
    hostAddress: new IpAddress('203.0.113.10'),
    macAddress: new MacAddress('001122334455'),
    publicSlotsCount,
    privateSlotsCount,
    port: 36000,
    xlast_src,
    natType: XOnlineNatType.OPEN,
  });
}

describe('Session aggregate slot accounting', () => {
  it('enforces public and private slot capacity without partial mutation', () => {
    const session = makeSession(2, 1);

    const members = new Map<Xuid, boolean>([
      [new Xuid('0009000000000010'), false],
      [new Xuid('0009000000000011'), false],
      [new Xuid('0009000000000012'), false],
    ]);

    expect(() => session.join({ members })).toThrow(ConflictException);
    expect(session.players.size).toBe(0);
    expect(session.availablePublicSlots).toBe(2);

    const privOverflow = new Map<Xuid, boolean>([
      [new Xuid('0009000000000020'), true],
      [new Xuid('0009000000000021'), true],
    ]);
    expect(() => session.join({ members: privOverflow })).toThrow(
      ConflictException,
    );
    expect(session.players.size).toBe(0);
    expect(session.availablePrivateSlots).toBe(1);
  });

  it('deduplicates XUIDs within a single join and across repeated joins', () => {
    const session = makeSession(2, 1);

    // Same XUID twice in one request (distinct Xuid object references)
    const dupBatch = new Map<Xuid, boolean>([
      [new Xuid('0009000000000010'), false],
      [new Xuid('0009000000000010'), false],
    ]);
    session.join({ members: dupBatch });
    expect(session.players.size).toBe(1);
    expect(session.availablePublicSlots).toBe(1);

    // Joining the same XUID again is idempotent and does not consume a second slot
    session.join({
      members: new Map([[new Xuid('0009000000000010'), false]]),
    });
    expect(session.players.size).toBe(1);
    expect(session.availablePublicSlots).toBe(1);

    // One remaining public slot can still be filled by a second player
    session.join({
      members: new Map([[new Xuid('0009000000000011'), false]]),
    });
    expect(session.availablePublicSlots).toBe(0);

    // Third distinct player is refused
    expect(() =>
      session.join({
        members: new Map([[new Xuid('0009000000000012'), false]]),
      }),
    ).toThrow(ConflictException);
  });

  it('restores the correct public or private slot on leave and ignores absent players', () => {
    const session = makeSession(2, 1);
    const pubPlayer = new Xuid('0009000000000010');
    const privPlayer = new Xuid('0009000000000020');
    const absentPlayer = new Xuid('0009000000000099');

    session.join({
      members: new Map([
        [pubPlayer, false],
        [privPlayer, true],
      ]),
    });
    expect(session.availablePublicSlots).toBe(1);
    expect(session.availablePrivateSlots).toBe(0);

    // Leaving a private-slot player must restore private slot, NOT public slot!
    session.leave({ xuids: [privPlayer] });
    expect(session.players.has(privPlayer.value)).toBe(false);
    expect(session.availablePrivateSlots).toBe(1);
    expect(session.availablePublicSlots).toBe(1);

    // Leaving an absent player must not inflate slots
    session.leave({ xuids: [absentPlayer] });
    expect(session.availablePublicSlots).toBe(1);
    expect(session.availablePrivateSlots).toBe(1);

    // Leaving the public-slot player restores the public slot
    session.leave({ xuids: [pubPlayer] });
    expect(session.players.size).toBe(0);
    expect(session.availablePublicSlots).toBe(2);
    expect(session.availablePrivateSlots).toBe(1);
  });

  it('handles corrupt compressed xlast_src safely without throwing', () => {
    const session = makeSession(2, 0, 'not-valid-gzip-base64!!!');
    expect(session.GetXLastSource()).toBeUndefined();
  });
});
