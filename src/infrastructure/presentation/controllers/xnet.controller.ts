import { ConsoleLogger, Controller, Get, Ip } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { Delete, Param } from '@nestjs/common';
import IpAddress from 'src/domain/value-objects/IpAddress';
import MacAddress from 'src/domain/value-objects/MacAddress';
import { DeleteSessionsCommand } from 'src/application/commands/DeleteSessionCommand';
import { ProcessClientAddressCommand } from 'src/application/commands/ProcessClientAddressCommand';
import { FindPlayerQuery } from 'src/application/queries/FindPlayerQuery';
import Player from 'src/domain/aggregates/Player';
import { UpdatePlayerCommand } from 'src/application/commands/UpdatePlayerCommand';
import SessionId from 'src/domain/value-objects/SessionId';
import TitleId from 'src/domain/value-objects/TitleId';
import StateFlag, { StateFlags } from 'src/domain/value-objects/StateFlag';

@ApiTags('XNet')
@Controller()
export class XNetController {
  constructor(
    private readonly logger: ConsoleLogger,
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {
    this.logger.setContext(XNetController.name);
  }

  @Get('/whoami')
  async getClientAddress(@Ip() ip: string) {
    const ipv4 = await this.commandBus.execute(
      new ProcessClientAddressCommand(ip),
    );

    return { address: ipv4 };
  }

  @Delete(['/DeleteSessions/:macAddress', '/DeleteSessions'])
  @ApiParam({ name: 'macAddress', description: 'Mac Address', required: false })
  async deleteAllSessions(
    @Ip() ip: string,
    @Param('macAddress') macAddress?: string,
  ) {
    const ipv4 = await this.commandBus.execute(
      new ProcessClientAddressCommand(ip),
    );

    let mac: MacAddress = null;

    try {
      mac = new MacAddress(macAddress);
    } catch {
      this.logger.debug('Deleting session(s) based on IP!');
    }

    await this.commandBus.execute(
      new DeleteSessionsCommand(new IpAddress(ipv4), mac),
    );

    const player: Player = await this.queryBus.execute(
      new FindPlayerQuery(new IpAddress(ipv4)),
    );

    if (player) {
      const default_state = new StateFlag(
        StateFlags.ONLINE | StateFlags.JOINABLE | StateFlags.PLAYING,
      );

      player.setSession(new SessionId('0'.repeat(16)));
      player.setTitleId(new TitleId('0'));
      player.setState(default_state);
      player.setRichPresence('');

      await this.commandBus.execute(
        new UpdatePlayerCommand(player.xuid, player),
      );
    }
  }
}
