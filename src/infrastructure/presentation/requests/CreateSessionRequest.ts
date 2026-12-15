export interface CreateSessionRequest {
  xuid: string;
  title: string;
  mediaId: string;
  version: string;
  sessionId: string;
  flags: number;
  publicSlotsCount: number;
  privateSlotsCount: number;
  hostAddress: string;
  macAddress: string;
  port: number;
  xlast_src?: string;
  natType?: number;
  nat_type?: number;
  localAddress?: string;
  local_address?: string;
}
