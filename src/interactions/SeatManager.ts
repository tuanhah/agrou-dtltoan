import { Direction8 } from '@/multiplayer/PlayerState';

export interface SeatDefinition {
  seatId: string;
  index: number;
  x: number;
  y: number;
  standX: number;
  standY: number;
  facing: Direction8;
  occupiedBy: string | null;
}

/**
 * Manages the 12 seats around the central board-game table.
 * Guarantees exclusive seat ownership so two characters can never occupy the same seat.
 */
export class SeatManager {
  private seats: SeatDefinition[] = [];
  private seatById = new Map<string, SeatDefinition>();
  private playerToSeat = new Map<string, string>();

  constructor(tableCx: number, tableCy: number, seatRx: number, seatRy: number, count = 12) {
    for (let i = 0; i < count; i++) {
      // Distribute 12 seats evenly around the oval table starting from top (-PI/2)
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / count;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const x = Math.round(tableCx + cos * seatRx);
      const y = Math.round(tableCy + sin * seatRy);
      // Safe stand-up spot slightly further out from the table
      const standX = Math.round(tableCx + cos * (seatRx + 44));
      const standY = Math.round(tableCy + sin * (seatRy + 40));

      // Character faces inward toward the center of the table
      const facing = angleToInwardDirection(angle);

      const seat: SeatDefinition = {
        seatId: `seat_${String(i + 1).padStart(2, '0')}`,
        index: i,
        x,
        y,
        standX,
        standY,
        facing,
        occupiedBy: null,
      };
      this.seats.push(seat);
      this.seatById.set(seat.seatId, seat);
    }
  }

  public getSeats(): readonly SeatDefinition[] {
    return this.seats;
  }

  /**
   * Re-maps the 12 seat slots to custom world coordinates (e.g. exact directional
   * wooden benches in the V2 Village or Tavern Lobby) while preserving occupancy.
   */
  public setCustomSeats(
    specs: ReadonlyArray<{
      seatId: string;
      index: number;
      x: number;
      y: number;
      standX: number;
      standY: number;
      facing: Direction8;
    }>
  ): void {
    const prevOccupants = new Map<string, string | null>();
    for (const s of this.seats) {
      prevOccupants.set(s.seatId, s.occupiedBy);
    }

    this.seats = [];
    this.seatById.clear();
    for (const sp of specs) {
      const seat: SeatDefinition = {
        seatId: sp.seatId,
        index: sp.index,
        x: sp.x,
        y: sp.y,
        standX: sp.standX,
        standY: sp.standY,
        facing: sp.facing,
        occupiedBy: prevOccupants.get(sp.seatId) ?? null,
      };
      this.seats.push(seat);
      this.seatById.set(seat.seatId, seat);
    }
  }

  public getSeat(seatId: string): SeatDefinition | undefined {
    return this.seatById.get(seatId);
  }

  public getSeatOfPlayer(playerId: string): SeatDefinition | undefined {
    const id = this.playerToSeat.get(playerId);
    return id ? this.seatById.get(id) : undefined;
  }

  public isSeatOccupied(seatId: string): boolean {
    const seat = this.seatById.get(seatId);
    return seat ? seat.occupiedBy !== null : true;
  }

  public claimSeat(seatId: string, playerId: string): boolean {
    const seat = this.seatById.get(seatId);
    if (!seat) return false;
    if (seat.occupiedBy !== null && seat.occupiedBy !== playerId) {
      return false;
    }

    // Release any previous seat held by this player
    const prevSeatId = this.playerToSeat.get(playerId);
    if (prevSeatId && prevSeatId !== seatId) {
      this.releaseSeat(prevSeatId, playerId);
    }

    seat.occupiedBy = playerId;
    this.playerToSeat.set(playerId, seatId);
    return true;
  }

  public releaseSeat(seatId: string, playerId: string): boolean {
    const seat = this.seatById.get(seatId);
    if (!seat || seat.occupiedBy !== playerId) return false;
    seat.occupiedBy = null;
    this.playerToSeat.delete(playerId);
    return true;
  }

  public releasePlayerSeat(playerId: string): SeatDefinition | null {
    const seat = this.getSeatOfPlayer(playerId);
    if (!seat) return null;
    seat.occupiedBy = null;
    this.playerToSeat.delete(playerId);
    return seat;
  }

  public findNearestAvailableSeat(x: number, y: number, maxDistance = 85): SeatDefinition | null {
    let best: SeatDefinition | null = null;
    let bestDist = maxDistance;

    for (const seat of this.seats) {
      if (seat.occupiedBy !== null) continue;
      const dist = Math.hypot(seat.x - x, seat.y - y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = seat;
      }
    }
    return best;
  }

  public getAvailableSeats(): SeatDefinition[] {
    return this.seats.filter((s) => s.occupiedBy === null);
  }

  public clearAll(): void {
    for (const seat of this.seats) {
      seat.occupiedBy = null;
    }
    this.playerToSeat.clear();
  }
}

function angleToInwardDirection(seatAngleRad: number): Direction8 {
  // Inward vector points opposite the radial vector (seatAngle + PI)
  const inward = seatAngleRad + Math.PI;
  const octant = Math.round(inward / (Math.PI / 4)) & 7;
  const map: Direction8[] = [
    'east',
    'south-east',
    'south',
    'south-west',
    'west',
    'north-west',
    'north',
    'north-east',
  ];
  return map[octant] ?? 'south';
}
