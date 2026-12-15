import { ApiProperty } from '@nestjs/swagger';

export class JoinSessionRequest {
  @ApiProperty()
  xuids: string[];
  @ApiProperty()
  privateSlots: boolean[];
  @ApiProperty({ required: false })
  natType?: number;
  @ApiProperty({ required: false })
  nat_type?: number;
  @ApiProperty({ required: false })
  localAddress?: string;
  @ApiProperty({ required: false })
  local_address?: string;
}
