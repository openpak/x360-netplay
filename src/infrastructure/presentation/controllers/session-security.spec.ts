import { describe, it, expect, jest } from '@jest/globals';
import { ConsoleLogger, ForbiddenException } from '@nestjs/common';
import { gzipSync } from 'zlib';
import { XNetController } from './xnet.controller';
import { SessionController } from './session.controller';
import Session from 'src/domain/aggregates/Session';
import Player from 'src/domain/aggregates/Player';
import SessionId from 'src/domain/value-objects/SessionId';
import TitleId from 'src/domain/value-objects/TitleId';
import Xuid from 'src/domain/value-objects/Xuid';
import IpAddress from 'src/domain/value-objects/IpAddress';
import MacAddress from 'src/domain/value-objects/MacAddress';
import SessionFlags, { Flags } from 'src/domain/value-objects/SessionFlags';
import Gamertag from 'src/domain/value-objects/Gamertag';
import Property, { XContext } from 'src/domain/value-objects/Property';
import { XOnlineNatType } from 'src/domain/value-objects/NatCompatibility';
import { DeleteSessionsCommand } from 'src/application/commands/DeleteSessionCommand';
import { ProcessClientAddressCommand } from 'src/application/commands/ProcessClientAddressCommand';
import { GetSessionQuery } from 'src/application/queries/GetSessionQuery';
import { GetPlayerQuery } from 'src/application/queries/GetPlayerQuery';
import { FindPlayerQuery } from 'src/application/queries/FindPlayerQuery';
import SessionRepository from 'src/infrastructure/persistence/repositories/SessionRepository';
import SessionDomainMapper from 'src/infrastructure/persistence/mappers/SessionDomainMapper';
import SessionPersistenceMapper from 'src/infrastructure/persistence/mappers/SessionPersistenceMapper';
import SessionPresentationMapper from '../mappers/SessionPresentationMapper';
import SessionDetailsPresentationMapper from '../mappers/SessionDetailsPresentationMapper';

const HOST_IP = '203.0.113.10';
const ATTACKER_IP = '198.51.100.99';
const MEMBER_IP = '198.51.100.42';
const HOST_XUID = '0009000000000001';
const MEMBER_XUID = '0009000000000002';
const ATTACKER_XUID = '0009000000000099';
const TITLE_ID = '4D5307E6';
const SESSION_ID = '8000000000000001';

function makePlayer(xuid: string, ip: string): Player {
  return Player.create({
    xuid: new Xuid(xuid),
    machineId: new Xuid(xuid),
    hostAddress: new IpAddress(ip),
    macAddress: new MacAddress('001122334455'),
    gamertag: new Gamertag('Tester'),
    settings: new Map(),
  });
}

function makeSession(overrides: {
  hostIp?: string;
  xuid?: string;
  natType?: XOnlineNatType;
  localAddress?: string;
  xlast_src?: string;
  deleted?: boolean;
} = {}): Session {
  const s = Session.create({
    id: new SessionId(SESSION_ID),
    titleId: new TitleId(TITLE_ID),
    xuid: new Xuid(overrides.xuid ?? HOST_XUID),
    title: 'Test Game',
    mediaId: '00000000',
    version: '1.0',
    flags: new SessionFlags(Flags.HOST | Flags.MATCHMAKING | Flags.PEER_NETWORK),
    hostAddress: new IpAddress(overrides.hostIp ?? HOST_IP),
    macAddress: new MacAddress('001122334455'),
    publicSlotsCount: 4,
    privateSlotsCount: 2,
    port: 36000,
    xlast_src: overrides.xlast_src ?? '',
    natType: overrides.natType ?? XOnlineNatType.OPEN,
    localAddress: overrides.localAddress,
  });
  if (overrides.deleted) {
    s.delete();
  }
  return s;
}

function encodeXLast(xml: string): string {
  return gzipSync(Buffer.from(xml, 'utf16le')).toString('base64');
}

describe('XNetController DeleteSessions ownership', () => {
  it('deletes only sessions matching the observed caller IP (no hostAddress override)', async () => {
    const logger = new ConsoleLogger('test');
    const executed: any[] = [];
    const commandBus: any = {
      execute: jest.fn(async (cmd: any) => {
        executed.push(cmd);
        if (cmd instanceof ProcessClientAddressCommand) {
          return cmd.ip.replace(/^::ffff:/, '');
        }
        return undefined;
      }),
    };
    const queryBus: any = {
      execute: jest.fn(async () => undefined),
    };

    const controller = new XNetController(logger, queryBus, commandBus);
    await controller.deleteAllSessions(`::ffff:${HOST_IP}`, undefined);

    const deleteCmd = executed.find((c) => c instanceof DeleteSessionsCommand);
    expect(deleteCmd).toBeDefined();
    expect(deleteCmd.hostAddress.value).toBe(HOST_IP);
  });
});

describe('SessionController ownership & NAT gating', () => {
  const logger = new ConsoleLogger('test');

  function makeController(state: {
    session?: Session;
    players?: Map<string, Player>;
  }) {
    const players = state.players ?? new Map<string, Player>();
    const commandBus: any = {
      execute: jest.fn(async (cmd: any) => {
        if (cmd instanceof ProcessClientAddressCommand) {
          return cmd.ip.replace(/^::ffff:/, '');
        }
        return state.session;
      }),
    };
    const queryBus: any = {
      execute: jest.fn(async (q: any) => {
        if (q instanceof GetSessionQuery) return state.session;
        if (q instanceof GetPlayerQuery) return players.get(q.xuid.value);
        if (q instanceof FindPlayerQuery) {
          for (const p of players.values()) {
            if (p.hostAddress.value === q.hostAddress.value) return p;
          }
          return undefined;
        }
        return undefined;
      }),
    };
    const controller = new SessionController(
      logger,
      queryBus,
      commandBus,
      new SessionPresentationMapper(logger),
      new SessionDetailsPresentationMapper(logger),
    );
    return { controller, commandBus, queryBus };
  }

  it('blocks creating or overwriting a session from a mismatched caller IP', async () => {
    const hostPlayer = makePlayer(HOST_XUID, HOST_IP);
    const liveSession = makeSession();
    const { controller } = makeController({
      session: liveSession,
      players: new Map([[HOST_XUID, hostPlayer]]),
    });

    await expect(
      controller.createSession(
        TITLE_ID,
        {
          xuid: HOST_XUID,
          title: 'Game',
          mediaId: '0',
          version: '1',
          sessionId: SESSION_ID,
          flags: 0x01,
          publicSlotsCount: 4,
          privateSlotsCount: 0,
          hostAddress: HOST_IP,
          macAddress: '001122334455',
          port: 36000,
        },
        ATTACKER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks non-host from modifying a session and allows host', async () => {
    const liveSession = makeSession();
    const { controller } = makeController({ session: liveSession });

    await expect(
      controller.modifySession(
        TITLE_ID,
        SESSION_ID,
        { flags: 0x05, publicSlotsCount: 8, privateSlotsCount: 0 },
        ATTACKER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.modifySession(
        TITLE_ID,
        SESSION_ID,
        { flags: 0x05, publicSlotsCount: 8, privateSlotsCount: 0 },
        HOST_IP,
      ),
    ).resolves.toBeUndefined();
  });

  it('blocks outsider from migrating a session, allows host or active member', async () => {
    const liveSession = makeSession();
    const memberPlayer = makePlayer(MEMBER_XUID, MEMBER_IP);
    liveSession.join({ members: new Map([[new Xuid(MEMBER_XUID), false]]) });

    const { controller } = makeController({
      session: liveSession,
      players: new Map([
        [HOST_XUID, makePlayer(HOST_XUID, HOST_IP)],
        [MEMBER_XUID, memberPlayer],
      ]),
    });

    // Outsider cannot hijack migration
    await expect(
      controller.migrateSession(
        TITLE_ID,
        SESSION_ID,
        {
          xuid: ATTACKER_XUID,
          hostAddress: ATTACKER_IP,
          macAddress: '001122334466',
          port: 36000,
        },
        ATTACKER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Active member can migrate session to themselves
    await expect(
      controller.migrateSession(
        TITLE_ID,
        SESSION_ID,
        {
          xuid: MEMBER_XUID,
          hostAddress: MEMBER_IP,
          macAddress: '001122334466',
          port: 36000,
        },
        MEMBER_IP,
      ),
    ).resolves.toBeDefined();
  });

  it('blocks third-party /leave kick while allowing self-leave and host leave', async () => {
    const liveSession = makeSession();
    const memberPlayer = makePlayer(MEMBER_XUID, MEMBER_IP);
    const { controller } = makeController({
      session: liveSession,
      players: new Map([
        [HOST_XUID, makePlayer(HOST_XUID, HOST_IP)],
        [MEMBER_XUID, memberPlayer],
      ]),
    });

    // Attacker trying to kick member -> Forbidden
    await expect(
      controller.leaveSession(
        TITLE_ID,
        SESSION_ID,
        { xuids: [MEMBER_XUID] },
        ATTACKER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Member removing themselves -> Allowed
    await expect(
      controller.leaveSession(
        TITLE_ID,
        SESSION_ID,
        { xuids: [MEMBER_XUID] },
        MEMBER_IP,
      ),
    ).resolves.toBeUndefined();

    // Host removing any member -> Allowed
    await expect(
      controller.leaveSession(
        TITLE_ID,
        SESSION_ID,
        { xuids: [MEMBER_XUID] },
        HOST_IP,
      ),
    ).resolves.toBeUndefined();
  });

  it('refuses incompatible NAT on /join and allows same-LAN exception', async () => {
    const strictSession = makeSession({
      natType: XOnlineNatType.STRICT,
      localAddress: '192.168.1.10',
    });
    const { controller } = makeController({ session: strictSession });

    // Remote strict joiner -> Forbidden
    await expect(
      controller.joinSession(
        TITLE_ID,
        SESSION_ID,
        {
          xuids: [MEMBER_XUID],
          privateSlots: [false],
          natType: XOnlineNatType.STRICT,
          localAddress: '192.168.1.20',
        },
        MEMBER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Remote moderate joiner -> Forbidden
    await expect(
      controller.joinSession(
        TITLE_ID,
        SESSION_ID,
        {
          xuids: [MEMBER_XUID],
          privateSlots: [false],
          natType: XOnlineNatType.MODERATE,
          localAddress: '192.168.1.20',
        },
        MEMBER_IP,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Same-LAN strict joiner -> Allowed
    await expect(
      controller.joinSession(
        TITLE_ID,
        SESSION_ID,
        {
          xuids: [MEMBER_XUID],
          privateSlots: [false],
          natType: XOnlineNatType.STRICT,
          localAddress: '192.168.1.25',
        },
        HOST_IP,
      ),
    ).resolves.toBeUndefined();
  });
});

describe('SessionRepository overwrite protection, NAT filtering, and XLast hardening', () => {
  const logger = new ConsoleLogger('test');
  const domainMapper = new SessionDomainMapper(logger);
  const persistenceMapper = new SessionPersistenceMapper();

  it('prevents overwriting an existing live session belonging to a different host', async () => {
    const existingDoc = persistenceMapper.mapToDataModel(
      makeSession({ hostIp: HOST_IP, xuid: HOST_XUID }),
      new Date(),
    );
    const model: any = {
      findOne: jest.fn(async () => existingDoc),
      findOneAndUpdate: jest.fn(async () => existingDoc),
    };

    const repo = new SessionRepository(
      logger,
      model,
      domainMapper,
      persistenceMapper,
    );

    const hijackSession = makeSession({
      hostIp: ATTACKER_IP,
      xuid: ATTACKER_XUID,
    });
    await expect(repo.save(hijackSession)).rejects.toThrow(ForbiddenException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();

    // Same host saving its own session succeeds
    const ownSession = makeSession({ hostIp: HOST_IP, xuid: HOST_XUID });
    await expect(repo.save(ownSession)).resolves.toBeUndefined();
    expect(model.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('filters incompatible NAT and rejects unknown/unsafe XLast filters in findAdvertisedSessions', async () => {
    const gameModeProp = Property.SerializeContextToBase64(
      XContext.GAME_MODE,
      1,
    );
    const gameTypeProp = Property.SerializeContextToBase64(
      XContext.GAME_TYPE,
      0,
    );

    const buildDoc = (opts: {
      id: string;
      natType: XOnlineNatType;
      xlast_src?: string;
      localAddress?: string;
    }) => {
      const s = Session.create({
        id: new SessionId(opts.id),
        titleId: new TitleId(TITLE_ID),
        xuid: new Xuid(HOST_XUID),
        title: 'Game',
        mediaId: '0',
        version: '1',
        flags: new SessionFlags(Flags.HOST | Flags.MATCHMAKING | Flags.PEER_NETWORK),
        hostAddress: new IpAddress(HOST_IP),
        macAddress: new MacAddress('001122334455'),
        publicSlotsCount: 4,
        privateSlotsCount: 0,
        port: 36000,
        xlast_src: opts.xlast_src ?? '',
        natType: opts.natType,
        localAddress: opts.localAddress,
      });
      s.addContext({
        context: [
          { contextId: XContext.GAME_MODE, value: 1 },
          { contextId: XContext.GAME_TYPE, value: 0 },
        ],
      });
      return persistenceMapper.mapToDataModel(s, new Date());
    };

    const badOpXml = `<?xml version="1.0" encoding="utf-16"?>
      <XboxLiveSubmissionProject>
        <GameConfigProject>
          <Matchmaking>
            <Queries>
              <Query id="0" friendlyName="BadOp">
                <Filters>
                  <Filter left="${XContext.GAME_MODE}" leftType="Attribute" op="BAD_OP" right="${XContext.GAME_MODE}" rightType="Parameter" />
                </Filters>
              </Query>
            </Queries>
          </Matchmaking>
        </GameConfigProject>
      </XboxLiveSubmissionProject>`;

    const missingAttrXml = `<?xml version="1.0" encoding="utf-16"?>
      <XboxLiveSubmissionProject>
        <GameConfigProject>
          <Matchmaking>
            <Queries>
              <Query id="0" friendlyName="MissingAttr">
                <Filters>
                  <Filter left="268435457" leftType="Attribute" op="==" right="${XContext.GAME_MODE}" rightType="Parameter" />
                </Filters>
              </Query>
            </Queries>
          </Matchmaking>
        </GameConfigProject>
      </XboxLiveSubmissionProject>`;

    const docs = [
      buildDoc({ id: '8000000000000001', natType: XOnlineNatType.STRICT, localAddress: '192.168.1.10' }),
      buildDoc({ id: '8000000000000002', natType: XOnlineNatType.OPEN, xlast_src: encodeXLast(badOpXml) }),
      buildDoc({ id: '8000000000000003', natType: XOnlineNatType.OPEN, xlast_src: encodeXLast(missingAttrXml) }),
      buildDoc({ id: '8000000000000004', natType: XOnlineNatType.OPEN, xlast_src: 'corrupt-gzip-payload' }),
      buildDoc({ id: '8000000000000005', natType: XOnlineNatType.OPEN }),
    ];

    const model: any = {
      find: jest.fn(() => ({
        limit: jest.fn(async () => docs),
      })),
    };

    const repo = new SessionRepository(
      logger,
      model,
      domainMapper,
      persistenceMapper,
    );

    // Remote strict searcher:
    // - 0001 (STRICT) excluded by NAT
    // - 0002 (bad XLast op) excluded
    // - 0003 (missing session attribute in XLast filter) excluded
    // - 0004 (corrupt xlast_src) excluded
    // - 0005 (OPEN, valid) returned!
    const remoteRes = await repo.findAdvertisedSessions(
      new TitleId(TITLE_ID),
      new Xuid(MEMBER_XUID),
      10,
      1,
      0,
      [gameModeProp, gameTypeProp],
      XOnlineNatType.STRICT,
      MEMBER_IP,
      '192.168.1.20',
    );
    expect(remoteRes.map((s) => s.id.value)).toEqual(['8000000000000005']);

    // Same-LAN strict searcher also sees 0001 via same-LAN exception!
    const sameLanRes = await repo.findAdvertisedSessions(
      new TitleId(TITLE_ID),
      new Xuid(MEMBER_XUID),
      10,
      1,
      0,
      [gameModeProp, gameTypeProp],
      XOnlineNatType.STRICT,
      HOST_IP,
      '192.168.1.25',
    );
    expect(sameLanRes.map((s) => s.id.value)).toEqual([
      '8000000000000001',
      '8000000000000005',
    ]);
  });
});
