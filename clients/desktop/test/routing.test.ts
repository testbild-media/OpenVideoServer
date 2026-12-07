// The routing matrix's arithmetic: what a tick does to a row, and how many
// compositions a show's ticks come to.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { Layer, Piece, Show } from '@ovs/schema';

import { addLayer } from '../src/shared/editor.js';
import { newId } from '../src/shared/ids.js';
import {
  MAX_ROUTED_COMPOSITIONS,
  isEvery,
  isTicked,
  routedCompositions,
  withEvery,
  withRouting,
  withTick,
} from '../src/shared/routing.js';

function show(overrides: Partial<Show> = {}): Show {
  return {
    id: newId(),
    schema_version: 1,
    name: 'Nachtfahrt',
    created_at: 1_700_000_000_000,
    updated_at: 1_700_000_000_000,
    composition: {
      size: { width: 1920, height: 1080 },
      render_rate: { numerator: 60, denominator: 1 },
    },
    master: {
      default_bpm: 120,
      beats_per_bar: 4,
      default_speed_scale: 1,
      default_dimmer: 1,
      default_crossfader: 0,
      crossfader_curve: 'linear',
    },
    layers: [],
    pieces: [],
    outputs: [],
    settings: { auto_save: true, notes: '' },
    ...overrides,
  };
}

function layer(name: string): Layer {
  const added = addLayer(show(), name);
  if (!added.ok) {
    throw new Error(added.reason);
  }
  return { ...added.show.layers[0]!, id: newId() };
}

function piece(name: string): Piece {
  return {
    id: newId(),
    name,
    enabled: true,
    order: 0,
    output_id: 'WALL',
    source_rect: { x: 0, y: 0, width: 960, height: 540 },
    dest_rect: { x: 0, y: 0, width: 960, height: 540 },
    rotation_deg: 0,
  } as Piece;
}

describe('a row of the routing matrix', () => {
  const pieces = ['P1', 'P2', 'P3', 'P4'];

  it('is every piece for a layer that says nothing, as every layer did before', () => {
    const background = layer('Background');
    expect(isEvery(background)).toBe(true);
    expect(isTicked(background, 'P3')).toBe(true);
    expect(isTicked(background, 'ANY PIECE ADDED LATER')).toBe(true);
  });

  it('keeps every other piece when one cell of an every-piece row is unticked', () => {
    const background = layer('Background');
    expect(withTick(background, pieces, 'P2', false)).toEqual({
      kind: 'only',
      pieces: ['P1', 'P3', 'P4'],
    });
  });

  it('adds a piece in the show order, and does not turn a full list back into every piece', () => {
    const name = { ...layer('Name'), pieces: { kind: 'only' as const, pieces: ['P3'] } };
    expect(withTick(name, pieces, 'P1', true)).toEqual({ kind: 'only', pieces: ['P1', 'P3'] });

    // Every piece ticked by hand is still a list: a piece added tomorrow is
    // not on it. Every piece, now and later, is its own box.
    const nearly = { ...name, pieces: { kind: 'only' as const, pieces: ['P1', 'P2', 'P3'] } };
    expect(withTick(nearly, pieces, 'P4', true)).toEqual({
      kind: 'only',
      pieces: ['P1', 'P2', 'P3', 'P4'],
    });
  });

  it('can be taken off every piece without losing the walls it is on', () => {
    const background = layer('Background');
    expect(withEvery(background, pieces, false)).toEqual({ kind: 'only', pieces });
    const name = { ...layer('Name'), pieces: { kind: 'only' as const, pieces: ['P3'] } };
    expect(withEvery(name, pieces, true)).toEqual({ kind: 'every' });
  });

  it('is stored as the server stores it, with every piece left out', () => {
    const background = layer('Background');
    const name = layer('Name');
    const routed = withRouting([background, name], name.id, { kind: 'only', pieces: ['P3'] });
    expect(routed[1]?.pieces).toEqual({ kind: 'only', pieces: ['P3'] });
    expect(routed[0]).toBe(background);

    const back = withRouting(routed, name.id, { kind: 'every' });
    expect(back[1]).not.toHaveProperty('pieces');
  });
});

describe('how many compositions the ticks come to', () => {
  it('is none for a show nobody has routed', () => {
    expect(
      routedCompositions(show({ layers: [layer('A'), layer('B')], pieces: [piece('1'), piece('2')] })),
    ).toBe(0);
  });

  it("is three for the owner's own example", () => {
    // 2026-11-28: "Background A/B gehen auf alle, Layer Name geht nur auf
    // Piece 3, Effekt Layer 1 geht nur auf Piece 1/2 und Effekt Layer 2 auf
    // 3/4" — pieces 1 and 2 share one, and 3 and 4 have one each. The server
    // works out the same three (`the_owners_example_needs_three`).
    const [one, two, three, four] = [piece('1'), piece('2'), piece('3'), piece('4')];
    const only = (...on: Piece[]) => ({ kind: 'only' as const, pieces: on.map((each) => each.id) });
    const layers = [
      layer('Background A'),
      layer('Background B'),
      { ...layer('Name'), pieces: only(three!) },
      { ...layer('Effekt 1'), pieces: only(one!, two!) },
      { ...layer('Effekt 2'), pieces: only(three!, four!) },
    ];
    expect(routedCompositions(show({ layers, pieces: [one!, two!, three!, four!] }))).toBe(3);
  });
});

describe('the ceiling on compositions', () => {
  it('is the one the server refuses a show by', () => {
    // A client that counted to a different number would let an operator
    // tick their way into a refusal, or warn about one that is not coming.
    const rust = readFileSync(
      fileURLToPath(new URL('../../../crates/ovs-types/src/config/routing.rs', import.meta.url)),
      'utf8',
    );
    const match = /pub const MAX_ROUTED_COMPOSITIONS: usize = (\d+);/.exec(rust);
    expect(Number(match?.[1])).toBe(MAX_ROUTED_COMPOSITIONS);
  });
});
