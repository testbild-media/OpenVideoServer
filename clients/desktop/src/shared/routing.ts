// The routing matrix: which pieces show which layers.
//
// The owner, 2026-11-28: "eigentlich müsste man eine Art Routing Matrix haben
// für jeden Layer und jedes Piece … Background A/B gehen auf alle, Layer Name
// geht nur auf Piece 3". A row per layer, a column per piece, a tick where the
// piece shows the layer. The pieces still take their own rectangle of the one
// composition; a tick says whether a layer is in that picture, never where.
//
// A row is "every piece" or a list. Every piece is the default, what every
// layer did before the matrix, and it takes in a piece added later: a
// background meant for every wall does not go dark on the one added tomorrow.
// Unticking one cell of such a row turns it into a list of the others, and
// ticking the last cell of a list does not turn it back: "every piece, now and
// later" is a separate choice, made with its own box.
//
// What the renderer does with it is worked out the same way the server does
// (`Show::routing_plan`): one composition per distinct set of layers, beside
// the whole show, and at most `MAX_ROUTED_COMPOSITIONS` of them.

import type { Layer, PieceRouting, Show } from '@ovs/schema';

/**
 * How many compositions beside the whole show a routing may need
 * (`MAX_ROUTED_COMPOSITIONS`). A show needing more is refused by the server.
 */
export const MAX_ROUTED_COMPOSITIONS = 7;

/** A row of the matrix as it is stored, every piece when the layer says nothing. */
export function routingOf(layer: Layer): PieceRouting {
  return layer.pieces ?? { kind: 'every' };
}

/** Whether a piece shows a layer. */
export function isTicked(layer: Layer, pieceId: string): boolean {
  const routing = routingOf(layer);
  return routing.kind === 'every' || routing.pieces.includes(pieceId);
}

/** Whether a layer is on every piece, now and later. */
export function isEvery(layer: Layer): boolean {
  return routingOf(layer).kind === 'every';
}

/**
 * A row with one cell changed.
 *
 * Unticking a cell of an every-piece row keeps every other piece the show has
 * now; ticking one adds it to the list.
 */
export function withTick(
  layer: Layer,
  pieceIds: readonly string[],
  pieceId: string,
  ticked: boolean,
): PieceRouting {
  const routing = routingOf(layer);
  const listed = routing.kind === 'every' ? [...pieceIds] : [...routing.pieces];
  const without = listed.filter((id) => id !== pieceId);
  if (!ticked) {
    return { kind: 'only', pieces: without };
  }
  if (routing.kind === 'every') {
    return routing;
  }
  // In the show's own piece order, so the same choice is always the same list.
  const wanted = new Set([...without, pieceId]);
  return { kind: 'only', pieces: pieceIds.filter((id) => wanted.has(id)) };
}

/**
 * A row set to every piece, or taken off that.
 *
 * Taken off, it keeps every piece the show has now: what changes is only
 * that a piece added later will not show it.
 */
export function withEvery(layer: Layer, pieceIds: readonly string[], every: boolean): PieceRouting {
  if (every) {
    return { kind: 'every' };
  }
  const routing = routingOf(layer);
  return routing.kind === 'every' ? { kind: 'only', pieces: [...pieceIds] } : routing;
}

/** The layer list with one row replaced, as the server stores it. */
export function withRouting(layers: Layer[], layerId: string, routing: PieceRouting): Layer[] {
  return layers.map((layer) => {
    if (layer.id !== layerId) {
      return layer;
    }
    const changed = { ...layer };
    if (routing.kind === 'every') {
      // Left out, as the server leaves it out.
      delete changed.pieces;
    } else {
      changed.pieces = routing;
    }
    return changed;
  });
}

/**
 * How many compositions beside the whole show this routing needs: one per
 * distinct set of layers the pieces show, where that set is not every layer.
 */
export function routedCompositions(show: Show): number {
  const seen = new Set<string>();
  for (const piece of show.pieces) {
    const layers = show.layers.filter((layer) => isTicked(layer, piece.id)).map((layer) => layer.id);
    if (layers.length !== show.layers.length) {
      seen.add(layers.join(','));
    }
  }
  return seen.size;
}
