import type { FastifyInstance } from 'fastify';
import type { PublicTrafficDto, TrafficWsServerMessage } from '@salonlive/shared';
import type { AppEnv } from '../config/env.js';
import type { DbClient } from '../db/client.js';
import {
  loadPublicTrafficBySlug,
  type TrafficBroadcaster,
} from '../modules/traffic/snapshot.js';

export interface WsClientSocket {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export class TrafficWsHub implements TrafficBroadcaster {
  private readonly rooms = new Map<string, Set<WsClientSocket>>();
  private readonly socketRoom = new WeakMap<WsClientSocket, string>();

  joinRoom(socket: WsClientSocket, locationId: string): void {
    this.leaveRoom(socket);
    let room = this.rooms.get(locationId);
    if (!room) {
      room = new Set<WsClientSocket>();
      this.rooms.set(locationId, room);
    }
    room.add(socket);
    this.socketRoom.set(socket, locationId);
  }

  leaveRoom(socket: WsClientSocket): void {
    const prevLocationId = this.socketRoom.get(socket);
    if (!prevLocationId) return;
    const room = this.rooms.get(prevLocationId);
    if (room) {
      room.delete(socket);
      if (room.size === 0) {
        this.rooms.delete(prevLocationId);
      }
    }
    this.socketRoom.delete(socket);
  }

  publishSnapshot(locationId: string, dto: PublicTrafficDto): void {
    const room = this.rooms.get(locationId);
    if (!room || room.size === 0) return;

    const payload = JSON.stringify({
      type: 'traffic_updated',
      data: dto,
    } satisfies TrafficWsServerMessage);

    for (const socket of room) {
      if (socket.readyState === 1) {
        try {
          socket.send(payload);
        } catch {
          this.leaveRoom(socket);
        }
      } else {
        this.leaveRoom(socket);
      }
    }
  }

  notifyLocationUnavailable(locationId: string, slug: string): void {
    const room = this.rooms.get(locationId);
    if (!room || room.size === 0) return;

    const payload = JSON.stringify({
      type: 'location_unavailable',
      slug,
    } satisfies TrafficWsServerMessage);

    for (const socket of Array.from(room)) {
      if (socket.readyState === 1) {
        try {
          socket.send(payload);
        } catch {
          // ignore send errors on disconnect
        }
      }
      this.leaveRoom(socket);
    }
  }

  getRoomSize(locationId: string): number {
    return this.rooms.get(locationId)?.size ?? 0;
  }
}

export async function registerTrafficWebsocket(
  app: FastifyInstance,
  deps: { dbClient: DbClient | null; env: AppEnv; hub: TrafficWsHub },
): Promise<void> {
  const { dbClient, env, hub } = deps;

  app.get(
    '/ws/traffic',
    {
      websocket: true,
      config: {
        rateLimit: {
          max: 600,
          timeWindow: '1 minute',
        },
      },
    },
    (socket, request) => {
    if (env.NODE_ENV === 'production') {
      const origin = request.headers.origin;
      const allowedWsOrigins = new Set([env.APP_ORIGIN, env.SHOP_ORIGIN]);
      if (!origin || !allowedWsOrigins.has(origin)) {
        socket.close(1008, 'Origin not allowed');
        return;
      }
    }

    let subscribeCount = 0;
    let windowStart = Date.now();

    socket.on('close', () => {
      hub.leaveRoom(socket);
    });

    socket.on('error', () => {
      hub.leaveRoom(socket);
    });

    socket.on('message', (raw: Buffer) => {
      void (async () => {
        if (raw.byteLength > 4096) {
          socket.close(1009, 'Message too large');
          return;
        }

        let msg: { type?: unknown; slug?: unknown };
        try {
          msg = JSON.parse(raw.toString('utf8')) as { type?: unknown; slug?: unknown };
        } catch {
          socket.send(
            JSON.stringify({
              type: 'error',
              message: 'Invalid JSON frame',
            } satisfies TrafficWsServerMessage),
          );
          return;
        }

        if (msg.type === 'ping') {
          socket.send(
            JSON.stringify({
              type: 'pong',
              timestampUtc: new Date().toISOString(),
            } satisfies TrafficWsServerMessage),
          );
          return;
        }

        if (msg.type === 'subscribe') {
          const now = Date.now();
          if (now - windowStart > 60_000) {
            windowStart = now;
            subscribeCount = 0;
          }
          subscribeCount += 1;
          if (subscribeCount > 20) {
            socket.send(
              JSON.stringify({
                type: 'error',
                message: 'Too many subscribe requests',
              } satisfies TrafficWsServerMessage),
            );
            return;
          }

          const slug = typeof msg.slug === 'string' ? msg.slug.trim().toLowerCase() : '';
          if (!slug || !dbClient) {
            socket.send(
              JSON.stringify({
                type: 'location_unavailable',
                slug,
              } satisfies TrafficWsServerMessage),
            );
            return;
          }

          const found = await loadPublicTrafficBySlug(dbClient, slug);
          if (!found) {
            hub.leaveRoom(socket);
            socket.send(
              JSON.stringify({
                type: 'location_unavailable',
                slug,
              } satisfies TrafficWsServerMessage),
            );
            return;
          }

          hub.joinRoom(socket, found.locationId);
          socket.send(
            JSON.stringify({
              type: 'subscribed',
              data: found.dto,
            } satisfies TrafficWsServerMessage),
          );
          return;
        }

        // Public socket never accepts mutations
        socket.send(
          JSON.stringify({
            type: 'error',
            message: 'Unsupported message type',
          } satisfies TrafficWsServerMessage),
        );
      })().catch(() => {
        try {
          socket.send(
            JSON.stringify({
              type: 'error',
              message: 'Failed to process frame',
            } satisfies TrafficWsServerMessage),
          );
        } catch {
          // ignore closed socket
        }
      });
    });
  });
}
