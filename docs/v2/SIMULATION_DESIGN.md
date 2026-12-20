# EIM Schematic Lite V2: Simulation and Virtual Lab, Technical Design

Status: **approved** (§18). Milestone 1 implemented (§19). **Priorities revised in §20**, which takes
precedence over §8, §15 and D12 / D16 wherever they differ. Branch: `develop/v2`.
Scope: the whole V2 roadmap. The next milestones are generic schematic simulation (DC, then
transient); the EIM instruments come later as idealized functional models.

The decisions that need approval are collected in **section 17**. Every other section refers to
them by number (D1, D2, …).

---

## 1. Goals and principles

V2 makes EIM Schematic Lite a **virtual electronics lab for education**, centred on three EIM
instruments: MEGO (power supply), VEGO (multimeter) and Zoolark (function generator and
oscilloscope). It is not meant to be a general-purpose SPICE front-end.

Principles. Each one is a rule the design must keep:

1. **Design Mode is V1.** Drawing, libraries, breadboards, annotations, BOM, images and export
   work exactly as in v0.9.12. Simulation is an extra mode on top of the drawing.
2. **Simulation never edits the drawing silently.** Results (voltages, readings, LED glow,
   waveforms) are session data. They are never stored in the document, history, autosave or
   exports unless the user explicitly asks.
3. **Never guess.** A part without a verified model is reported as *not simulated*. A value that
   cannot be read is an error with a suggestion. An instrument behaviour we have no specification
   for is not invented (D12).
4. **The instruments are the user interface of the simulator.** MEGO, VEGO and Zoolark are
   electrical models that take part in the circuit, like a real bench. They are not overlays
   that read values from outside it. A voltmeter loads a high-impedance circuit, and an ammeter
   placed in parallel blows its fuse. That is the educational value.
5. **The geometry that draws a connection is the geometry that conducts.** The electrical rules
   must match what the user sees: junction dots, open ends and attachment. If a dot is drawn,
   the wires are connected; if not, they are not.
6. **Pure and testable.** Netlist extraction, models and solver are DOM-free TypeScript like
   `editor/geometry`. The solver runs in a Web Worker behind a replaceable interface.

---

## 2. Preserving V1 (status and proposal)

What exists today (verified on 2026-12-18):

| Item | Status |
|---|---|
| Latest release | **v0.9.12** (package.json 0.9.12), live on GitHub Pages and eimtechnology.com |
| Recovery points on origin | tag `v0.9.12`, branch `stable/v0.9.12`, `main` @ 57d69ad |
| `v1.0.0` tag | **does not exist yet** |
| V2 branch | `develop/v2` created locally from 57d69ad. **Not pushed yet** (D2) |

V1.0.0 is not released yet. Making it official is a production release under the current rules:

- A version bump commit on `main` triggers the GitHub Pages deploy (`deploy.yml`, push to `main`).
- An annotated `v1.0.0` tag triggers the EIM website deploy (`deploy-eim.yml`, tags `v*.*.*`
  that are ancestors of `main`).

Proposal (D1): release **1.0.0 = v0.9.12 plus the version bump and a CHANGELOG entry**, with no
functional change. Also create `stable/v1.0.0`. After that, V1 fixes go to `main` as 1.0.x
(branched from `stable/v1.0.0`), and V2 lives on `develop/v2` until you approve a merge.

Pushing `develop/v2` deploys nothing. Neither workflow runs for non-`main` branches, and the EIM
workflow refuses tags that are not on `main`.

V2 changes nothing in branding, URLs, deployment configuration, the `schematic-lite` file format
id or the storage keys.

---

## 3. Audit of the existing codebase

This is what simulation can reuse and what it must not assume.

### 3.1 Data model (`src/types/index.ts`)

- `ComponentInstance` has a stable `id` (persisted, survives undo and load), `symbolId`, `value`
  (free text such as `10k`, `5V`, `Red`, `1N4148`), orientation and scale, optional `config`
  (instrument settings), `mount` and `leads`.
- `PinDef.id` is stable per symbol. IC, pin header and board generators keep pin ids stable on
  purpose, so `componentId + pinId` is already a **stable electrical terminal identity**.
- World pin positions must come from `pinWorldPositions` / `instancePins`, because of stretched
  leads, scale and orientation. Never read `sym.pins` directly for positions.
- `SymbolDef` has no electrical meaning today. There is nothing to say that pin `1` of
  `resistor_us` is one end of a resistance. **A model binding has to be added** (§6.2).
- `isPower` symbols (`gnd`, `vcc`): the value is the net name. They are labels, not sources.
- Text `kind: 'label'` = net label at `(x, y)`.
- `noConnects` are markers on pins (graphics only).
- Wires are segments: `style: 'jumper'` with `route` angled or curve connects only at its two
  ends (`isFlexible`).

### 3.2 Geometric connectivity (`editor/geometry/junctions.ts`)

The editor's rule at a point P is: **branches = E + 2·I + N, considered only where E ≥ 1** (at
least one wire *ends* at P). A dot is drawn for ≥ 3 branches. Consequences for electrical
extraction:

- Wires that only cross never connect. This is correct and must be kept.
- A **pin lying in the interior of a wire with no wire end there is not connected** (E = 0). It
  can look connected. The LTspice importer already flags this as "ambiguous"
  (`nativePartition`). Electrical extraction must follow the editor (not connected) and **report
  it**.
- Pins that touch other pins directly, with no wire, are not covered by `endpointInfo` (no
  E ≥ 1), so the editor draws no dot. The LTspice comparison code treats coincident pins as
  joined. A rule must be chosen (D6).
- Breadboard holes count as `holes`, not pins: they make a wire end "attached" but never add a
  branch.
- `WireIndex` gives fast "wires passing through P" lookups. It can be reused.

### 3.3 `src/import/ltspice/connectivity.ts`

This is the closest thing to a netlist builder today. It has a union-find, a native partition
built with the EIM rules, and `comparePartitions`, which reports nets that were lost or merged.
It is **not sufficient** for simulation as it stands:

- It is built for the importer's member keys (`s<i>:<pin>`, `f<i>`) and `Owners` maps.
- It joins **every power symbol to ground** (`if (flag && sym.isPower) uf.union(flag, 'gnd:')`).
  That is right for an LTspice import (only GND is mapped), but wrong in general: `VCC` must be
  its own net.
- It ignores explicit `J` junctions (correct only because `connectAt` splits wires), breadboard
  holes, no-connects and flexible jumpers' interiors.
- Labels are joined case-insensitively (`toLowerCase`). That is LTspice semantics, and EIM needs
  its own decision (D5).

Plan: write a new, general extractor in `src/sim/netlist/`, move `UnionFind` to a shared
module, and **reuse `comparePartitions`** for Milestone 6 (schematic vs breadboard) and for
cross-checking the extractor against LTspice fixtures. The importer keeps its own code. Its
tested behaviour does not change.

### 3.4 Breadboard system (`library/breadboard`, `editor/tools/breadboard.ts`)

- Every hole is a pin of the breadboard component (`A1`…`J63`, `TN`/`TP`/`BN`/`BP` + column).
  The positions come from one source, `breadboardLayout`.
- The internal connections (strips, rails) **do not exist anywhere**. The code comment says
  "Geometry only: no strips, nets or rules". They must be added as data (§15.1).
- Seating is geometric (`seatedOn`, every footprint pin exactly on a hole). A part that is not
  seated but sits with a pin exactly on a hole is still electrically in that hole. For
  electricity, **coincidence matters, not `mount`**. `mount` describes the assembly for moving
  only.
- Stretched leads move the pin to the tip. `instancePins` already returns it.
- Explicit attachments (Board Views, modules) are not seated, so their contacts connect only
  where they coincide with holes or wires.

### 3.5 Instruments (`editor/instruments.ts`, `public/library/eim/instruments/*.symbol.json`)

| Product | Pins (id: artwork name) | Existing config |
|---|---|---|
| MEGO `eim-mego` | `terminal-1` (+ red), `terminal-2` (GND black), `terminal-3` (+ red), `terminal-4` (GND black) | `outputVoltage` 3–24 V, validated (`MEGO_MIN_V`/`MAX_V`) |
| VEGO `eim-vego` | `left-terminal` (red), `center-terminal` (GND), `right-terminal` (red) | `measurementMode` A / mA / V / Ω / °C, `displayReading` (illustrative), `showReading` |
| Zoolark `eim-zoolark` | `pos-5v`, `neg-5v`, `pwm`, `3v3`, `wav`, `gnd`, `dc`, `gnd-dc`, `ch1`, `gnd-ch1`, `ch2`, `gnd-ch2` | `instrumentMode` FG / oscilloscope, `amplitude`, `frequency` + unit, `dcOffset`, `showValues` |

Findings:

- The display drawing (`renderer/instrumentRender.ts`) and its formatting are reusable as is.
  `vegoReading` already does 4 digits, Ω / kΩ / MΩ prefix selection and OL. `formatVoltage`
  formats MEGO.
- **There is no waveform type** for Zoolark (sine, square, triangle). It needs a new optional
  config field and a display field that is added without editing the SVGs.
- **The artwork does not say which VEGO red terminal is V/Ω and which is A/mA.** The relationship
  between MEGO's two output pairs (one output twice, or two channels) and Zoolark's GND pins
  (common or separate) is not recorded either. These are product facts we must not guess (D12).
- Projects **embed** the official definitions (`doc.symbols`). Old projects keep old artwork and
  anchors, and an older copy may be renamed `<id>--earlier`. Model binding must handle embedded
  and old definitions (D9).

### 3.6 Library symbols that matter for M2

Pins are from `library/builtin/symbols.ts`.

| Symbol | Pins | Value field | M2 model |
|---|---|---|---|
| `resistor_us`, `resistor_iec` | `1`, `2` | `10k` | resistor |
| `potentiometer` | `1`, `2` (ends), `3` (wiper, W) | `10k` | potentiometer (wiper from control) |
| `switch_spst` | `1`, `2` | — | switch (state from control) |
| `switch_spdt` | `1` (common), `2`, `3` | — | changeover switch |
| `pushbutton` | `1`, `2` | — | momentary normally-open switch |
| `diode`, `diode_schottky`, `diode_zener` | `A`, `K` | `1N4148`, `1N5819`, `5V1` | diode family (D8) |
| `led` | `A`, `K` | `Red` (+ `color`) | LED (per-colour parameters) |
| `vsource_dc`, `battery` | `+`, `-` | `5V`, `9V` | DC voltage source |
| `isource` | `1`, `2` (no names) | `1mA` | DC current source. **The direction must be read from its arrow artwork before binding** |
| `gnd`, `vcc` | `1` | net name | net naming only |
| Breadboard `bb-resistor`, `bb-led`, `bb-diode`, `bb-button`, `bb-slide-switch` | per part | value | same models (M5) |

Everything else (capacitors, inductors, transistors, op-amps, NE555, ICs, modules, boards,
My Library symbols) is "not simulated" in M2. They can still be drawn as before.

### 3.7 Store, rendering and persistence

- `editorStore.ts`: `commit` writes whole-document snapshots to history and runs
  `pruneNoConnects`, `pruneMounts` and `pruneImages`. `ToolState` is a union of `kind` values.
  The status bar shows the mode.
- `renderScene` is pure and shared with export. Editor-only data is passed through
  `SceneOptions` (precedent: `imageHref`). The overlay layer holds editor decoration.
- `serialize.ts`: `FORMAT = 'schematic-lite'`, `SCHEMA_VERSION = 1`. A file from a newer schema
  is refused. Untrusted data is re-parsed field by field: `parseInstrumentConfig` keeps only
  known keys, and `parseSymbolDef` sanitises. So V1 **drops** unknown V2 fields when it opens a
  V2 file. It does not fail.
- Precedent for lazy heavy code: MathJax is imported dynamically only by `EquationDialog`.

---

## 4. Architecture

```
            Design Mode (V1, unchanged)                  Simulation Mode
 ┌──────────────────────────────────────────┐   ┌──────────────────────────────────┐
 │ SchematicDoc (immutable, history)        │   │ sim store slice (session only)   │
 │ components · wires · labels · config     │──▶│ controls · results · diagnostics │
 └──────────────────────────────────────────┘   └───────────────┬──────────────────┘
                     │ (on Run, then on every commit / control change)
                     ▼
   main thread  ┌───────────────────────────────┐
                │ netlist/ extract(doc, getSym) │  pure: connectivity + diagnostics
                │ models/ bind(netlist)         │  pure: symbol → model, value parsing
                │ → CircuitSpec (serialisable)  │
                └───────────────┬───────────────┘
                                │ postMessage (load | update | control | analyse)
   Web Worker   ┌───────────────▼───────────────┐
                │ SimBackend (interface)        │
                │  ├─ MnaBackend (ours, V2)     │  DC op point, transient (M3)
                │  └─ NgspiceBackend (future)   │
                │ instruments/ (meter logic)    │
                └───────────────┬───────────────┘
                                │ results (rev) · samples (transferable)
                                ▼
   main thread: sim overlay (probes, LED glow, instrument displays), scope panel, diagnostics
```

### 4.1 Module layout (new code only, in `src/sim/`)

```
src/sim/
  netlist/
    unionFind.ts        shared (moved from import/ltspice, re-exported there)
    extract.ts          doc → Netlist (connectivity rules, §5.2)
    diagnostics.ts      connectivity checks (§5.4)
    types.ts            Netlist, Net, TerminalRef, Diagnostic
  models/
    registry.ts         model id → ModelDef
    bind.ts             SymbolDef.sim / fallback resolution (D9) → ElementSpec
    values.ts           engineering value parser ("4k7", "100n", "5V", "2R2")
    passive.ts          resistor, potentiometer, switch, spdt, pushbutton
    sources.ts          dc voltage source, dc current source
    semis.ts            diode family, LED (colour table)
    instruments/        mego.ts, vego.ts, zoolark.ts (M3)
  engine/
    backend.ts          SimBackend interface, CircuitSpec, results
    mna/
      matrix.ts         dense LU (partial pivoting), later sparse behind LinearSolver
      assemble.ts       stamping, node / branch indexing, islands and references
      newton.ts         Newton–Raphson, limiting, gmin / source stepping
      dc.ts             operating point
      transient.ts      (M3)
  worker/
    protocol.ts         message types (versioned)
    sim.worker.ts       worker entry: owns a SimBackend
    client.ts           main-thread client: coalescing, revisions, restart on hang
  ui/                   (React) Run/Stop, diagnostics panel, probes, scope panel
  index.ts              the only entry point the app imports, via dynamic import() on Run
```

All of `netlist`, `models` and `engine` is pure TypeScript with no DOM. It runs unchanged in
Vitest, in the worker, and in Node scripts.

### 4.2 Netlist builders: one pipeline, two rule sets (D4)

You asked for two independent netlist builders. The audit shows that the schematic and the
breadboard are **the same document on the same canvas**, and that their connections are both
based on coincidence:

- a breadboard hole is a pin,
- a seated or stretched-lead part touches it by position,
- jumpers are wires.

So the proposal is **one extraction core** (union-find over coincident points) with **two rule
modules**:

- `schematicRules`: wires, junctions, labels, power symbols.
- `physicalRules` (M5): breadboard internal connections, `holes` semantics.

They are independent at the module level (separately testable, separately switchable) and share
the point index. Each separate group of connected parts ("island") is simulated on its own.
Therefore a schematic and a breadboard build of the same circuit in one document become two
independent circuits, each with its own MEGO and VEGO. That is exactly what Milestone 6 needs to
compare them.

---

## 5. Milestone 1: electrical connectivity

### 5.1 Data model

```ts
/** Stable electrical terminal identity: component id + pin id (both persisted and stable). */
export type TerminalRef = { component: string; pin: string };
export const terminalKey = (t: TerminalRef) => `${t.component}:${t.pin}`;

export interface Net {
  /** Index within this netlist (not stable across edits). */
  index: number;
  /**
   * Stable display key: the label / power name if any (e.g. "VOUT", "GND"), otherwise
   * "N(" + the smallest terminal by (ref, pin) + ")", e.g. "N(R1.2)". Deterministic for a given doc.
   */
  key: string;
  /** Names from labels and power symbols on this net (more than one = diagnostic). */
  names: string[];
  terminals: TerminalRef[];
  /** Wire ids, label ids and junction ids that belong to this net (for highlighting). */
  wires: string[];
  labels: string[];
  junctions: string[];
  /** Ground reference net (has a GND power symbol). */
  isGround: boolean;
  /** Island (connected circuit) id; see §7.3. */
  island: number;
}

export interface Netlist {
  /** Document revision this was extracted from. */
  rev: number;
  nets: Net[];
  /** terminalKey → net index, for every pin of every component (unconnected pins get a net of their own). */
  netOf: Map<string, number>;
  diagnostics: Diagnostic[];
}

export type Severity = 'error' | 'warning' | 'info';
export interface Diagnostic {
  code: DiagnosticCode;            // e.g. 'pin-on-wire-interior' (catalogue in §5.4)
  severity: Severity;
  /** Plain-language message for students; no jargon unless explained. */
  message: string;
  /** What to highlight and zoom to. */
  at: { components?: string[]; terminals?: TerminalRef[]; wires?: string[]; points?: Point[]; net?: number };
  /** Optional suggested fix ("Draw a wire end onto the pin, or press J here"). */
  hint?: string;
}
```

Every component pin is a terminal, including the pins of illustrations, boards and unsupported
parts. Connectivity is independent of whether a model exists. Model binding (§6) decides later
what is simulated.

### 5.2 Extraction rules (schematic)

The rules are applied with union-find over these node kinds: wire `w:<id>`, terminal `t:<c>:<p>`,
label `l:<id>`, junction `j:<id>`, and named net `n:<name>`. Points use the existing `pointKey`
(rounded to 0.01) and `WireIndex`.

| # | Rule | Matches editor? |
|---|---|---|
| R1 | A wire joins its two ends. A flexible jumper (angled or curve) joins **only** at its ends. | yes (`isFlexible`) |
| R2 | At a point where ≥ 1 wire **ends**: every wire ending there, every orthogonal wire passing straight through, every pin there and every label anchored there join. | yes (dot rule) |
| R3 | Wires that only cross (no end at the crossing) do **not** join. | yes |
| R4 | An explicit `J` junction joins everything at its point (ends, wires passing through, pins). This normally matches R2 because `connectAt` splits wires; the rule also covers old files. | yes |
| R5 | A pin in a wire's **interior** with no wire end there does **not** join, and produces the diagnostic `pin-on-wire-interior`. | yes (no dot) |
| R6 | Pins coincident with pins, no wire involved: **join** (D6). | editor draws nothing today. Proposal: join, plus an info diagnostic |
| R7 | Net labels: labels with the same text join (D5: case-sensitive, with a warning when names differ only in case). | new semantics |
| R8 | Power symbols: the net is named by the instance `value`. `GND` (and `gnd` symbol instances) = the ground reference. Other power symbols (`VCC`, `+5V`, …) only **name** a net. They supply nothing (D5). | new semantics |
| R9 | No Connect markers: no electrical effect. They suppress the `unconnected-pin` diagnostic for their pin and raise `nc-pin-connected` if the pin is connected anyway. | yes (graphics) |
| R10 | Shapes, texts (not labels), images, tables and graphics: never electrical. | yes |
| R11 | Wire colour, style (except flexible routing), `z` and layer order: never electrical. | yes |

**Invariant, tested:** wherever `junctionDots` draws an automatic dot, every wire meeting there
is in one net. Wherever `danglingEnds` reports an open end, that end joins nothing else. The
editor and the netlist cannot drift apart without a failing test.

### 5.3 Net highlighting (Design and Simulation Mode)

- Alt-click a wire or pin (or a context-menu entry "Highlight Net") highlights every wire, pin,
  label and junction of the net in the overlay layer. The status bar shows the net key and its
  member count.
- This is overlay-only, like the selection: never in `renderScene`, never exported.
- It is useful already in Design Mode, and it is the first visible deliverable of V2.

### 5.4 Connectivity diagnostics (catalogue)

| Code | Severity | Condition | Student-facing message (draft) |
|---|---|---|---|
| `pin-on-wire-interior` | warning | R5 | "R2's pin touches the middle of a wire but is not connected to it. End the wire on the pin, or add a junction with J." |
| `near-miss` | warning | wire end or pin within 2 units of a pin or wire end but not on it | "This wire end almost touches D1's anode. Move it onto the pin." |
| `unconnected-pin` | info / warning | pin of a *simulated* part connected to nothing (no NC marker) | "Pin 2 of R3 is not connected." |
| `single-pin-net` | info | net with one terminal and wires (dangling wire tree) | "This wire only connects to R1." |
| `label-alone` | warning | label whose name appears once and touches nothing | "Label VOUT isn't attached to anything." |
| `label-case` | warning | names equal except for case | "VOUT and Vout are different nets. Use the same spelling to connect them." |
| `multi-name-net` | warning | a net carries two different names | "This net is called both VCC and +5V." |
| `pin-pin-contact` | info | R6 contact | "U1 pin 3 touches J2 pin 1 directly (connected)." |
| `nc-pin-connected` | warning | R9 conflict | "Pin 4 is marked No Connect but is connected." |
| `duplicate-ref` | warning | two parts with the same reference | "There are two R1s. Readings will be hard to match." |
| `no-ground` | info | island without a GND symbol (§7.3) | "No GND symbol. Voltages are measured from MEGO's black terminal." |
| `unsupported-connected` | warning | a part with no model has connected pins (D7) | "ESP32 (U2) is not simulated. Its pins are treated as unconnected." |
| `power-name-no-source` | warning | a `VCC`-type net with no source driving it | "Net VCC has no power source. Power symbols name a net, they don't supply it." |

Electrical-topology checks such as source loops, a short circuit across a source, a floating
node or a current source in series with an open switch belong to the engine (§7.6). They use
the same `Diagnostic` shape.

### 5.5 Identity stability

- Terminals: `component.id` + `pin.id` are already stable and persisted. Paste creates new
  component ids, as expected.
- Nets: indices are per extraction. Display keys are deterministic (label or power name, else
  the smallest `ref.pin`), so a net keeps its key across unrelated edits. Probes are attached to
  **terminals or wires**, not to net indices, and are re-resolved to a net after every
  extraction.
- Diagnostics reference ids, so the panel can zoom to and select them.

### 5.6 M1 deliverables and acceptance

1. `src/sim/netlist/*` with unit tests (rules R1–R11, invariants against `junctionDots` and
   `danglingEnds`).
2. Cross-check: for every LTspice fixture imported without unresolved differences,
   `extract(importedDoc)` gives the same partition as `sourcePartition` (via
   `comparePartitions`).
3. Net highlighting (overlay) and a diagnostics panel. Clicking an item zooms to it.
4. **No change** to any V1 test or to exported SVGs (§12.2).

---

## 6. Component model system

### 6.1 Model definition (`ModelDef`)

```ts
export interface ParamSpec {
  key: string;                       // 'resistance', 'voltage', 'color' …
  unit: string;                      // 'Ω', 'V', 'A', '' …
  /** Read from the instance value text (e.g. resistor) or a fixed default. */
  from: 'value' | 'config' | 'control' | 'fixed';
  min?: number; max?: number;        // validation (e.g. R > 0)
}

export interface ModelDef {
  id: string;                        // 'resistor', 'led', 'mego' …
  terminals: readonly string[];      // model terminal names: ['p', 'n'], ['a', 'k'] …
  params: ParamSpec[];
  /** Parse and validate parameters for one instance; errors become diagnostics, never defaults. */
  parse(input: ModelInput): { params: Record<string, number | string> } | { error: string; hint?: string };
  /** Create the numerical device for the engine (lives in the worker). */
  create(spec: ElementSpec, alloc: Allocator): Device;
  /** Future ngspice backend: SPICE card(s) for this element (§16.2). */
  toSpice?(spec: ElementSpec, node: (terminal: string) => string): string[];
}

export interface Device {
  /** Constant (linear, time-invariant) contribution: stamped once per load / param change. */
  stampStatic?(m: Stamp): void;
  /** Nonlinear contribution linearised at x (companion model): stamped each Newton iteration. */
  stampNonlinear?(m: Stamp, x: Float64Array): void;
  /** Reactive companion (M3): stamped each time step. */
  stampDynamic?(m: Stamp, x: Float64Array, st: StepState): void;
  /** SPICE-style junction voltage limiting between Newton iterations. */
  limit?(xNew: Float64Array, xOld: Float64Array): boolean;
  /** Mode iteration (switches, MEGO CV/CC): returns true if the mode changed → re-solve. */
  updateMode?(x: Float64Array): boolean;
  /** Derived outputs for the UI: current, power, LED brightness, meter readings. */
  outputs(x: Float64Array): Record<string, number>;
  /** Live parameter / control change without re-loading: says how much must be redone. */
  set?(key: string, value: number | string): 'restamp' | 'reload';
  /** Rating checks (LED over-current, resistor power, fuse): educational warnings. */
  ratings?(out: Record<string, number>): Diagnostic[];
}
```

`ElementSpec` (serialisable, crosses the worker boundary):
`{ id: componentId, model: string, nodes: Record<terminal, nodeIndex>, params, controls }`.

### 6.2 Binding symbols to models: `SymbolDef.sim` (data, not special cases)

```ts
/** v2: electrical model of a symbol. Absent = not simulated. */
export interface SimBinding {
  model: string;                          // ModelDef id
  /** Model terminal → symbol pin id, e.g. { p: '1', n: '2' }, { a: 'A', k: 'K' }. */
  pins: Record<string, string>;
  /** Fixed parameters (e.g. LED colour family for a coloured symbol variant). */
  params?: Record<string, number | string>;
  /** Pins shorted inside the part (MEGO GND pairs, Zoolark GNDs, breadboard strips in M5). */
  internal?: string[][];
}
```

- Built-ins get `sim` in `library/builtin/symbols.ts`. Breadboard parts get it in
  `library/breadboard/parts.ts` (M5). Official JSON (MEGO, VEGO, Zoolark) gets it from the
  generator scripts (`scripts/eim-instruments.mts`). The SVGs are never edited.
- `checkSymbol` / `parseSymbolDef` accept `sim` only when the model id exists, every listed
  pin exists and `internal` references real pins. Otherwise `sim` is dropped and the part is
  reported as not simulated, never "repaired".
- My Library symbols, imported SVGs and generated ICs have no `sim` in V2 (out of scope).
- **Old embedded definitions (D9).** A project that embedded `eim-mego` before V2 has no `sim`.
  Proposal: if the instance's symbol id (with any `--earlier…` suffix removed) is an official or
  built-in id, *and* the current library definition has `sim`, *and* the pin sets are identical
  (same ids and same local positions), use the library binding and report it as info.
  Otherwise the part is "not simulated: older definition. Place it again from the library to
  simulate." Anchors are never migrated.

### 6.3 Values (`models/values.ts`)

Parameters come from the existing `ComponentInstance.value` text. **No new fields** are needed
for R, V, I or diode part numbers.

Grammar: `number [SI prefix] [unit]`, plus RKM notation.

- Prefixes: `p n u µ m k K M G`. Units: `Ω`, `ohm`, `R`, `V`, `A`, `F`, `H` (optional, must match
  the parameter's unit when present).
- RKM: `4k7` = 4.7 k, `2R2` = 2.2 Ω, `1M5`.
- `M` = mega and `m` = milli. Unlike SPICE, `meg` is also accepted, with an info note.
  Rationale: students write `1M` meaning 1 MΩ.
- Anything else is an error with a suggestion: "Can't read '10 kilo' as a resistance. Try 10k."
  Never a default.
- Range checks per parameter, for example R > 0. A resistance below 1 mΩ gets a warning: "this
  is effectively a wire".

### 6.4 M2 model set

| Model | Terminals | Behaviour | Notes |
|---|---|---|---|
| `resistor` | p, n | G = 1/R | power output; optional rating warning later |
| `potentiometer` | a, b, w | two resistors R·α and R·(1−α), with α = wiper ∈ [0, 1] | α from control (default 0.5). Each half is at least 1 mΩ to avoid singular ends |
| `switch` (SPST) | p, n | Ron = 10 mΩ, Roff = 1 GΩ | state from control or document (D10) |
| `spdt` | c, t1, t2 | two switches, exactly one closed | |
| `pushbutton` | p, n | momentary normally-open: closed only while pressed | session control |
| `vdc` | p, n | ideal voltage source (MNA branch) | `battery` and `vsource_dc` (value `5V`) |
| `idc` | p, n | ideal current source | direction from artwork (verify before binding) |
| `diode` | a, k | Shockley with series resistance, breakdown for zener (BV from value `5V1`), pnjlim limiting | per-part table (1N4148, 1N400x, 1N5819). Unknown part number: D8 |
| `led` | a, k | diode model with per-colour Is and n fitted to Vf at 20 mA | outputs: current, **brightness** = clamp(I / 20 mA); over-current warning (> 30 mA): "LED would burn out" |
| `mego`, `vego` | see §8 | | |

Proposed per-colour LED forward voltages at 20 mA (typical 5 mm parts; to be approved with D8):
Red 2.0 V, Orange 2.0 V, Yellow 2.1 V, Green 2.2 V (classic) / 3.0 V (true green), Blue 3.1 V,
White 3.1 V. The model is fitted to these values (n ≈ 2, Rs ≈ 10 Ω) and tested to reproduce them
within ±20 mV.

---

## 7. Simulation engine

### 7.1 Interface (replaceable backend)

```ts
export interface CircuitSpec {
  /** Netlist nodes (one per electrical net); index 0 is not special. References are chosen per island (§7.3). */
  nodeCount: number;
  nodeKeys: string[];                    // for messages ("N(R1.2)", "VOUT")
  islands: { nodes: number[]; reference: number; referenceReason: 'gnd' | 'source-negative' | 'lowest' }[];
  elements: ElementSpec[];
}

export interface SimBackend {
  readonly id: 'mna' | 'ngspice';
  load(c: CircuitSpec): LoadResult;                // topology checks + build; returns diagnostics
  update(changes: ParamChange[]): void;            // live param / control changes, no rebuild
  operatingPoint(opts?: OpOptions): OpResult;      // M2
  transient?(opts: TranOptions, sink: SampleSink): TranHandle;   // M3
  dispose(): void;
}

export interface OpResult {
  ok: boolean;
  nodeVoltages: Float64Array;                      // relative to each island's reference
  outputs: Record<string, Record<string, number>>; // element id → outputs (current, brightness, reading …)
  diagnostics: Diagnostic[];
  stats: { iterations: number; strategy: 'newton' | 'gmin' | 'source'; ms: number };
}
```

The editor talks only to the worker protocol (§10). The protocol talks only to `SimBackend`. An
ngspice backend would implement the same interface from `CircuitSpec` plus the models'
`toSpice` (§16.2).

### 7.2 Modified Nodal Analysis

- Unknowns: node voltages (all nodes except each island's reference) plus one branch current per
  voltage-defined element (voltage sources, MEGO in CV mode, ammeter shunts if modelled as
  branches, inductors in M3).
- Assembly: `stampStatic` once per load or parameter change, cached as matrix `A0` and vector
  `b0`. Each Newton iteration copies them and adds `stampNonlinear`.
- Linear solver: **dense LU with partial pivoting** for n ≤ ~300 unknowns. Teaching circuits are
  usually 5–60 unknowns, and 300³/3 ≈ 9 M flops is under 10 ms in JS. A `LinearSolver` interface
  allows a sparse LU (Markowitz ordering, symbolic factorisation reused across iterations)
  later without touching models.
- Numbers: `Float64Array` throughout, no allocation inside the Newton loop.

### 7.3 Islands, ground and floating circuits

- Every island (connected circuit) is solved with its own reference node:
  1. the net with a GND symbol, else
  2. the negative or black terminal of the first source (MEGO black, battery −), else
  3. the lowest-index node.
- The choice is reported (`no-ground` info). This is physically right: a MEGO output is
  floating, and voltages are only meaningful as differences, which is what VEGO measures.
- Zoolark (M3): its GND pins are its reference. If the scope ground and the MEGO ground are on
  different nets, the circuit is still valid, as on a real bench. If Zoolark's ground is
  internally tied to earth, ground loops matter (D12).
- Islands with no source are not solved. Their readings show 0 V, which is correct for an
  unpowered circuit.

### 7.4 Nonlinear solution and convergence strategy

1. **Warm start:** start Newton–Raphson from the previous solution. This is the key to
   interactivity: a slider move converges in 2–4 iterations.
2. Newton–Raphson: at most 100 iterations. Convergence when, for every node,
   |Δv| < 1e-3·|v| + 1 µV, every branch current change is < 1e-3·|i| + 1 pA, and the KCL
   residual is < 1 nA.
3. **Limiting:** SPICE `pnjlim` (critical voltage, log damping) for diodes and LEDs. The
   exponential is linearised above 40·Vt to avoid overflow. A global step clamp of 0.5 V per
   iteration applies to nonlinear terminals.
4. **Fallback ladder** if (2) fails:
   - **gmin stepping** (1e-2 → 1e-12 S, from every node to the reference, decade steps,
     re-converging each),
   - then **source stepping** (sources 0 → 100 % in adaptive steps).
5. **Mode iteration** for piecewise elements (switches are linear; MEGO CV ↔ CC, VEGO fuse):
   solve, ask each device `updateMode(x)`, re-solve. At most 10 rounds. Oscillation (a mode
   flips back) is a reported error, never silently resolved.
6. Permanent gmin: 1e-12 S per node, keeping open switches and unconnected subcircuits
   numerically regular. It is too small to change any reading at the displayed resolution
   (tested).
7. **Failure:** if every strategy fails, the result is `ok: false`. The diagnostic names the
   most likely culprit: the element with the largest residual. Readings show "----". **Stale
   values are never shown as current.**

### 7.5 Transient (M3, outline)

- Integration: trapezoidal, with backward Euler for the first step and after each breakpoint
  (this damps trapezoidal ringing on square edges).
- Local truncation error (LTE) timestep control.
- Breakpoints at source discontinuities (square-wave edges, triangle corners, switch events).
- Maximum step at most period / 50 of the fastest source.
- Companion models: capacitor (G = 2C/h, current history), inductor (MNA branch).

### 7.6 Electrical topology checks (on `load`, before solving)

| Code | Severity | Condition | Message (draft) |
|---|---|---|---|
| `vsource-loop` | error | loop of only voltage sources or wires (e.g. two MEGOs directly in parallel at different voltages, or a battery shorted by a wire) | "Battery B1 is shorted by a wire. A real battery would overheat." |
| `isource-cutset` | error | current source with no path (open circuit) | "Current source I1 has nowhere to push its current." |
| `floating-node` | info | node reached only through open switches or unsupported parts | "R3 and R4 are floating while SW1 is open." |
| `no-source` | info | island with no source | "Nothing powers this circuit." |

MEGO is a current-limited source (§8.1), not an ideal one, so short-circuiting MEGO is **not** an
error. It is a realistic CC event, exactly as on the bench.

---

## 8. Virtual instruments

> **Superseded in part by §20.** The instruments are idealized functional models, not hardware
> models: everything below marked [spec] (output resistance, current limit, shunts, fuses, input
> impedance, test currents) is **not** modelled. Instruments are implemented after generic
> schematic simulation.

Each instrument is an electrical model plus a control panel. The numbers below marked **[spec]**
are product facts that must come from EIM (D12). Until they are confirmed, the design uses no
value for them.

### 8.1 MEGO: adjustable power supply

Electrical model, per output pair:

- **CV mode:** ideal source `Vset` in series with `Rout` [spec, typical bench PSU ≈ 10 mΩ].
- **CC mode:** when |I| would exceed `Ilim` [spec], the output becomes a current source `Ilim`,
  provided the resulting terminal voltage stays ≤ `Vset`. Mode iteration (§7.4.5) decides.
  This is exact, not smoothed.
- **OFF:** the output is open (1 GΩ). The display is blank or "OFF" [spec: what the real
  display shows].
- **Back-driven** (an external source pushes current into MEGO): a real linear supply cannot
  sink current. The model shows a warning "MEGO is being driven by another source" and treats
  the output as CV with a sink allowed **only** if [spec] says so. Otherwise it reports the case
  and does not model it.
- `terminal-1/2` vs `terminal-3/4`: one output pair available on two connectors, or two
  independent channels? [spec]. If one output, `internal: [['terminal-1','terminal-3'],
  ['terminal-2','terminal-4']]`. If two channels, two source models sharing the `outputVoltage`
  setting or each with its own.

Controls (Simulation Mode, on the artwork):

- Voltage adjust: drag on the display or knob area, mouse wheel, or ↑/↓ while hovered. Steps of
  0.1 V and 1 V with Shift. Range 3–24 V (`megoVoltageInRange`, unchanged).
- Power ON/OFF: click on the power area. State is session-only (D10).
- Display: `Vset` in CV. In CC, the actual output voltage plus a "CC" mark [spec: real
  behaviour], drawn by the sim overlay (§9.4) with the existing `formatVoltage`.

Ratings: CC events produce an educational message: "MEGO is current-limiting at X A. Is
something shorted?"

### 8.2 VEGO: digital multimeter

The terminal roles are needed from [spec]. Proposed working assumption *to be confirmed, not
implemented until confirmed*: `center-terminal` = COM, `left-terminal` = V/Ω, `right-terminal` =
A/mA.

| Mode | Model inside VEGO | Reading |
|---|---|---|
| V (DC) | Rin [spec, typical 10 MΩ] between V/Ω and COM | V(V/Ω) − V(COM), autorange to 4 digits, sign shown, OL above the range [spec: max V] |
| mA / A | shunt Rshunt [spec, e.g. mA ≈ 1–10 Ω, A ≈ 10 mΩ] between A and COM, behind a fuse [spec: ratings] | current through the shunt. Above the fuse rating the fuse **blows**: session state, the display shows an error code [spec] and a message ("VEGO's fuse blew: an ammeter must be in series"). Reset from the instrument menu |
| Ω | test source between V/Ω and COM (current Itest per range with a compliance voltage) [spec: test current and voltage] | R = V/Itest, autorange Ω / kΩ / MΩ (existing `vegoReading`), OL when open. **Powered-circuit check:** VEGO first solves with its test source off. If it then sees > 10 mV between its terminals, the display shows an error and the message "Measure resistance only with the power off" |
| °C | no sensor model | display "----"; message "Temperature needs a sensor (not simulated)" |

Realism option (D16): in real DMMs the A jack is connected to COM through the shunt **in every
mode**. Leaving the red lead in the A jack while measuring voltage shorts the circuit. That is
one of the most common lab mistakes and worth teaching. Option A: realistic, the shunt is always
present. Option B: simplified, the A jack is open except in A and mA modes.

Interactive selector: in Simulation Mode, clicking the selector area cycles the mode (or a small
radial menu). The mode is `config.measurementMode`. Whether a change in Simulation Mode is a
document edit is D10. The illustrative `displayReading` is never touched. In Simulation Mode the
display shows the computed reading.

Update rate: the display refreshes about 3 times per second, like a real meter, with the latest
operating point. M3 adds averaging of transient data for DC readings (and AC RMS if [spec] says
VEGO has AC modes; the artwork has a DC indicator layer).

### 8.3 Zoolark: function generator and oscilloscope (M3, designed now)

Function generator (output `wav` vs `gnd`):

- Waveform: sine, square, triangle. This needs a **new optional config field**
  `waveform?: 'sine' | 'square' | 'triangle'` (absent = sine, so existing files keep their
  look) and a display field drawn by `instrumentRender`. The existing SVGs are not edited.
- Amplitude [spec: Vpp or peak; range], frequency [spec: range] with the existing unit field,
  DC offset [spec: range], output impedance [spec, typical 50 Ω], output clipping at the rails
  [spec].
- Model: time-dependent voltage source plus Rout. Its breakpoints feed the transient engine
  (§7.5).

Oscilloscope (`ch1`, `ch2` vs GND pins):

- Inputs: Rin [spec, typical 1 MΩ] (plus Cin in M3 if [spec]) to GND, input range [spec].
- GND pins: common internally [spec]. Proposal: `internal: [['gnd','gnd-dc','gnd-ch1','gnd-ch2']]`.
- `pos-5v`, `neg-5v`, `3v3`: fixed supply outputs. Modelled only once [spec] gives their current
  limits. `dc`, `pwm`: deferred until [spec].
- Controls: time/div, volts/div per channel, vertical position, coupling (DC first), trigger
  (source, level, edge, auto/normal), run/stop.
- Measurements: frequency (from trigger crossings), Vpp, Vmax, Vmin, Vavg per channel.
- **Expandable scope panel:** the small on-artwork screen shows a miniature live trace. A button
  (or a double-click on the screen) opens a resizable floating panel (DOM canvas, not part of
  the SVG scene) with the full controls and a 10 × 8 graticule. The panel is overlay UI only:
  never exported, never stored.

Real-time pacing (D15): simulated time is decoupled from wall-clock time.

- Below about 20 Hz of displayed sweep rate, the simulation runs 1:1 with real time, so a 1 Hz
  blinking LED blinks at 1 Hz.
- For faster timebases, the worker simulates whole triggered sweeps as fast as it can and the
  panel shows the newest complete sweep per animation frame. This is how a real digital scope
  appears to a user.
- The status bar shows the time scale when it is not 1:1.

### 8.4 Probes and visual feedback (M2)

- **Voltage probe:** in Simulation Mode, hovering a wire or pin shows its net voltage
  (tooltip). Ctrl-click pins a probe tag; tags are session-only.
- **Current probe:** hovering a two-terminal part shows its current, with the direction drawn as
  an arrow in the overlay.
- **LEDs:** glow is drawn in the sim overlay over the LED body, with opacity from brightness.
  This applies to schematic LEDs and, in M5, breadboard LEDs.
- Optional colouring of wires by voltage (off by default).

---

## 9. Simulation Mode and state management

### 9.1 Three layers of state

| Layer | Where | Persisted | In history | Examples |
|---|---|---|---|---|
| Document | `SchematicDoc` (store `doc`) | yes | yes | component values, MEGO `outputVoltage`, VEGO `measurementMode`, Zoolark FG settings, (D10) switch positions |
| Simulation session | new store slice `sim` | **no** | **no** | running flag, momentary controls (button pressed, MEGO power, fuse blown), probe tags, scope view settings, latest results, diagnostics, netlist revision |
| Engine | Web Worker | no | no | compiled circuit, solution vector, transient state |

```ts
interface SimState {
  status: 'stopped' | 'starting' | 'running' | 'error';
  rev: number;                         // doc revision last sent
  netlist: Netlist | null;             // main-thread extraction (highlighting, diagnostics)
  controls: Record<string, Record<string, number | string | boolean>>;  // component id → control → value
  results: OpResult | null;            // newest result whose rev === rev
  stale: boolean;                      // a newer request is pending (UI may dim readings)
  diagnostics: Diagnostic[];
  probes: { id: string; at: TerminalRef | { wire: string } }[];
  scope?: ScopeViewState;              // M3
}
```

`autosave` and `serializeProject` never read `sim`.

### 9.2 Mode behaviour

- **Design Mode** (default): everything as in V1. No sim code is loaded.
- **Run** (toolbar button): dynamically imports `src/sim`, starts the worker, extracts,
  binds, loads and solves. The status bar shows "Simulation" plus a summary ("3 parts not
  simulated", "running ×1 real time").
- **Stop**: terminates the analysis and clears `sim` results. The document is untouched. The
  worker is kept for a quick restart and disposed after an idle period.
- **Esc** keeps its V1 meaning (cancel the current operation). It does **not** stop the
  simulation; that is only Stop. This avoids losing a running lab by accident.
- Editing while running (D11), proposal: **allowed**. Every `commit` re-extracts (debounced
  ~50 ms). If topology and bindings are unchanged, only parameter changes are sent (`update`,
  warm start). Otherwise the circuit is re-loaded. Students can rewire the "live breadboard"
  and see the effect, which is the lab experience.
- Interaction priority in Simulation Mode: a click on an **interactive control area** (switch,
  button, pot, instrument control) operates it. Anything else behaves as in Design Mode:
  select, drag, wire. Control areas are declared per model as symbol-local rectangles, so they
  rotate, mirror and scale with the part (`orientTransform`).

### 9.3 Parameter changes without restart

`ParamChange = { element, key, value }`. Each `Device.set` answers `restamp` (cheap: rebuild
`A0`/`b0` and re-solve from a warm start) or `reload` (the device changed shape). The client
coalesces changes: while a solve is in flight, newer changes replace older ones and only the
latest is sent.

### 9.4 Rendering simulation output

- Instrument displays (live readings), LED glow, probe tags and highlighted nets are drawn in a
  **sim overlay layer** above the scene.
- To avoid double drawing, `SceneOptions` gets an optional `liveInstruments?: Set<string>`. Its
  instances skip the illustrative display content in the editor only, in the same way as
  `imageHref`. Exports never pass it.
- Exports during simulation (D13), proposal: exports always show the **document** (illustrative
  values), exactly as V1. A later option "include live readings" would explicitly render a
  snapshot.

---

## 10. Web Worker communication

```ts
// main → worker
type ToWorker =
  | { t: 'hello'; protocol: 1 }
  | { t: 'load'; rev: number; circuit: CircuitSpec }
  | { t: 'update'; rev: number; changes: ParamChange[] }
  | { t: 'op'; rev: number }                                     // M2
  | { t: 'tran-start'; rev: number; opts: TranOptions }          // M3
  | { t: 'tran-stop' }
  | { t: 'dispose' };

// worker → main
type FromWorker =
  | { t: 'ready'; protocol: 1; backend: 'mna' }
  | { t: 'loaded'; rev: number; diagnostics: Diagnostic[] }
  | { t: 'op'; rev: number; result: OpResult }                   // Float64Arrays transferred
  | { t: 'samples'; rev: number; t0: number; dt: number; channels: Float64Array[] }   // transferable
  | { t: 'error'; rev: number; message: string };
```

- **Revisions:** every message carries the document revision. The main thread drops any result
  whose `rev` is not the latest, so results from an older circuit are never shown.
- **Coalescing:** at most one request is in flight and one pending (the latest).
- **Hang guard:** if a request takes more than 2 s (iteration caps should prevent it), the client
  calls `worker.terminate()`, starts a new worker, re-loads and reports "The simulation took too
  long and was restarted."
- **Bundling:** `new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })`.
  Vite emits it under the configured base, so it works for `/EIM-Schematic-Lite/`,
  `/schematiclite/` and `/` (to be verified with `npm run preview` and `build:eim` in M2).
- **Tests:** the worker's handler is a pure function `handle(msg, backend) → FromWorker[]`.
  Vitest runs it in-process, and the worker file is only a thin `onmessage` adapter.

---

## 11. Project-file compatibility

| Change | When | Effect on V1 opening a V2 file | Effect on V2 opening a V1 file |
|---|---|---|---|
| none (M1) | M1 | — | — |
| `SymbolDef.sim` in embedded official definitions | M2 | `parseSymbolDef` drops it, so the part draws exactly as before | old definition without `sim`: D9 |
| optional config fields: `waveform`, potentiometer `wiper`, schematic switch `switchPosition` (D10) | M2/M3 | `parseInstrumentConfig` drops unknown keys; the drawing is unchanged | absent = default |
| simulation results, probes, scope view | never | — | — |

Policy (D14): **keep `SCHEMA_VERSION = 1`** and add only optional fields that V1 ignores
safely. A V2 file then opens in V1 and draws the same, losing only simulation settings. Bump the
schema only if a V2 field would be **mis-read** by V1. Each new field gets a round-trip test
(save → load → equal) and a "V1 parser ignores it" test.

---

## 12. Keeping V1 behaviour unaffected

### 12.1 Code boundaries

- **No changes** to `editor/geometry`, `editor/tools` or the import code, except moving
  `UnionFind` (re-exported, with an unchanged API).
- `renderScene`: only new *optional* `SceneOptions` fields, with the default output byte for
  byte identical.
- `SymbolDef.sim`: optional data. Built-in definitions gain a field that the renderer and the
  tools never read.
- The store gains a separate `sim` slice. `commit` and history are unchanged.
- `src/sim` is reached only through a dynamic `import()` from the Run button. The V1 bundle
  size and start-up are unchanged (verified with the build size report).
- No new single-key shortcuts in Design Mode. Run and Stop use the toolbar button. Any shortcut
  added later must not take a letter from the KiCad set.

### 12.2 Regression guard (added before any V2 feature)

- **Golden exports:** a set of fixture projects (schematic, breadboard, instruments, shapes,
  tables, images, equations) is rendered to SVG with the v0.9.12 code and stored. A test renders
  them with the V2 code and requires **byte-identical** output.
- The full V1 test suite stays green on every commit to `develop/v2`.
- `e2e/acceptance.mjs` and `e2e/module-qa.mjs` run unchanged against the V2 build before any
  merge.

---

## 13. Performance

| Item | Target | How |
|---|---|---|
| Netlist extraction | < 5 ms for 300 parts / 1000 wires | union-find, `WireIndex`, one pass over points; main thread |
| DC solve, warm start | < 5 ms for 60 unknowns | dense LU, cached static stamps, no allocation in loops |
| DC solve, cold with fallbacks | < 100 ms typical | gmin / source stepping only on failure |
| Control → display latency | < 50 ms | coalescing, warm start, overlay-only redraw |
| Transient (M3) | ≥ 20 k steps/s for 30 unknowns in the worker | preallocated arrays, LTE control, sweep-sized chunks |
| Scope panel | 30–60 fps | canvas 2D, transferable sample buffers, decimation to pixel width |
| V1 start-up | unchanged | lazy import of `src/sim` |

The editor scene is not re-rendered for simulation output. Only the sim overlay changes, at the
display refresh rate.

---

## 14. Test strategy

1. **Values:** the parser table (valid, invalid, RKM, `M`/`m`, units, ranges).
2. **Netlist:** rules R1–R11 one by one. Invariants against `junctionDots` and `danglingEnds` on
   all existing test documents. The LTspice fixture cross-check (§5.6). Determinism (same doc →
   same net keys).
3. **Linear algebra:** LU against known systems, singular detection, pivoting cases.
4. **Models:** each `stampNonlinear` is checked against a **finite-difference Jacobian**, which
   catches sign and derivative bugs. LED Vf at 20 mA per colour. Zener breakdown.
5. **Circuits with analytical answers:** divider, Wheatstone bridge, superposition, Thévenin,
   LED + resistor (solved independently by bisection), diode clamp, potentiometer sweep.
6. **Reference fixtures from ngspice:** a dev-only script (`scripts/sim-reference.mts`, not a
   dependency, not run in CI) runs a locally installed ngspice and stores reference results as
   JSON. CI compares against the stored JSON with tolerances.
7. **Properties:** random resistor and source networks: the KCL residual, power balance
   (Σ P = 0) and reciprocity hold.
8. **Instruments:** VEGO loading of a 10 MΩ divider (the reading must show the real loading
   error), ammeter in parallel → fuse, Ω on a powered circuit → error, MEGO CV → CC transition on
   a short, OFF behaviour.
9. **Worker protocol:** in-process tests: stale revisions dropped, coalescing, hang restart
   (fake backend).
10. **V1 regression:** golden exports (§12.2) plus the existing suite.
11. **E2E (Edge, `e2e/`):** acceptance experiment 1 (§15.2), scripted. Screenshots for review.

---

## 15. Milestones, complexity and risks

> **Milestone order revised in §20.2.**

Complexity: S ≈ a few days, M ≈ 1–2 weeks, L ≈ 3–5 weeks, XL ≈ 6+ weeks of focused work.

### 15.0 Milestone 0: guard rails (S)

V1.0.0 release (D1). Push `develop/v2` (D2). CLAUDE.md "Product constraints" rewritten for V2
on `develop/v2` only (D3). Golden-export regression tests. Move `UnionFind`.

### 15.1 Milestone 1: electrical connectivity (M)

1. Netlist types, extractor, rules R1–R11, invariants (§5).
2. Diagnostics catalogue (§5.4) with student-facing messages.
3. Net highlighting (overlay) and a diagnostics panel.
4. LTspice cross-check.

Acceptance: the invariant tests pass on every test document. Highlighting a net in the fixture
projects shows exactly the wires a student would expect. V1 golden exports are unchanged.

### 15.2 Milestone 2: DC simulation with MEGO and VEGO (L)

1. `values.ts`, `ModelDef` / `Device`, `SymbolDef.sim` with validation, binding with the D9
   fallback.
2. MNA assembly, LU, Newton with limiting and the fallback ladder, islands and references,
   topology checks.
3. Models: R, pot, SPST, SPDT, pushbutton, Vdc, Idc, diode family, LED.
4. Worker, protocol, client, Run/Stop, `sim` slice, status bar.
5. MEGO model and controls, VEGO model, controls and display. **Blocked on D12 facts.**
6. Probes, LED glow, interactive switches, buttons and pots.

**Acceptance experiment 1:** MEGO → R1 + R2 divider → VEGO (V) across R2. Changing the MEGO
voltage (3–24 V) or R1/R2 updates VEGO within 50 ms and matches V·R2/(R1+R2), corrected for
VEGO's input resistance, to the displayed digit. Extra checks: switching VEGO to mA in parallel
blows the fuse with the explanation; Ω mode on the powered divider shows the "power off"
message.

### 15.3 Later milestones (outline)

| Milestone | Size | Key work |
|---|---|---|
| M3 Dynamic | XL | transient engine (§7.5), C / L models, Zoolark FG + scope + panel, time pacing, `waveform` field. **Acceptance 2:** Zoolark FG → RC low-pass → CH1 input, CH2 output; amplitude and phase match theory at f = fc (−3 dB, −45°) |
| M4 Analog | L–XL | diode bridge rectifier, BJT (Ebers–Moll / simplified Gummel–Poon), MOSFET (level-1 with fetlim), op-amp (macro model: gain, GBW, rail limits; LM358 parameters), NE555 (behavioural: comparators, flip-flop, discharge) |
| M5 Breadboard | M | board internal connections as data (§16.1), `physicalRules`, `sim` on breadboard parts, LED glow on physical LEDs, instruments unchanged |
| M6 Verification | M | schematic island ↔ breadboard island matching (by reference designators), `comparePartitions` → "row 12 joins R1 and R2, but in the schematic they aren't connected"; official experiments as read-only templates |

### 15.4 Technical risks

| Risk | Impact | Mitigation |
|---|---|---|
| Missing instrument specifications (D12) | Wrong instrument behaviour would teach wrong habits | Block those features until confirmed; never invent values |
| Newton non-convergence on unusual student circuits | "Simulation failed" frustrates students | Limiting, fallback ladder, warm starts, a clear culprit message; stress fixtures from real student mistakes |
| Ideal elements produce singular matrices (parallel sources, floating parts) | Crashes or nonsense | Topology checks before solving, gmin, explicit messages |
| Netlist and editor visuals disagree | Students see a dot but no connection | The invariant tests of §5.2; one shared point index |
| Old projects with embedded old definitions | Parts silently unsimulated | D9 fallback plus an explicit info diagnostic |
| Real-time transient performance on low-end school laptops | Sluggish scope | Worker isolation, decimation, adaptive pacing, sweep-based rendering |
| Scope creep toward a general SPICE | Delays the lab vision | Model set tied to the EIM experiment list; the ngspice path stays a backend option |
| Click conflicts between editing and controls in Simulation Mode | Accidental edits | Explicit control areas, hover cursor change, undo still available |
| Accuracy expectations ("why 4.98 V, not 5 V?") | Confusion | That is the real loading effect; the VEGO info panel explains it (teaching moment) |

---

## 16. Future paths

### 16.1 Breadboard simulation (M5)

- Add the internal connections to the **single source of hole data** (`breadboardLayout`),
  exposed as `sim.internal` groups generated from it:
  - terminal strips: column c, rows A–E as one group and F–J as another;
  - rails: per rail prefix, either the whole length or split in the middle for full-size boards
    [spec: EIM boards' rail continuity, the typical source of student errors].
- `physicalRules`: breadboard holes join their group; hole coincidence works exactly like pin
  coincidence (R6). Jumpers are wires (already covered). Stretched leads already move pins
  (`instancePins`).
- Breadboard parts get `sim` bindings to the same models as their schematic counterparts
  (`bb-resistor` → `resistor`, etc.), so one model serves both views.
- Instruments are identical in both views, because they are the same components.

### 16.2 ngspice-WASM backend

- `NgspiceBackend implements SimBackend` builds a SPICE deck from `CircuitSpec` via each
  model's `toSpice`. Instruments map to SPICE primitives: MEGO = V source + R + a behavioural
  limiter (B-source); VEGO = R or shunt; the FG = SIN / PULSE / PWL sources.
- It is loaded lazily, like MathJax, because of its size (several MB). The licence of the WASM
  build in use is checked before adoption.
- It is selected per session ("accurate engine") or used for cross-checking in tests. The
  editor, protocol and instruments do not change.

---

## 17. Decisions that need your approval

**Release and process**

- **D1.** Release 1.0.0 = v0.9.12 with a version bump and CHANGELOG only. This deploys both
  sites with identical behaviour. Plus `stable/v1.0.0`. Alternative: a different wording or
  timing.
- **D2.** Push `develop/v2` to origin as a backup. This triggers no deployment (verified in both
  workflows).
- **D3.** Rewrite CLAUDE.md "Product constraints" for V2 on `develop/v2` only: simulation,
  netlists and connectivity checks become in scope, while MCU emulation, protocols, PCB and
  third-party module simulation stay out.

**Architecture**

- **D4.** One extraction core with schematic and physical rule modules (§4.2), instead of two
  fully separate builders. Islands are simulated independently.
- **D5.** Net naming: labels with the same text join, case-sensitive with a `label-case` warning.
  Power symbols only name nets and never supply voltage; a `VCC` net with no source gets a
  warning.
- **D6.** Pins touching pins directly (no wire) are connected, with an info diagnostic.
- **D7.** Unsupported parts with connected pins: run the simulation with them treated as
  **open** (unconnected) plus a visible warning badge (proposal), **or** refuse to run.
- **D8.** Unknown part numbers (e.g. a diode value `BAT54`): treat as **not simulated** until
  added to the table (proposal), **or** use a clearly labelled "generic silicon diode" with a
  warning. Also approve the LED colour Vf table (§6.4).
- **D9.** Old embedded official definitions: borrow the current library model only when the pin
  ids and positions are identical (§6.2).
- **D14.** Keep `SCHEMA_VERSION = 1`, with additive optional fields only.

**Simulation Mode experience**

- **D10.** Which changes in Simulation Mode are **document edits** (undoable, saved) and which
  are **session-only**? Proposal:
  - Document: settings that are already in the drawing or its config, i.e. MEGO voltage, VEGO
    mode, Zoolark FG settings, component values, switch positions and potentiometer wiper
    position (new optional fields).
  - Session: momentary or physical states, i.e. push button held, MEGO power ON/OFF, fuse
    state, probes and scope view.
- **D11.** Editing the drawing while the simulation runs is **allowed**, with live re-extraction
  (proposal). Alternative: the drawing is locked while running.
- **D13.** Exports during simulation show the document's illustrative values (V1 behaviour). Live
  readings come later as an explicit option.
- **D15.** Transient time pacing: real time for slow signals, sweep-based for fast ones, with the
  scale shown in the status bar.
- **D16.** VEGO A-jack realism: the shunt is always present (realistic and teaches a common
  mistake) or open outside the A / mA modes (simplified).

**Product facts needed from EIM (D12), blocking the instrument models**

| Instrument | Facts needed |
|---|---|
| MEGO | output resistance; current limit (fixed or adjustable?); are terminals 1/2 and 3/4 the same output or two channels?; can it sink current?; what the display shows in CC and OFF |
| VEGO | which red terminal is V/Ω and which is A/mA (and is the centre COM?); input resistance in V; shunt values and fuse ratings for mA and A; maximum ranges; Ω test current and voltage per range; error codes shown; AC modes? |
| Zoolark | amplitude meaning (Vpp or peak) and ranges; frequency range; DC offset range; output impedance; output limits; scope input impedance and range; are all GND pins common (and earth-referenced?); `+5V`, `−5V`, `3.3V` current limits; what `DC` and `PWM` provide |
| Breadboards (M5) | rail continuity of EIM's boards (continuous or split in the middle) |

Until a fact is confirmed, the corresponding behaviour is not implemented. Nothing is filled in
with a "typical" value without your approval.

---

## 18. Decision record (approved 2026-12-18)

The overall design and architecture are approved, with these decisions:

| # | Decision |
|---|---|
| D1 | Done: v1.0.0 released (= 0.9.12 behaviour), `stable/v1.0.0` created, all earlier tags and `stable/*` branches kept; both sites verified. |
| D2 | Done: `develop/v2` pushed as a backup. V2 stays isolated from `main` and is never deployed without approval. |
| D4 | Approved: one connectivity core with separate schematic and breadboard rule modules. |
| R2/D6 | Connectivity follows the **complete editor rules**, not dot visibility: end-to-end and wire-to-pin connections are valid without junction dots; pin-to-pin contact connects. |
| D7 | Unsupported components are clearly reported; incomplete circuits are never presented as valid results. |
| D8 | Unknown component models are never guessed. |
| D9 | Existing projects, artwork, pin identities and wire connections are preserved. |
| D10 | Persistent parameters (MEGO voltage, VEGO mode, Zoolark settings, component values, switch and potentiometer positions) are normal undoable document edits. Button presses, instrument power during an experiment, readings, LED brightness and waveforms are runtime state. |
| D11 | Live parameter changes during simulation; structural edits re-validate connectivity and recalculate. |
| D12 / D16 | EIM supplies the MEGO / VEGO / Zoolark specifications; nothing hardware-specific is guessed. Generic architecture work is not blocked; models are marked `fidelity: 'ideal'` (educational) or `'eim-verified'` (built from EIM specifications only). |
| D5, D13, D14, D15 | As proposed (§17). |

## 19. Milestone 1 implementation notes

- `src/sim/netlist/`: `extract.ts` (core + `schematicRules`, rules R1–R10 in its header),
  `diagnostics.ts`, `identity.ts`, `query.ts` (anchors → nets), `types.ts`, `unionFind.ts` (shared
  with the LTspice importer, whose behaviour is unchanged).
- `src/sim/ui/`: `netUi.ts` (cached extraction per document snapshot, highlight / focus actions),
  `NetOverlay.tsx`, `ConnectionsPanel.tsx`, `NetChip.tsx`. Store: `netHighlight`,
  `connectionsOpen` (session only).
- `src/sim/engine/interfaces.ts`: types only (backend, models, fidelity) for Milestone 2.
- Deviation from §12.1: the connectivity code (~20 KB) is loaded statically because net
  highlighting and diagnostics are Design Mode features. The solver and models (Milestone 2+)
  remain lazily loaded.
- Diagnostics added beyond §5.4: `floating-wires` (one item per wire group that reaches no part,
  replacing per-end items), `unresolved-symbol`, `duplicate-pin-id`, `unconnected-part`.
  `no-ground`, `power-name-no-source` and `unsupported-connected` need models: Milestone 2.
- Tests: `src/sim/netlist/netlist.test.ts` (rules, identities, diagnostics; invariants against
  `endpointInfo` / `danglingEnds` on every example and review project; cross-check with the
  LTspice source connectivity of every cleanly imported fixture), `src/regression/v1Golden.test.ts`
  (114 byte-identical export hashes), `e2e/connectivity.mjs` (browser check).

## 20. Revised priorities (2026-12-18)

### 20.1 Direction

1. **Schematic simulation comes first, independently of MEGO, VEGO, Zoolark and the breadboard.**
   The engine is developed and validated with generic ideal voltage and current sources, passive
   components, voltage / current probes and a generic waveform viewer. The target is a
   lightweight, educational LTspice-like schematic simulator.
2. The missing EIM instrument specifications **do not delay** anything: none are needed for the
   generic simulator.
3. **Instruments are idealized functional educational models, not digital twins.**
   - **MEGO:** an adjustable ideal DC voltage source.
   - **VEGO:** an ideal voltmeter, ammeter and ohmmeter with interactive measurement modes.
   - **Zoolark:** an ideal waveform generator and a dual-channel waveform viewer.

   Only the **official EIM documentation** is used, for basic operating ranges (e.g. MEGO 3–24 V),
   terminal definitions and user interaction. Not modelled: internal circuitry, battery discharge,
   ADC inaccuracy, ripple, conversion efficiency, detailed fuse behaviour, or any other
   hardware-specific non-ideality.
4. Instruments do include **basic educational warnings**: incorrect connections (an ammeter across
   a source, an ohmmeter on a powered circuit, a short across an ideal source) and out-of-range
   settings or measurements (OL).
5. This **replaces D12 and D16**: no hardware specification is required. Only the official
   documentation's ranges and terminal roles (for example which VEGO terminal is COM, V/Ω or
   A) are needed, and only when the instruments are built.

### 20.2 Revised milestones

| Milestone | Content | Acceptance |
|---|---|---|
| **M1** Connectivity | done (§19) | — |
| **M2** DC schematic simulation | MNA solver in a Web Worker, Run / Stop, ideal DC voltage and current sources, resistor, potentiometer, switches, push button, diode family, LED; **voltage probe** (net to ground, or between two nets) and **current probe** (through a two-terminal part); unsupported-part reporting; educational error messages; live parameter changes | Divider: a 5 V ideal source with R1 = R2 = 10 k reads 2.500 V at the midpoint; editing the source or a resistor updates the probe immediately; LED + resistor current matches the model within 1 % |
| **M3** Transient + waveform viewer | capacitors, inductors, ideal waveform sources (sine, square, triangle, pulse), transient analysis, **generic waveform viewer** (probes plotted against time, cursors, time/div, V/div, auto-scale, frequency and Vpp readouts) | RC low-pass driven by an ideal sine source: input and output plotted; at f = fc the output is −3 dB and −45° |
| **M4** Analog electronics | BJT, MOSFET, op-amp, NE555; rectifiers, amplifiers, oscillators | reference circuits match an independent simulator within tolerance (LTspice, run locally: §23.5) |
| **M5** Virtual Lab instruments (idealized) | MEGO = wrapper around the ideal adjustable DC source; VEGO = ideal meter (V: infinite impedance, A: zero impedance, Ω: ideal test source) on probe logic; Zoolark = ideal generator + 2-channel view of the M3 viewer; interactive controls on the artwork; educational warnings | functional checks per instrument; ranges and terminals from the official documentation |
| **M6** Breadboard simulation | strips and rails, seated parts, leads, jumpers; the same models and instruments | as §16.1 |
| **M7** Educational verification | schematic ↔ breadboard comparison, official experiments | as §15.3 (M6) |

Consequences for the architecture, already compatible:
- The instruments are **compositions of generic elements** (an ideal source plus controls; an ideal
  meter = probe logic plus an ideal 0 Ω or ∞ Ω element). They need no special engine support,
  only the `ModelDef` interface and a display.
- **Model fidelity:** `ModelFidelity` is `'ideal'` (every generic educational model) or
  `'eim-instrument'` (an idealized functional model of an EIM product, whose ranges, terminals and
  interaction come from the official documentation). There is no hardware-level fidelity level.
- Probes and the waveform viewer are generic simulation UI: they belong to M2 / M3 and later
  serve the instrument displays.

### 20.3 Probe design (for M2)

- **Voltage probe:** anchored to a `NetAnchor` (§5.5), optionally with a reference anchor
  (differential). The default reference is the island's ground / reference node (§7.3).
  Hovering a wire or pin in Simulation Mode shows its voltage; a click pins a probe.
- **Current probe:** anchored to a two-terminal component (current through it, with the sign
  defined from pin 1 to pin 2 and an arrow drawn), or to a wire segment where the wire carries
  a single branch current (M3).
- Pinned probes feed the M3 waveform viewer. Whether pinned probes are saved in the project
  (like LTspice plot settings) or are session-only is decided at the start of M2 (D17).

## 21. Milestone 2 implementation notes (DC schematic simulation)

Decision D17 (2026-12-18): **temporary probes** (hover readings) save nothing; **pinned probes**
save the measurement location and display preferences (name, colour) in the project, so a
teacher can prepare a file. Calculated values are never saved.

### 21.1 Pipeline

`extractNetlist` (M1) → `compileDc` (`src/sim/models/compile.ts`) → `solveDc`
(`src/sim/engine/dc.ts`, in a Web Worker through `src/sim/worker/client.ts`, in-process where
workers are unavailable) → `finishDc` (`src/sim/analyze.ts`). Compile and analysis run on the main
thread (they need the netlist and are fast); only the solve crosses the worker boundary, as a
plain `DcCircuit`. While running, every document change schedules a recompute; solves are
coalesced (one in flight, the newest document next) and warm-started from the last solution by
stable node key (net key).

The `Device` / `ModelDef` contracts of §9 are not used yet: for DC every model compiles directly
to four primitives (R, V, I, D). They stay the target for transient analysis (M3).

### 21.2 Models (all fidelity `ideal`)

| Symbol | Model | Notes |
|---|---|---|
| resistor (US / IEC) | R | value > 0 |
| potentiometer | 2 × R | `config.wiper` 0–100 % from pin 1, default 50; ends ≥ 1 mΩ |
| SPST switch / push button / SPDT | R_ON = 1 mΩ when closed | `config.switchClosed`, pressed while held, `config.switchThrow` |
| capacitor | open at DC | value checked |
| inductor | 1 mΩ at DC | value checked |
| diode, Schottky | Shockley + Rs | 1N4148 / 1N914 (Is 2.52 nA, N 1.752, Rs 0.568 Ω), 1N4001–7 (14.11 nA, 1.984, 33.9 mΩ), 1N5819 (31.7 µA, 1.373, 51 mΩ) |
| Zener | Shockley + breakdown + 5 Ω | value = Zener voltage at 5 mA (1–200 V) |
| LED | Shockley, N 2, Rs 10 Ω, Is fitted | colour from the value or the instance colour: red / orange 2.0 V, yellow 2.1, green 2.2, blue / white 3.1, purple 3.2 V at 20 mA; brightness = I / 20 mA (0–1) |
| battery, DC voltage source | V | |
| current source | I | arrow towards pin 1 |
| pin header / connector | none | joins what is wired to each pin |

Anything else connected to a circuit is reported as unsupported. Power symbols name nets and
supply nothing (an info message says so when nothing drives the net).

### 21.3 Error scope and messages

A **cluster** is a set of parts joined through nets other than GND. Clusters that share only the
ground net are independent at DC, so each is checked and simulated on its own: an unsupported
part, an unreadable value, a source shorted by a wire, a loop of voltage sources or a current
source without a path stops only its cluster. Floating groups (no DC path to GND or a source)
are warnings with no values; without any GND the − terminal of the first source is the
reference (info). After solving: a source above 10 A is a short circuit (error), an LED above
30 mA or more than 5 V in reverse is a warning. A solver failure shows no numbers.

### 21.4 Verification

- `src/sim/dc.test.ts`: value parsing; LU and Newton against independent solutions; the M2
  acceptance divider (2.500 V); series / parallel; 25 random resistor networks with two sources
  checked for KCL at every node, Ohm / KVL per resistor and power balance; potentiometer sweep;
  1N4148 / 1N4001 / Zener / LED circuits (LED Vf per colour within 20 mV at 20 mA; LED + resistor
  current within 1 % — in fact 1e-6 — of a bisection solution); switches, buttons, SPDT; every
  diagnostic.
- `src/sim/probes.test.ts`: probe toggling, labels, round trip, pruning, no values in files,
  settings round trip, bindings vs. symbol pins.
- `src/sim/examples/examples.test.ts`: the eight `examples/v2` projects read their documented
  values.
- `e2e/sim.mjs` (Edge, production build): 44 checks — Run / Stop, live edits and undo, hover
  readings, the Probe tool, switch clicks (undoable), held push buttons (not document data), the
  SPDT, the potentiometer slider, LED glow, the mistakes example, and that the rendered scene
  (= exports) is unchanged while simulating.
- V1 golden test unchanged.


## 22. Milestone 3 implementation notes (transient simulation)

### 22.1 Pipeline and settings

`extractNetlist` → `compileDc` (unchanged; it now also emits C, L and waveform V elements) →
`solveTran` (`src/sim/engine/tran.ts`, in its own Web Worker, `worker/tranWorker.ts` through
`tranAsync`) → `finishTran` / `snapshotAt` / `probeTrace` (`src/sim/transient.ts`). The analysis
and its settings are document data, `doc.simSetup` (analysis, stop, maxStep, start), undoable and
saved only when not default. The waveforms, cursors and zoom are session state.

A transient run starts 150 ms after the last change; a newer change terminates the worker (the
run stops at once) and starts again. A change that leaves the compiled circuit, its node keys and
the settings identical (a probe, a label text, moving parts) keeps the finished waveforms.

### 22.2 Numerical method

- Companion models: capacitor TR g = 2C/h, i_eq = −(g·v_n + i_n); BE g = C/h, i_eq = −g·v_n.
  Inductor TR g = h/2L, i_eq = i_n + g·v_n; BE g = h/L, i_eq = i_n. Stamped through the DC
  Newton (`newton(…, { reactive, t })`), so diodes work unchanged.
- Trapezoidal rule, with a backward-Euler step at t = 0 and after every waveform corner (where
  the derivative jumps), which avoids the trapezoidal ringing after discontinuities.
- Time step: the local truncation error h³/12·x‴ of every capacitor voltage and inductor
  current, x‴ from third divided differences; tolerance 1e-4 relative to the running peak plus a
  small absolute floor; rejected steps shrink by the cube-root rule, accepted ones grow up to 2×,
  never above maxStep. Newton failure divides the step by 8; below a minimum step the run stops
  with "no convergence at t = …". Every waveform corner is hit exactly (`circuitBreakpoints`).
- Automatic settings: stop = 5 periods of the slowest source (plus its delay), else 10 ms;
  maxStep = stop / 1000 and ≤ shortest period / 200. At most 200 000 points: beyond that the run
  stops with an error naming the time reached and suggesting a shorter duration or a larger
  maximum step; the points so far are shown.
- Initial state: the DC operating point at t = 0 (capacitors open, inductors 1 mΩ, sources at
  their t = 0 value), or 'zero' (capacitors discharged, inductor currents 0).
- Edges of "instant" waveforms (square, pulse without rise / fall) last 10⁻⁶ of a period, so the
  source is a continuous function and the solver steps onto both ends of each edge.

### 22.3 Waveform sources (fidelity `ideal`)

| Symbol | Model | Parameters (`config.wave`, defaults) |
|---|---|---|
| Sine Voltage Source | vsine | amplitude 1 V (peak), offset 0, frequency 1 kHz, phase 0°, delay 0 |
| Square Wave Source | vsquare | amplitude 1 V, offset 0, 1 kHz, duty 50 %, delay 0 (offset ± amplitude) |
| Triangle Wave Source | vtriangle | amplitude 1 V, offset 0, 1 kHz, duty (rising part) 50 %, delay 0 |
| Pulse Voltage Source | vpulse | low 0 V, high 5 V, 1 kHz, duty 50 %, delay 0, rise / fall 0 (= edge) |

Invalid values (frequency ≤ 0 or > 1 GHz, duty outside 1–99 %, negative delay, rise + fall not
shorter than the period …) are `sim-value` errors that stop the source's cluster. In DC analysis a
waveform source uses its value at t = 0 and an info message (`sim-wave-dc`) says so.

### 22.4 Viewer and measurements

- One trace per pinned probe (voltage: net minus optional reference net; current: the part's DC
  reading convention). Voltages on the left axis, currents on the right; each axis auto-scales to
  its visible traces (1-2-5 per division) unless V/div or A/div is set. 10 × 8 divisions.
- Drawing decimates to at most two points (min and max) per pixel column, so peaks survive.
- Cursors snap to computed time points, so the viewer and the schematic (probe tags, hover,
  panel, which show cursor A, else the end) display the same computed values.
- Measurements over A–B (both set) or the visible time: peak-peak, min, max, time-weighted
  average and RMS, frequency from rising mid-level crossings (10 % hysteresis) — reported only
  when the crossings are evenly spaced and the signal repeats (y(t + T) ≈ y(t) within 5 % of
  peak-peak), never for a ringing or settling signal.
- Ratings are checked over the whole run: a source above 10 A at any time (short circuit), an LED
  above 30 mA or 5 V reverse, each message naming the time of the worst case.

### 22.5 Verification

- `src/sim/tran.test.ts`: waveform values, breakpoints, validation and summaries; RC charging
  (max error < 2 mV of 5 V) and current; RC from the operating point; RC charge / discharge by a
  pulse; RL current and voltage; RC low-pass and high-pass with a sine against the exact solution
  including the start-up term; series RLC under-, critically and over-damped against the closed
  forms (< 3 mV of 1 V; measured 0.07 % / 0.006 % / 0.0006 %); a nearly lossless LC keeps its
  amplitude and frequency; a half-wave rectifier against Vp − Vf and I / (f·C); automatic settings;
  exact corner steps; snapshots; the point limit and error messages; measurements.
- `src/sim/tranUi.test.ts`: 1-2-5 scales, interpolation, decimation, value entry, dialog drafts,
  `simSetup` / `config.wave` / `hidden` round trip and sanitising.
- `src/sim/examples/examples.test.ts`: examples 09–15 measure their documented values.
- `e2e/transient.mjs` (Edge, production build): 52 checks — analysis selector, background run and
  progress, traces, cursors and their link to the schematic, zoom / pan / fit, trace visibility and
  duration as undoable document data, live reruns on edits, the waveform dialog, DC mode with
  waveform sources, the point-limit error, responsiveness during a long run (main thread lag
  < 250 ms; measured 7 ms) and cancellation, and that the scene (= exports) is unchanged.

## 23. Milestone 4 implementation notes (analog electronics)

### 23.1 Engine: nonlinear devices

`engine/devices.ts` adds multi-terminal elements to the MNA element list (plain data, so they
cross the worker boundary): `Q` (BJT, terminals c b e), `M` (MOSFET, d g s), `OA` (op-amp,
in+ in− out V+ V− and an internal node x), `T` (555, vcc gnd trig thr cv rst out dis) and `P` (a
current probe on one device terminal, for readings). One generic stamp serves them all:
`deviceStamp` returns the current into every terminal and the Jacobian, and Newton stamps
`G[r][c] += ∂I/∂v`, `b[r] −= I − Σ ∂I/∂v · v`. Series resistances (Rb, Rc, Re, Rd, Rs), the
MOSFET body diode, the op-amp compensation capacitor and the 555 divider and supply current are
ordinary R / D / C elements created by the compiler, so DC and transient handle them unchanged.

Convergence aids: pnjlim on the BJT junction voltages, a ±2 V step limit on Vgs, and for the
op-amp and the 555 a bound on the input difference and the output drive per iteration (starting
inside the linear window), so Newton never jumps between two saturations. A solution is accepted
only when every control voltage equals the voltage it was linearised at (within 1 µV), diodes
included: a limited step that happened to give a small update is not convergence.

### 23.2 Models (fidelity `ideal`, parameters in `models/catalog.ts`)

- **BJT:** Gummel–Poon DC subset — transport current with forward / reverse gain, Early voltage
  (Vaf) and high-injection knee (Ikf); no capacitances, no breakdown. Parameters are those of the
  manufacturers' published SPICE models (2N3904, 2N3906, 2N2222, BC547B, BC557B).
- **MOSFET:** square law with LTspice's VDMOS conventions (`Id = Kp (Vov·u − u²/2)(1 + λ Vds)`,
  `u = min(mtriode·Vds, Vov)`), symmetric in d / s, plus Rd, Rs and the body diode. Parameters
  from the manufacturers' VDMOS models; the 2N7000 from the onsemi datasheet typical values
  (no manufacturer model in that form).
- **Op-amp:** a transconductance stage `gm = 2π·GBW·C` saturating at `SR·C` (so the slew rate
  is exact) into node x with `r0 = A0 / gm` and `C` (1 nF) to V−: open-loop gain A0, one pole
  at GBW / A0. The output stage drives towards x, smoothly limited to [V− + Vol, V+ − Voh], through
  10 Ω, with tanh source / sink current limits; supply currents include Iq and the load current.
  The supplies are real pins (V+ / V− must be connected, and not to the same net). Datasheet
  typical values: LM358, TL072, LM741 (TI), MCP6002 (Microchip).
- **555:** functional model. Divider 3 × 5 kΩ (CV usable), trigger comparator (TRIG ≤ CV / 2 sets),
  threshold comparator (THR > CV resets; trigger wins), RESET below 0.7 V dominates, latch `q`; output high = VCC −
  1.4 V through 3 Ω, low = 0.05 V through 7 Ω; discharge 15 Ω to GND while q = 0; supply current
  through 1.67 kΩ. The latch is held fixed during each Newton solve.
- **Ratings** (`deviceReadings.ts`): Vce / Ic, Vds / Id, op-amp supply range and current limit,
  555 supply range and output current; transient runs report the worst case and its time.

### 23.3 The 555 latch in time

DC: fixed-point iteration over latch states; a cycle means the circuit oscillates — info
`sim-timer-dc`, one state shown. Transient: after every accepted step the comparators are
evaluated; if the latch would change, the crossing time is interpolated and the step retaken so
it ends within `max(stop·10⁻⁷, 4·hmin)` of the crossing; then the latch flips and integration
restarts with backward Euler and a small step (as after a source corner). A run containing a 555
starts discharged unless the user chooses the operating point.

### 23.4 Compiler and UI

New models `npn pnp nmos pmos opamp timer` (`SIM_BINDINGS`); unknown part numbers are errors;
required pins (gate, op-amp inputs and supplies, 555 VCC / GND / TRIG / THR / RESET) must be
connected. The 3-pin `opamp` / `comparator` symbols stay unsupported with a hint to the new
`opamp_supply` symbol (pins 2 −, 3 +, 1 OUT, 8 V+, 4 V−). Device states are shown as chips (inside
the body for the 555, whose bottom carries a pin and its value).

### 23.5 Verification

- `src/sim/analog.test.ts` (21 tests): Jacobians against finite differences; the Early factor;
  op-amp gains (inverting, non-inverting, follower), supply current, saturation levels (LM358
  3.5 V on 5 V, MCP6002 4.975 V), the LM741 25 mA limit with its warning, the slew rate
  (0.5 V/µs), the closed-loop time constant (TL072, gain 11: τ = 11 / (2π·3 MHz)); missing supply
  and the 3-pin hint; the 555 period from the model's own equations (within 0.2 %), the
  monostable width ln 3·RC (within 0.3 %), the DC oscillation info and a long 47 µF run.
- **Independent reference:** `scripts/ltspice-reference.mjs` runs LTspice 26.2.1 (installed
  locally, batch mode) on netlists written by the script, with the same parameters as inline
  `.model` lines (and LTspice's own NE555 subcircuit by name), and stores only the measured
  numbers in `src/sim/fixtures/ltspice-reference.json`. No LTspice model or library file is
  copied or redistributed. Agreement: BJT / MOSFET DC operating points (CE bias, switch, PNP,
  BC547B, BC557B, 2N7000, 2N7002, IRF530, BSS84, body diode) within 0.01 %; CE amplifier
  transient within 2 mV; Sallen–Key low-pass within 0.5 % (Q = 0.742); 555 astable period within
  1.5 % and monostable width within 1 % (LTspice's NE555 is a transistor-level model, ours
  functional).
- `src/sim/examples/examples.test.ts`: examples 16–24.
- `e2e/analog.mjs` (Edge, production build): 32 checks — readings and device states, live
  reruns, the LED, rating warnings, unknown part numbers, the oscillation info, the 555 frequency
  between cursors, probe-tag drag / undo / double-click reset, viewer maximize / restore, every
  M4 example runs without errors, and the scene (= exports) is unchanged.

## 24. Milestone 5 implementation notes (Virtual Lab instruments)

Idealized functional models (§20): only ranges, terminals and interaction from the official
documentation; no internal circuitry, ripple, ADC error, fuses or other hardware non-idealities.
Model code: `src/sim/models/instruments.ts` (bindings, ranges, sources quoted), cases `mego` /
`vego` / `zoolark` in `compile.ts`, readings and warnings in `src/sim/instrumentReadings.ts`.

Sources:
- MEGO [PPS-1024] user documentation:
  - Adjustable DC output (the document says 4–24 V; the app keeps 3–24 V, an earlier owner
    decision).
  - One display, a knob and an ON/OFF push button; rated maximum 6 W.
  - The pins fit a standard dual-bus breadboard. Both pin pairs carry the one output, so they
    are joined through R_ON.
- VEGO: the jack labels printed on the official artwork:
  - "10A MAX FUSED" (left), COM, and "VΩ|Hz … mA" with "600V CAT II FUSED 500mA" (right).
  - No published electrical specification was available. Ranges are therefore taken from the
    printed limits (600 V, 500 mA, 10 A) and the four-digit display (9999 MΩ), and the meter
    is ideal: voltmeter open, ammeter a 1 mΩ path (R_ON).
  - The ohmmeter test source (0.2 V) is a modelling choice, not a published value. An ideal
    ohmmeter's reading does not depend on it (R = V / I).
- Zoolark TG491 Technical Documentation Rev 1.0:
  - Generator: triangle / square / sine on WAV, 0.1 Hz–1 MHz, amplitude and DC bias each
    [−4.0, 4.0] V.
  - Scope: 1 MΩ input, DC coupling, 30 Vpk-pk maximum, 50 mV–10 V/div, 5 µs–50 s/div; only
    CH1 has a trigger.
  - Supplies: +5 V (USB-limited), −5 V 50 mA, +3.3 V 200 mA. The header grounds are common.
  - **Interpretation (provisional, owner decision 2026-12-19):** the Function Generator screen
    labels the amplitude in V and the range is signed, so it is modelled as the signed peak
    (offset ± amplitude). The UI labels it **Vpk** (Properties "Amplitude (peak) … Vpk", the
    panel's "Amp … Vpk", error messages), distinct from Vpp = 2 × Vpk shown by measurements. A
    negative amplitude inverts the waveform. No claim of hardware equivalence until verified
    against a physical Zoolark.
  - The DC (±4 V) and PWM outputs are not simulated yet: connecting them gives a warning
    (never a guess).

Runtime and data:
- MEGO power (`useSim.off`, passed as `SimRuntime.off`) is runtime only, like a push button:
  every MEGO is on when a run starts.
- MEGO voltage, VEGO mode and Zoolark settings are ordinary undoable document edits
  (`setInstrument`). The panel refuses values outside the official ranges, as the compiler does.
- Readings are never stored.

Display:
- `SceneOptions.simLive` (editor only, never passed by exports) provides:
  - MEGO: a blank display when off.
  - VEGO: a config override, so the existing LCD renderer shows the simulated reading (four
    significant digits, `readingText`, OL beyond range).
  - Zoolark: the scope screen (`src/sim/ui/scopeScreen.ts`), drawn over the official
    oscilloscope artwork, which is never edited.
- Scope screen details:
  - Time base: about three periods of the generator frequency (else the measured CH1 frequency,
    else the whole run), 1-2-5 steps within 5 µs–50 s/div.
  - V/div: 1-2-5 steps within 50 mV–10 V/div with 5 % headroom.
  - Trigger: the CH1 rising mid-level crossing. A DC analysis draws flat lines.
- The waveform viewer adds `Z1 CH1` / `Z1 CH2` rows (`scopeProbes`, ids `scope:`). They are
  session only: never document probes, never saved.

Canvas interaction while running:
- Click MEGO's ON/OFF button (artwork position).
- Click VEGO's dial: next measurement.
- Click Zoolark's screen: switch pages.
- Clicks elsewhere select as usual; the wheel keeps zooming.

Validation:
- `instruments.test.ts`: dividers, loading by the 1 MΩ input, the RC low-pass at fc
  (1/√2), OL / warnings, supplies.
- `instrumentsUi.test.ts`: displays, the scope view and exports unchanged.
- `examples/v2/25`–`28`.
- `e2e/instruments-sim.mjs` (65 checks, including byte-identical SVG exports while simulating).

## 25. Milestone 6 implementation notes (breadboard simulation)

The breadboard reuses the whole engine: a breadboard circuit is the same document data as any
other (components, wires), so only connectivity and the part bindings are new.

Connectivity (`src/sim/netlist/extract.ts`):
- Holes are pins of the board, so a part pin, a stretched lead tip (`instancePins`), a jumper end
  or an instrument contact in a hole joins that hole by the existing rules (R2 / R6).
- `physicalRules` (default after `schematicRules`) joins the holes of each strip of one board,
  by hole id (`breadboardStrip`): A–E of a column, F–J of a column, and each rail row
  (TN / TP / BN / BP) over the whole board. This deviates from §16.1 (generated `sim.internal`
  groups): the hole ids already are the single source, so no data is duplicated.
- Rail continuity, verified for the boards our hole layout follows: Fritzing "Half breadboard"
  (`core/Half_breadboard_v2.fzp`: 60 five-hole strips, four rail buses of 25 holes) and
  "RSR 03MB102" 830 points (`core/breadboard2.fzp`: 126 strips, four rail buses of 50 holes),
  fritzing-parts commit 27535f2. Data only, nothing copied. Both have continuous rails. **To
  confirm for EIM's own boards** (§17 open facts): if a full-size EIM board splits its rails in
  the middle, `breadboardStrip` is the one place to change.
- Boards never join each other except through what is plugged in or wired between them.
- A pin alone in an otherwise empty strip counts as unconnected (as a pin with nothing wired to
  it in a schematic): board holes are not counted as partners (`compile.ts`, `connected` and the
  floating check). Net keys prefer a part pin over a hole (`N(SW1.1)`, not `N(BB1.A5)`).

Parts (`src/sim/models/physical.ts`, `physicalModel`): the same models as the schematic symbols.
- Resistor, capacitors, LED (default artwork red → `Red` when the instance has no colour), diode,
  trimmer potentiometer (new part `bb-potentiometer`, pins 1 / wiper 2 / 3, `config.wiper` from
  pin 1), tactile button (legs 7.62 mm apart always joined: Fritzing
  `pushbutton_4_horizontal.fzp` buses; pressing joins the sides), slide switch (model `slide`:
  middle pin to the knob side, `config.switchPosition`).
- Pinouts that depend on the part number come from the datasheets and are selected by the value:
  TO-92 2N3904 / 2N3906 E-B-C, BC547B / BC557B C-B-E, 2N7000 S-G-D; TO-220 IRF510 / IRF530 /
  IRFZ44N G-D-S; DIP-8 NE555 / LM555 / SA555 / NA555 = the standard 555 pinout. Anything else
  is reported (`sim-unsupported` with a hint), never guessed: e.g. a TO-92 2N2222 (sold with
  either E-B-C or C-B-E), a DIP-8 LM358, other DIP sizes, buzzer, microphone.
- Instruments are the same components in both views: MEGO in its official installation (rotation
  90 on the first rail column: red terminals on TN / BN, black on TP / BP), VEGO and Zoolark
  connected with jumper wires to their contacts.
- Design Mode freedom is unchanged: nothing is snapped, refused or added for simulation.

Equivalence (`src/sim/breadboard.test.ts`, examples `examples/v2/29`–`35`, each as
`…-schematic` and `…-breadboard` with the same refs, values, settings and probe labels):
divider, LED + switch, loaded potentiometer + VEGO, RC charging, RC low-pass with Zoolark, BJT
switch, NE555 astable. The breadboard versions differ only by the 1 mΩ contacts they really have
(MEGO's tied terminal pairs, a slide switch instead of an SPST). Tolerances:
- DC: each probe within 0.05 % of the schematic value or 100 µV / 100 nA; instrument displays
  identical.
- Transient: min / max / mean / peak-to-peak of each probe within 0.5 % of the schematic
  peak-to-peak (+ 1 mV / 1 µA); frequency within 0.1 %; for the non-oscillating circuits also the
  value at 200 evenly spaced times within 0.5 % of peak-to-peak.
- Observed: DC differences ≤ 2 × 10⁻⁴ relative (the BJT collector, 10 µV), transient ≤ 20 µV.

Validation: `breadboard.test.ts` (equivalence, strips / rails on both boards, separate boards,
stretched lead, part mapping, moving the board / a part, several boards, unsupported parts),
`examples/v2/29`–`35`, `e2e/breadboard-sim.mjs` (the pairs in the app, MEGO / VEGO / Zoolark on
the board, slide switch and potentiometer, moving the board and a part with undo / redo,
save / reopen, exports unchanged while simulating).

## 26. Simulation Results Export (before M7)

The existing Export dialog is extended; there is no second export system.

- Options (independent): probe readings, instrument readings, component states, waveforms,
  measurement table, simulation summary. Presets: Clean Diagram (none), Annotated Circuit (probe,
  instrument, states), Waveform Analysis (waveforms, table), Full Lab Report (all). Panels go below
  or beside the circuit (a browser preference); the options themselves start off every time.
- Clean Diagram = `buildExportSvg` unchanged, so the V1 clean export (and `v1Golden.test.ts`)
  is untouched. Full canvas and Selected region keep their framing; the region stays one exact
  clip path. PNG is the same SVG rasterised at 1–4×.
- Circuit annotations reuse the editor's own data paths: `simBody` (switch states), `simLive`
  (instrument displays), and LED glow / state badges / probe tags with the overlay's geometry at
  100 % (`tagOffset` respected). Instruments not included are drawn without values (VEGO idle,
  Zoolark NO DATA) so that no illustrative reading appears next to simulated results.
- Waveforms come from the finished run with the viewer's window, scales, hidden traces and
  cursors (`useSim.plotView`, `waveData.ts` shared with the viewer): 10 × 8 grid, time axis,
  V axis left and A axis right with units, probe colours, legend, cursors A (solid) / B (dashed).
  The table repeats the viewer's readouts (DC: probe values) plus instrument readings; the
  summary lists analysis settings, point count, part / net counts and diagnostics.
- Status (`resultsStatus`): none (options disabled), running (INCOMPLETE), outdated (the document
  differs from `useSim.docOf`, the document the results were computed for), failed (did not
  converge, or the transient stopped early: shown up to the stop), ok. Every non-ok state is
  printed on the export.
- Standalone: the viewer's Export menu writes PNG / SVG of the plot and CSV (time in s, one column
  per visible trace with its unit, exact values, one row per simulated point).
- Exporting reads state only: no document edit, no history step, no view change.

Validation: `src/sim/exportResults.test.ts` (default = V1 bytes, values = simulator values,
region, layout, status labels, CSV), `e2e/results-export.mjs` (DC schematic / breadboard,
MEGO + VEGO, RC transient schematic / breadboard, NE555 schematic / breadboard, Zoolark on a
breadboard; presets, PNG 3×, SVG, region, cursors, CSV, document and view unchanged).

## 27. Owner decisions after M6 (2026-12-19)

1. **Zoolark amplitude:** keep the peak convention, labelled **Vpk** everywhere it is entered or
   reported (Vpp = 2 × Vpk is what measurements show as peak-peak). No claim of hardware
   equivalence until verified against a physical Zoolark.
2. **Breadboard rails:** continuous rails stay the provisional assumption for the EIM breadboard.
   Topology is data per board model (`BOARD_TOPOLOGY`, `boardTopology.ts`), so split-rail boards
   need only `rails: { segments }`. Unknown models: no strips joined, warning
   `board-topology-unknown` (never guessed).
3. **Library search:** exact names, then exact model / product names, outrank descriptive
   keywords; the description stating the phrase breaks keyword ties.
4. **NE555 recovery:** a custom IC equal to a modelled built-in IC in name, reference prefix, pins,
   body and bounds (`builtinTwin`) is an unchanged "Edit pins…" copy: the diagnostic offers
   "Restore …" (`Diagnostic.fix`), applied only on click as one undoable `swapSymbol` (identical
   pins, so wires never move). Genuinely customised ICs are never given a model.

## 28. Milestone 7 implementation notes (educational verification)

### 28.1 Comparison (`src/sim/verify/compare.ts`, pure)
- **Views.** One document may hold the schematic and the build (`netlist/views.ts`): a component
  is in the breadboard view when any of its pins is on a net containing a board hole, or when it
  is a physical breadboard part (`physical.kind 'part'`, even off the board), computed from
  geometric connectivity only (`extractNetlist(…, { names: false })`). With names, a GND symbol
  in each view would merge them. Or the reference is another file (`compareWithReference`): its
  schematic against the current build, or against the current schematic when nothing is built yet.
  **Regions** (`Regions { reference?, target? }`: component id sets from the selection) override
  the automatic split; they are session state and never change the document.
- **Terminals.** A pin becomes its part's model terminal (`simBindingOf`), after internal ties
  (MEGO p2 = p, n2 = n; Zoolark grounds; the button's leg pairs).
- **Matching.** (1) user pairs (`MatchOptions.pairs`); (2) the same unique valid reference with a
  compatible kind (a different kind is a 'type' finding); (3) the rest by compatibility clusters
  (same model or SPST / slide). A cluster's assignments (≤ 720) are scored
  value difference × 1000 + partition mismatch under the best orientation; the lowest wins.
  Ties between different assignments: 'ambiguous' with per-part `choices` — info when the score is
  0 (electrically equivalent), warning otherwise. Larger clusters are paired greedily. Pairs made
  without the reference get a 'matched-by-type' info note.
- **Orientation.** Candidate maps per part: identity; swapped ends for resistor, non-polar
  capacitor, inductor, switches (silent) and potentiometer (note); swapped anode / cathode, polar
  capacitor, BJT c ↔ e, MOSFET d ↔ s (one 'reversed' error with a hint); SPST ↔ slide (common +
  either throw). Chosen to minimise the partition mismatch.
- **Findings.** missing-connection (a schematic group split on the board, each piece with its
  strips); unconnected-pin (a piece that is a single terminal alone in its strips, reported when
  other pieces are attached or it touches no hole at all); extra-connection (a board group joining
  schematic groups, worded as a short when both terminals of one part are in it); missing / extra
  part; value (`parseValue`, same model only); setting (MEGO voltage, VEGO mode, Zoolark); type;
  reversed. `ok` = no error or warning. Part status (ok / problem / missing / extra) feeds the
  overlay. Switch positions are not compared.
- **Nodes and branches** for the simulation comparison: one node per schematic group (ground =
  the GND net or the source's negative terminal), one branch per paired two-terminal part, flipped
  when the map swaps its terminals.

### 28.2 Simulation comparison (`src/sim/verify/simCompare.ts`)
- `simulateAndCompare(cmp, a, b, analysis)` runs each side once (`simulateDc` / `simulateTran`,
  analysis from the reference's `simSetup` unless chosen) and compares the paired nodes (voltage
  to that side's ground node) and branches.
- Tolerances: DC 1 mV / 1 µA + 0.5 % of the larger value. Transient: min / max / average over the
  run, same tolerance relative to the signal span; frequency (1 %) over the second half of the
  run, only when a signal repeats and its late peak-to-peak exceeds the tolerance on both sides.
- Status: match / mismatch / unsupported (a part has no model: "says nothing about your wiring")
  / failed (no convergence, shorted sources, timer without a DC point, …) / nothing. A mismatch
  with wiring findings says the readings are expected to differ until the wiring is fixed.
- UI (`runSimCompare`): DC synchronous, transient in the worker (`tranAsync`, cancellable); a
  result for an older document is marked out of date.

### 28.3 UI
- **Compare panel** (`sim/ui/ComparePanel.tsx`, `compareUi.ts`): source line, Compare with a
  file…, Use this drawing only, region rows (Use selection / Automatic), summary, legend,
  findings (with pairing choices and Forget my pairings), Simulation section.
- **Overlay** (`sim/ui/CompareOverlay.tsx`, after `NetOverlay`): status outlines per part; for the
  focused finding, pin rings, hole dots and wire highlights. Clicking a finding selects its parts,
  frames them and highlights the first strip. Editor only: never in `renderScene` or exports.
- **Experiments**: read-only templates; Build it / Finished build / each extra build open an
  untitled copy (`<id>-my-build.schematic.json` …, unsaved) and set the bundled original schematic
  as the reference. Loading another document drops reference, regions, pairs and results.

### 28.4 Official experiments: blocked on EIM material
No official EIM experiment content (circuits, values, instructions) is in the repository, and it
is not reconstructed. The eight templates are the V2 practice pairs (29–36), `official: false`,
with a visible note. Adding an official experiment = a schematic / build pair from EIM plus an
entry with `official: true`.

### 28.5 Examples and verification
- Pair 36 (RC charge / discharge: Zoolark 100 Hz square 0 ↔ 2 V, 1 kΩ, 1 µF) joins
  `breadboardPairs`. `verifyBuilds()` (`examples/build.ts`) writes `examples/v2/verify/`: two
  equivalent layouts (29, 30) and seven mistakes, each with its expected findings.
- `src/sim/verify/compare.test.ts` (66 tests): pairs as two files and one document, geometric
  views, matching without references (renamed, R?, interchangeable parts, ambiguity, equivalence,
  user pairs, regions), every finding kind, every verify build, simulation comparison (match,
  mismatch, values, unsupported, failed, transient frequency). `e2e/compare.mjs` (45 checks).

## 29. Examples, explanations, Share and Embed (overnight plan, 2026-12-19)

Not simulation features, but they carry simulation content:

- **Example Library** (`docs/v2/EXAMPLE_LIBRARY.md`): one document per example (schematic left,
  build right, `s:` / `bb:` id prefixes), generated from the validated drawings of `build.ts` and
  checked in every view combination, for separation of the two drawings and for M7 equivalence.
  Examples whose build cannot be simulated (DIP op-amp, inputs beyond Zoolark's range) are
  schematic-only with a stated limitation.
- **Explanations** travel with documents (`doc.explanation`); theory values are worked out in the
  text and compared with the simulated values the tests pin.
- **Share / Embed** (`docs/v2/SHARE_EMBED.md`): links carry a snapshot; results are always
  recalculated by the recipient, never carried. Embed modes are read-only except operating controls
  (interactive) or full editing (editor), never saved.
- **Battery Pack**: an ideal `vdc` whose voltage comes from the pack configuration only.
- **Automatic 0 V reference**: info `sim-reference` naming the supply terminal used.
- **Simulation start** fits the drawing above the panels when they would cover it (view only).

## 30. LM358 dual op-amp (2026-12-19)

- **Parts.** Standard Library: one symbol per amplifier, `lm358_a` (listed) and `lm358_b`
  (reached through Properties → Amplifier), both with the supply pins 8 (VCC) and 4 (GND / V−).
  Breadboard Library: `bb-lm358`, the Generic DIP-8 footprint with the LM358 pin names (seats,
  rotates and snaps like every DIP-8). A Generic DIP-8 whose value is LM358 is the same part.
  Pinout from the TI LM358 datasheet (D / P package): 1 1OUT, 2 1IN−, 3 1IN+, 4 GND, 5 2IN+,
  6 2IN−, 7 2OUT, 8 VCC.
- **Model.** Model `opamp2` (package, `models/physical.ts` `DUAL_OPAMP_BINDING`) compiles to two
  `OA` elements of the existing op-amp model on shared `vp` / `vn` (unit terminals `inpA` … `outB`,
  `unitTerm`). A schematic unit is the single `opamp` model on its pins, so two units on the same
  supply equal one package. An unused amplifier (no input or output connected) still draws its
  quiescent current (info `sim-opamp-unit-unused`); its open pins do not make the package floating.
  Used amplifiers need both inputs; the package needs pins 8 and 4.
- **Parameters** (`OPAMP_MODELS.LM358`, TI datasheet typical values): A 100 V/mV, GBW 0.7 MHz,
  SR 0.3 V/µs, output from V− + 5 mV to VCC − 1.5 V through 10 Ω, source 40 mA / sink 20 mA,
  0.35 mA per amplifier, 3–32 V. Not rail-to-rail.
- **Input common-mode range** (new, optional `cm` on an op-amp model; only the LM358 has it): the
  differential input is computed from inputs limited smoothly to [V− − 0.3 V, VCC − 1.5 V]
  (`cmLimit` in `engine/devices.ts`), and a rating warning names an input outside V− … VCC − 1.5 V.
  This is an educational approximation: a real LM358 beyond the range is not specified (it may
  give a wrong output); the model only limits and warns. Op-amps without `cm` are unchanged.
- **Not modelled:** input offset voltage and bias / offset currents, noise, temperature, output
  crossover distortion, phase reversal, the input stage's behaviour beyond the stated range, and
  supply-voltage dependence of the parameters other than the output and input limits that follow
  the supply. A follower with its inputs swapped has a DC operating point identical to the correct
  one (an unstable balance point), so only the connection check reports it, as an error.
- **Comparison (M7).** A package is split into one virtual op-amp part per amplifier (`unitsOf`,
  key `<id>#A` / `#B`; used = own pins connected; none used → A only), each carrying the shared
  pins, so schematic units match amplifiers by their connections (unit A may be built on amplifier
  B). Swapped + / − inputs are a 'reversed' error naming the pins. Findings are deduplicated, and a
  shared pin is named once, so a missing supply jumper is one finding.
- **Examples:** LM358 Voltage Follower (DC), Inverting Amplifier, Non-Inverting Amplifier and
  Voltage Comparator (transient), each schematic + build on MEGO 9 V with VEGO / Zoolark, inputs
  inside 0 … 7.5 V and outputs inside the swing (`docs/v2/EXAMPLE_LIBRARY.md`).

## 31. IC library: three representations per device (2026-12-19)

- **One device definition** (`src/library/ics/devices.ts`, `IcDevice`): datasheet pin names, the
  simulation binding (with `part`, so the model never depends on the value text), supply pins,
  the datasheet source. Devices: LM358 (TI), MCP6002 (Microchip DS21733), TL072 = TL07xC (TI
  SLOS080W), LM311 (TI), NE555 (TI).
- **Representations** (same pin ids = physical pin numbers, same model): A schematic symbol (dual
  op-amps as units A / B sharing the supply pins), B functional block (model name, pin numbers,
  meaningful names, both channels), C DIP-8 package (notch, pin-1 mark, model text; seats like
  every DIP-8). Properties → Representation exchanges them and keeps wires and settings. The library
  lists one entry per device; search finds the device, Properties reaches the others.
- **MCP6002:** rail-to-rail input (V− − 0.3 V … V+ + 0.3 V) and output, supply 1.8–6 V,
  short-circuit current interpolated against the supply (6 mA at 1.8 V, 23 mA at 5.5 V), 1 MHz GBW,
  0.6 V/µs. Not modelled: offset, bias currents, noise, output resistance detail, temperature.
- **TL072 (TL07xC):** supply 4.5–40 V (±2.25 … ±20 V), output not rail-to-rail (1.5 V from each
  rail), inputs must stay above V− + 3 V (up to V+), GBW 5.25 MHz, 20 V/µs. The newer TL072H has
  different specifications and is not substituted. Not modelled: offset, JFET bias currents,
  phase reversal outside the input range, noise.
- **LM311:** a comparator, not an op-amp: the open-loop stage drives an internal NPN whose collector
  (pin 7) and emitter (pin 1) are separate pins, so the output only sinks; a pull-up is required
  (warning without one). Output saturation fitted to the datasheet curve (≈ 0.2 V at 8 mA, ≈ 0.8 V
  at 50 mA), 50 mA collector limit, 40 V collector, 30 V emitter-to-V−, supply 3.5–30 V, input range
  V− + 0.3 … V+ − 1.2 V. Balance / strobe (pins 5 / 6) are not simulated (warning when connected).
  Not modelled: offset, hysteresis, oscillation at slow input edges, response time detail (≈ 200 ns
  edges only).
- **NE555:** the existing functional model; `bb-ne555` is a dedicated searchable package equal to a
  Generic DIP-8 valued NE555 (both stay supported).

## 32. Simulation Playback (2026-12-19)

- Replays the computed points of a finished, successful, current transient run; never solves or
  recalculates per frame. Offered only when `playBlocker()` is null (Run, Transient, complete,
  ok, results belong to the canvas document).
- Bar in the Waveforms panel: Play / Pause, Stop, Restart, Loop (off by default; a loop replays the
  same finite run), speed 0.1 / 0.5 / 1 / 2×, timeline, time / duration. 1× is real time for runs of
  5 s or more and slowed so shorter runs last 5 s. Space / Esc while active. rAF; a hidden tab
  suspends; at most a quarter second of wall time per frame.
- Edit lock while playing or paused: every document change except probe display preferences,
  undo / redo, canvas edits, circuit and instrument controls, analysis and setup. Zoom, pan,
  cursors, trace visibility, scrubbing, speed, export stay available. Stop or the end restores
  editing; outside playback interactive recalculation is unchanged.
- Displayed values are the computed point at or before t; an LED shows its time-averaged
  brightness over 1/12 s of wall time (the visible average; no aliased flicker). MEGO keeps its
  voltage, its current and power follow the run; VEGO shows the computed value at t; Zoolark's
  screen draws the run up to t (rolling for slow signals, triggered for periodic ones; the time base
  is chosen from the whole run); pause holds every display.
- Export during playback is a static snapshot labelled with the playback time (instantaneous),
  with rating warnings marked as whole-run; no GIF / video. Embeds: `show=playback`, no autoplay.


## 33. MEGO Dual, physical inductors, Zoolark common ground (2026-12-19)

- Direct mounting (owner's correction): MEGO and MEGO Dual are direct-mount breadboard power
  supplies. MEGO Dual's terminals are 10 / 170 / 10 units apart, the TN / TP … BN / BP rail spacing,
  so it seats on a half board's rails through the ordinary mount mechanism (`isMountable`,
  `settleMounts`) and its contacts join the rail holes by coincidence (`physicalRules`). Generated
  layouts seat it (TL072 builds: right end, rotation 270: +12 V on TN, COM on TP and BN, −12 V on
  BP); the builder refuses external power jumpers unless a sheet opts in (`externalSupply()`).
  External wiring stays a valid user setup and gives identical results (`megoDualMount.test.ts`).

- MEGO Dual (`eim-mego-dual`, official artwork unchanged): idealized dual supply from EIM's MEGO
  Dual documentation (support.eimtechnology.com/documentation/mego-dual-module): positive rail up
  to +12 V, negative rail down to −12 V, one decimal on each half of the display, an ON/OFF per
  channel. The two GND terminals are one common COM (owner's decision, 2026-12-19). No current or
  power rating is documented, so the outputs are ideal (an info note says so; above 10 A a
  short-circuit warning). Settings out of range (or with the wrong sign) are errors, never clamped.
  Interactive: voltage steppers / fields and per-channel On / Off in the simulation panel
  (undoable settings, runtime power), readings per channel (V, I, P), DC and transient, playback
  (settings locked), compare (COM terminals interchangeable), results export row, search aliases
  (dual / bipolar / split supply …). The single-output MEGO is unchanged.
- Physical inductors: axial (moulded body, 10.16 mm) and radial (drum core, 5.08 mm), original
  artwork, two stretchable leads, seated on the breadboard like every two-lead part; the ONE
  inductor model (R_ON series resistance); RL and RLC test circuits match analytical values and
  the schematic inductor exactly. The public RL / RLC examples stay schematic-only (notice
  updated).
- Zoolark common ground: the model already ties GND, GND-DC, GND-CH1 and GND-CH2 (R_ON). Generated
  circuits use one external black GND wire per Zoolark; the builder refuses a second one and a test
  checks every bundled file. The 18 affected files lost only redundant wires: positions, values,
  refs, signals, settings, probes, simulation parameters, explanations and the deliberate
  mistakes of the experiment builds are unchanged, and the results are identical with the old
  wires restored (test).
- TL072 dual-supply examples (inverting −4.7, non-inverting 5.7): MEGO Dual ±12 V, TL072 DIP-8,
  Zoolark generator / CH1 / CH2, schematic and breadboard, checked for amplitude, phase, no
  clipping, view equivalence (M7) and every view combination.
