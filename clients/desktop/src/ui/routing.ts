// The routing matrix: a row per layer, a column per piece, a tick where the
// piece shows the layer (owner, 2026-11-28).
//
// Live, like the mapping beside it: a tick goes to the server at once, by a
// request of its own, and is on the walls before the box has finished
// redrawing. There is nothing to Save. A layer's every-piece box is its own
// column because it means something no set of ticks can: every piece the show
// will ever have, including one added tomorrow.
//
// Top layer first, as the layer list has them, and the pieces under the
// output they land on, in the order that output draws them.

import type { Layer, Piece, PieceRouting, Show } from '@ovs/schema';

import { orderedLayers } from '../shared/editor.js';
import { sequenceOf } from '../shared/mapping.js';
import {
  MAX_ROUTED_COMPOSITIONS,
  isEvery,
  isTicked,
  routedCompositions,
  withEvery,
  withRouting,
  withTick,
} from '../shared/routing.js';
import { element, make } from './dom.js';

/** What the routing panel needs from the editor that owns the document. */
export interface RoutingDeps {
  /** The document in hand, or null when no show is open. */
  show: () => Show | null;
  /**
   * Puts one row on the walls. Answers with the server's own words when it
   * refused, and null when it took it.
   */
  setPieces: (layerId: string, pieces: PieceRouting) => Promise<string | null>;
  /** Says something to the operator in the fault line at the foot of the window. */
  note: (message: string) => void;
}

/** Layers against pieces. */
export class RoutingPanel {
  readonly #deps: RoutingDeps;
  /**
   * Whether a tick is on its way to the server.
   *
   * The boxes wait for it. A second tick worked out from the document before
   * the first one's answer arrived would be worked out from a row that is
   * already out of date, and would put back what the first one took away.
   */
  #busy = false;
  /**
   * The row on its way, shown as asked for while the server answers.
   *
   * Without it the box an operator has just pressed is drawn back the way
   * it was for as long as the request takes, and then flips again — which
   * reads as the tick having been refused and then taken after all.
   */
  #pending: { layerId: string; pieces: PieceRouting } | null = null;

  readonly #ui = {
    matrix: element('routing-matrix'),
    says: element('routing-says'),
  };

  constructor(deps: RoutingDeps) {
    this.#deps = deps;
  }

  /** Draws the whole matrix from the document in hand. */
  draw(): void {
    const held = this.#deps.show();
    if (held === null) {
      this.#ui.matrix.replaceChildren(make('p', 'empty-note', 'No show is open'));
      this.#ui.says.textContent = '';
      return;
    }
    const pending = this.#pending;
    const show =
      pending === null
        ? held
        : { ...held, layers: withRouting(held.layers, pending.layerId, pending.pieces) };

    // The pieces, under the output each lands on, in that output's own order.
    const columns: Array<{ outputName: string; pieces: Piece[] }> = show.outputs
      .map((output) => ({ outputName: output.name, pieces: sequenceOf(show, output.id) }))
      .filter((column) => column.pieces.length > 0);
    const pieces = columns.flatMap((column) => column.pieces);
    const pieceIds = show.pieces.map((piece) => piece.id);
    const layers = [...orderedLayers(show)].reverse();

    if (layers.length === 0 || pieces.length === 0) {
      this.#ui.matrix.replaceChildren(
        make(
          'p',
          'empty-note',
          layers.length === 0 ? 'This show has no layers' : 'This show has no pieces yet',
        ),
      );
      this.#ui.says.textContent = '';
      return;
    }

    const table = make('table', 'routing');
    const head = make('thead');
    const outputsRow = make('tr');
    outputsRow.append(make('th', 'routing-layer'), make('th', 'every'));
    for (const column of columns) {
      const cell = make('th', 'output', column.outputName);
      cell.colSpan = column.pieces.length;
      outputsRow.append(cell);
    }
    const piecesRow = make('tr');
    piecesRow.append(make('th', 'routing-layer', 'Layer'), make('th', 'every', 'Every piece'));
    for (const piece of pieces) {
      const cell = make('th', piece.enabled ? 'piece' : 'piece off', piece.name);
      if (!piece.enabled) {
        cell.title = 'Switched off in the mapping: it draws nothing, ticked or not';
      }
      piecesRow.append(cell);
    }
    head.append(outputsRow, piecesRow);

    const body = make('tbody');
    for (const layer of layers) {
      body.append(this.#row(layer, pieces, pieceIds));
    }
    table.append(head, body);
    this.#ui.matrix.replaceChildren(table);

    // What the ticks come to on the card. Said always, because it is what the
    // renderer is paying for, and before the server says it in a refusal.
    const needed = routedCompositions(show);
    this.#ui.says.textContent =
      needed === 0
        ? 'Every piece shows every layer: one composition'
        : `${needed} of ${MAX_ROUTED_COMPOSITIONS} compositions beside the whole show`;
    this.#ui.says.classList.toggle('bad', needed > MAX_ROUTED_COMPOSITIONS);
  }

  /** One layer's row. */
  #row(layer: Layer, pieces: Piece[], pieceIds: string[]): HTMLTableRowElement {
    const row = make('tr');
    const every = isEvery(layer);
    row.append(make('td', 'routing-layer', layer.name));

    const everyBox = make('input');
    everyBox.type = 'checkbox';
    everyBox.checked = every;
    everyBox.disabled = this.#busy;
    everyBox.setAttribute('aria-label', `${layer.name} on every piece`);
    everyBox.title = every
      ? 'On every piece, and on any piece added later'
      : 'Put on every piece, and on any piece added later';
    everyBox.addEventListener('change', () => {
      void this.#send(layer.id, withEvery(layer, pieceIds, everyBox.checked));
    });
    const everyCell = make('td', 'every');
    everyCell.append(everyBox);
    row.append(everyCell);

    for (const piece of pieces) {
      const box = make('input');
      box.type = 'checkbox';
      box.checked = isTicked(layer, piece.id);
      box.disabled = this.#busy;
      box.setAttribute('aria-label', `${layer.name} on ${piece.name}`);
      box.addEventListener('change', () => {
        void this.#send(layer.id, withTick(layer, pieceIds, piece.id, box.checked));
      });
      // A tick that is there because the row is every piece reads differently
      // from one ticked by hand: taking it off is what turns the row into a
      // list.
      const cell = make('td', every ? 'tick by-every' : 'tick');
      cell.append(box);
      row.append(cell);
    }
    return row;
  }

  /** Puts one row on the walls, and redraws from whatever is true afterwards. */
  async #send(layerId: string, pieces: PieceRouting): Promise<void> {
    this.#busy = true;
    this.#pending = { layerId, pieces };
    this.draw();
    try {
      const refused = await this.#deps.setPieces(layerId, pieces);
      if (refused !== null) {
        this.#deps.note(refused);
      }
    } finally {
      this.#busy = false;
      this.#pending = null;
      this.draw();
    }
  }
}
