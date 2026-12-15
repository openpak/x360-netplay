import { ApiProperty } from '@nestjs/swagger';

export class MigrateSessionRequest {
  @ApiProperty()
  xuid: string;
  @ApiProperty()
  hostAddress: string;
  @ApiProperty()
  macAddress: string;
  @ApiProperty()
  port: number;
  @ApiProperty({ required: false })
  natType?: number;
  @ApiProperty({ required: false })
  nat_type?: number;
  @ApiProperty({ required: false })
  localAddress?: string;
  @ApiProperty({ required: false })
  local_address?: string;
}
