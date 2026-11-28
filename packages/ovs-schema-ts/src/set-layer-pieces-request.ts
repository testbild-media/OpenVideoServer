// Generated from the OpenVideoServer shared schema. Do not edit by hand.
// Regenerate with: npm run generate --workspace @ovs/schema
/**
 * Which pieces show a layer: its row of the routing matrix.
 *
 * The owner, 2026-11-28: "eigentlich müsste man eine Art Routing Matrix haben für jeden Layer und jedes Piece … Background A/B gehen auf alle, Layer Name geht nur auf Piece 3, Effekt Layer 1 geht nur auf Piece 1/2". So each wall can carry different content while the pieces keep taking their own rectangle of the one composition: this says *whether* a layer is in a piece's picture, never *where* — where is the layer's transform and the piece's rectangle, as before.
 *
 * Every piece by default, which is what every layer did before this existed, and which takes in a piece added later: a background meant for every wall should not go dark on the one added tomorrow. A layer given a list keeps to it, and a piece added later is not on it.
 */
export type PieceRouting =
  | {
      kind: 'every';
    }
  | {
      kind: 'only';
      /**
       * The pieces, by identity. One the show no longer has is dropped when the show is stored ([`crate::config::Show::forget_missing_pieces`]).
       */
      pieces: PieceId[];
    };
/**
 * PieceId (ULID, 26 characters)
 */
export type PieceId = string;

/**
 * Sets which pieces show a layer: one row of the routing matrix.
 *
 * Its own request, like a bank or a mapping, because it is set with the show on and watched on the walls: sending the whole show would reload it.
 */
export interface SetLayerPiecesRequest {
  /**
   * Every piece, or these and no others.
   */
  pieces: PieceRouting;
}
