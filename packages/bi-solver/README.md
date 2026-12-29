# @gordons-legacy/bi-solver

Interior-ballistics solver vendored from [BallisticaInterna](https://github.com/AnnoyingTechnology/ballistica-interna)
(`packages/solver`, GPL-3.0-or-later, Kilian Koller), kept verbatim so the two copies stay diffable.
Accuracy (upstream `docs/MODEL.md`, cross-validated against measured loads): V0 3.4 % rms, peak
pressure 13 % rms on 46 fitted powders.

Public entry point: `src/index.ts` — `simulate(load: LoadInput, params?: ModelParams): SimResult`,
the form function and vivacity helpers, the geometry, OBT and recoil derivations, and the calibrated
`defaultParams`.

## Organization

| Folder | Contents |
|---|---|
| `src/simulate.ts` | the solver: Dormand–Prince 5(4), Résal energy equation, Noble–Abel covolume, Vieille burn rate |
| `src/types.ts` | `LoadInput`, `ModelParams`, `SimResult`, `CurvePoint` — all SI |
| `src/params.ts` | `defaultParams`, calibrated 2026-10-24 (see upstream `docs/MODEL.md`) |
| `src/powder.ts` | three-phase form function, temperature correction of Ba |
| `src/geometry.ts` | chamber volume, bullet start, fill ratio |
| `src/integrator.ts` | Dormand–Prince step with adaptive step size |
| `src/obt.ts`, `src/derived.ts`, `src/reference.ts` | OBT nodes, recoil and derived figures, reference pressure |

The Gordon's Legacy side (`packages/engine/src/bi/`) adapts a `Load` to `LoadInput` and maps the
`SimResult` back into a `Simulation`; this package knows nothing of either format.