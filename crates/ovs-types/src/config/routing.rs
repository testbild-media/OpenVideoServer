//! What the routing matrix comes to: which compositions a frame needs, and
//! which one each piece takes its rectangle out of.
//!
//! The matrix itself is a row per layer ([`crate::config::PieceRouting`]). A
//! piece's picture is every layer whose row ticks it, composited exactly as the
//! whole show is — same transforms, same buses, same crossfader and master —
//! so two pieces ticked by the same layers show the same picture and can share
//! one composition. That is what this works out: one composition per distinct
//! set of layers, and a piece ticked by every layer takes the whole one, which
//! is what every piece did before the matrix existed.
//!
//! Worked out here rather than in the renderer because three things have to
//! agree on it to the index: the compositor that draws the compositions, the
//! outputs that sample them, and the validation that refuses a show needing
//! more of them than the renderer keeps.

use crate::config::show::Show;
use crate::error::{ValidationError, ValidationErrors};
use crate::id::{LayerId, PieceId};

/// How many compositions beside the whole one a show's routing may need.
///
/// **Mine, not the owner's** (2026-11-28). Each one is four images at
/// composition size — three buses and the picture they combine into — which is
/// 33 MB on a 1080p canvas and 133 MB on a 4K one, so seven of them on a 4K
/// show is about a gigabyte of an eight-gigabyte card. Seven is also what fits
/// in a byte beside the whole composition, which is how the compositor marks
/// the compositions a layer is in. His own example needs three: pieces 1 and 2,
/// piece 3, and piece 4.
pub const MAX_ROUTED_COMPOSITIONS: usize = 7;

/// Which compositions a show's pieces need, and which each piece takes.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RoutingPlan {
    /// The layers of each composition beside the whole one, in the show's
    /// layer order. Composition `n` is `compositions[n - 1]`; nought is the
    /// whole show and is not listed.
    pub compositions: Vec<Vec<LayerId>>,
    /// Which composition each piece takes its rectangle out of, in the show's
    /// piece order: nought for the whole, `n` for `compositions[n - 1]`.
    pub pieces: Vec<(PieceId, usize)>,
}

impl RoutingPlan {
    /// The composition a piece takes, nought for the whole one and for a piece
    /// the plan does not know.
    #[must_use]
    pub fn composition_of(&self, piece: PieceId) -> usize {
        self.pieces
            .iter()
            .find(|(id, _)| *id == piece)
            .map_or(0, |(_, composition)| *composition)
    }

    /// Whether a layer is in a composition. Every layer is in the whole one.
    #[must_use]
    pub fn includes(&self, composition: usize, layer: LayerId) -> bool {
        composition == 0
            || self
                .compositions
                .get(composition - 1)
                .is_some_and(|layers| layers.contains(&layer))
    }
}

impl Show {
    /// Works out which compositions this show's pieces need.
    ///
    /// In piece order, so the same show always numbers its compositions the
    /// same way: the first piece that needs one names it.
    #[must_use]
    pub fn routing_plan(&self) -> RoutingPlan {
        let mut plan = RoutingPlan::default();
        for piece in &self.pieces {
            let layers: Vec<LayerId> = self
                .layers
                .iter()
                .filter(|layer| layer.pieces.includes(piece.id))
                .map(|layer| layer.id)
                .collect();
            let composition = if layers.len() == self.layers.len() {
                0
            } else if let Some(at) = plan.compositions.iter().position(|known| *known == layers) {
                at + 1
            } else {
                plan.compositions.push(layers);
                plan.compositions.len()
            };
            plan.pieces.push((piece.id, composition));
        }
        plan
    }

    /// Refuses a routing that needs more compositions than the renderer keeps.
    pub(crate) fn validate_routing(&self, out: &mut ValidationErrors) {
        let needed = self.routing_plan().compositions.len();
        if needed > MAX_ROUTED_COMPOSITIONS {
            out.push(ValidationError::new(
                "layers",
                format!(
                    "the routing gives the pieces {needed} different selections of layers, \
                     and the renderer composes at most {MAX_ROUTED_COMPOSITIONS} beside the \
                     whole show; pieces showing the same layers share one"
                ),
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{DisplayMode, Layer, OutputConfig, Piece, PieceRouting};
    use crate::geometry::{FrameRate, RectPx, SizePx};

    /// A show with one wall, which every piece here is on.
    fn show_with_a_wall() -> Show {
        let mut show = Show::new("Show");
        show.outputs.push(OutputConfig::new(
            "Wall",
            DisplayMode::new(SizePx::new(1920, 1080), FrameRate::FPS_60),
        ));
        show
    }

    fn piece(show: &Show, name: &str) -> Piece {
        Piece::new(
            name,
            show.outputs[0].id,
            RectPx::new(0, 0, 960, 540),
            RectPx::new(0, 0, 960, 540),
        )
    }

    fn only(pieces: &[&Piece]) -> PieceRouting {
        PieceRouting::Only {
            pieces: pieces.iter().map(|piece| piece.id).collect(),
        }
    }

    #[test]
    fn a_show_with_no_routing_needs_nothing_beside_the_whole_composition() {
        // Every show written before the matrix, and every show that never
        // touches it: one composition, as before.
        let mut show = show_with_a_wall();
        show.layers = vec![Layer::new("A", 0), Layer::new("B", 1)];
        show.pieces = vec![piece(&show, "1"), piece(&show, "2")];

        let plan = show.routing_plan();
        assert!(plan.compositions.is_empty());
        assert_eq!(plan.composition_of(show.pieces[0].id), 0);
        assert_eq!(plan.composition_of(show.pieces[1].id), 0);
    }

    #[test]
    fn the_owners_example_needs_three() {
        // The owner, 2026-11-28: "Background A/B gehen auf alle, Layer Name geht
        // nur auf Piece 3, Effekt Layer 1 geht nur auf Piece 1/2 und Effekt
        // Layer 2 auf 3/4".
        let mut show = show_with_a_wall();
        let pieces = [
            piece(&show, "1"),
            piece(&show, "2"),
            piece(&show, "3"),
            piece(&show, "4"),
        ];
        let [one, two, three, four] = &pieces;
        let background_a = Layer::new("Background A", 0);
        let background_b = Layer::new("Background B", 1);
        let mut name = Layer::new("Name", 2);
        name.pieces = only(&[three]);
        let mut effect_1 = Layer::new("Effekt 1", 3);
        effect_1.pieces = only(&[one, two]);
        let mut effect_2 = Layer::new("Effekt 2", 4);
        effect_2.pieces = only(&[three, four]);
        let ids = [
            background_a.id,
            background_b.id,
            name.id,
            effect_1.id,
            effect_2.id,
        ];

        show.layers = vec![background_a, background_b, name, effect_1, effect_2];
        show.pieces = pieces.to_vec();

        let plan = show.routing_plan();
        assert_eq!(
            plan.compositions,
            vec![
                vec![ids[0], ids[1], ids[3]],
                vec![ids[0], ids[1], ids[2], ids[4]],
                vec![ids[0], ids[1], ids[4]],
            ],
            "1/2 share one, and 3 and 4 have one each"
        );
        assert_eq!(plan.composition_of(one.id), 1);
        assert_eq!(plan.composition_of(two.id), 1);
        assert_eq!(plan.composition_of(three.id), 2);
        assert_eq!(plan.composition_of(four.id), 3);
        assert!(plan.includes(2, ids[2]), "the name is on piece 3");
        assert!(!plan.includes(1, ids[2]), "and not on 1 or 2");
        assert!(plan.includes(0, ids[2]), "and in the whole show");
        assert!(show.validate().is_ok());
    }

    #[test]
    fn a_routing_needing_more_compositions_than_the_renderer_keeps_is_refused() {
        // A layer of its own on every one of eight pieces: eight selections.
        let mut show = show_with_a_wall();
        let pieces: Vec<Piece> = (0..=MAX_ROUTED_COMPOSITIONS)
            .map(|index| piece(&show, &index.to_string()))
            .collect();
        show.layers = pieces
            .iter()
            .enumerate()
            .map(|(index, each)| {
                let mut layer =
                    Layer::new(format!("On {index}"), u32::try_from(index).unwrap_or(0));
                layer.pieces = only(&[each]);
                layer
            })
            .collect();
        show.pieces.clone_from(&pieces);
        assert_eq!(
            show.routing_plan().compositions.len(),
            MAX_ROUTED_COMPOSITIONS + 1
        );

        let errors = show.validate().expect_err("one too many");
        assert!(
            errors
                .to_string()
                .contains("different selections of layers"),
            "{errors}"
        );
    }
}
