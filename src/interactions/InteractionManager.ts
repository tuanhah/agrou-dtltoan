import { Character } from '@/characters/Character';
import { INetworkAdapter } from '@/multiplayer/NetworkAdapter';
import { SeatDefinition, SeatManager } from './SeatManager';

export interface InteractionFeedback {
  type: 'sit' | 'sit_floor' | 'stand' | 'none';
  seat?: SeatDefinition;
  message?: string;
}

/**
 * Coordinates sitting, standing up, seat exclusivity, and network seat events.
 */
export class InteractionManager {
  private seatManager: SeatManager;
  private networkAdapter?: INetworkAdapter;
  private interactRadius: number;
  private centerFocus: { x: number; y: number } = { x: 640, y: 385 };

  constructor(seatManager: SeatManager, networkAdapter?: INetworkAdapter, interactRadius = 92) {
    this.seatManager = seatManager;
    this.networkAdapter = networkAdapter;
    this.interactRadius = interactRadius;
  }

  public setCenterFocus(focus: { x: number; y: number }): void {
    this.centerFocus = { ...focus };
  }

  public getNearestInteractableSeat(character: Character): SeatDefinition | null {
    if (character.stateMachine.isSeated) {
      return this.seatManager.getSeatOfPlayer(character.playerId) ?? null;
    }
    return this.seatManager.findNearestAvailableSeat(character.x, character.y, this.interactRadius);
  }

  public tryToggleSit(character: Character): InteractionFeedback {
    if (character.isAligningSeat || character.stateMachine.state==='STAND_UP') return {type:'none'};
    // If currently seated on a chair -> stand up using standFromChair
    if (character.stateMachine.isSeated) {
      if (!character.stateMachine.isInterruptible()) {
        return { type: 'none' };
      }
      const seat = this.seatManager.releasePlayerSeat(character.playerId);
      if (!seat) return { type: 'none' };

      const ok = character.standUp(seat.standX, seat.standY);
      if (ok) {
        this.networkAdapter?.sendSeatChange({
          seatId: seat.seatId,
          playerId: character.playerId,
          action: 'released',
        });
        return { type: 'stand', seat, message: `Stood up from ${seat.seatId}` };
      }
      return { type: 'none' };
    }

    // If currently sitting cross-legged on the floor -> stand up using standFromFloor
    if (character.stateMachine.isOnFloor) {
      if (!character.stateMachine.isInterruptible()) {
        return { type: 'none' };
      }
      const ok = character.standUpFromFloor();
      return ok
        ? { type: 'stand', message: 'Stood up from floor' }
        : { type: 'none' };
    }

    // Otherwise choose chair if a valid empty seat is nearby; else sit cross-legged on valid ground
    const nearest = this.seatManager.findNearestAvailableSeat(
      character.x,
      character.y,
      this.interactRadius
    );
    if (nearest) {
      return this.trySitInSpecificSeat(character, nearest.seatId);
    }

    const okFloor = character.sitOnFloor(
      this.centerFocus
        ? (this.centerFocus.x >= character.x ? 'east' : 'west')
        : undefined
    );
    return okFloor
      ? { type: 'sit_floor', message: 'Seated cross-legged on the floor (Press E to Stand)' }
      : { type: 'none', message: 'Cannot sit right now' };
  }

  public trySitInSpecificSeat(character: Character, seatId: string): InteractionFeedback {
    const seat = this.seatManager.getSeat(seatId);
    if (!seat) return { type: 'none' };
    if (!this.seatManager.claimSeat(seat.seatId, character.playerId)) {
      return { type: 'none', message: 'Seat already occupied' };
    }

    const ok = character.sitInSeat(seat.seatId, seat.x, seat.y, seat.facing);
    if (!ok) {
      this.seatManager.releaseSeat(seat.seatId, character.playerId);
      return { type: 'none' };
    }

    this.networkAdapter?.sendSeatChange({
      seatId: seat.seatId,
      playerId: character.playerId,
      action: 'claimed',
    });

    return { type: 'sit', seat, message: `Seated at ${seat.seatId}` };
  }
}
