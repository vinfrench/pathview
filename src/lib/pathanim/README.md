# PathAnim integration boundary

This directory isolates the browser-side pseudo-real-time engine from PathView
and PathSim.

## Dependency direction

```text
PathView
   |
   v
pathanim-adapter
   |             \
   v              v
pathanim-core   pathanim-browser-host
```

The dependency direction is intentional:

- `pathanim-core.ts` must not import Svelte, PathView or browser APIs.
- `pathanim-browser-host.ts` must not import PathView nodes or Svelte.
- `pathanim-adapter.ts` is the only module allowed to know both PathView and
  PathAnim.
- PathView components import the public facade from `index.ts`.

## Files

### `types.ts`

Framework-independent contracts shared by the Core, Host and Adapter:

- normalized graph, node and connection types;
- clock and snapshot types;
- communication transport configurations;
- communication session state;
- initial plugin API.

Types in this file must not depend on PathView.

### `pathanim-core.ts`

Framework-independent business engine:

- evaluates browser-side source blocks;
- executes normalized PathAnim graph connections;
- produces immutable snapshots;
- accepts external communication outputs;
- exposes evaluator registration for future plugins.

It has no timer and no physical I/O. Time is supplied by the Host.

### `pathanim-browser-host.ts`

Browser-specific services:

- pseudo-real-time wall clock;
- WebSerial selection and main-thread fallback;
- WebHID selection, open, input reports, output reports and close;
- browser capability and permission handling;
- communication session state.

It receives normalized transport configurations and never reads PathView
`NodeInstance` objects.

Future catalog `fetch` and caching belong here.

### `pathanim-worker.ts` and worker proxy

Dedicated browser execution for the Modbus RTU Soft Slave mode:

- owns the permitted serial port after the Window device picker;
- owns the serial read/write loop and incremental Modbus decoder;
- owns a separate Core synchronized with the normalized graph and clock;
- evaluates analytical sources when each Modbus request arrives;
- sends device values and throttled session information back to the UI;
- falls back to the main-thread Browser Host when Worker WebSerial is unavailable.
### `pathanim-adapter.ts`

PathView integration layer:

- converts PathView nodes and connections to `PathAnimGraph`;
- converts Communication nodes to transport configurations;
- coordinates clock ticks, Core evaluation and Host I/O;
- exposes Svelte-readable stores required by existing UI components;
- presents the stable facade used by the editor page and dialogs.

Any change caused by a future PathView graph API change should be contained
here whenever possible.

### `index.ts`

Single public entry point. PathView code should import from `$lib/pathanim`
instead of importing Core or Host implementation files directly.

## Tick flow

```text
Browser clock tick
       |
       v
PathAnim Adapter normalizes current PathView graph
       |
       v
PathAnim Core evaluates sources and connections
       ^
       |
Browser Host supplies communication outputs
       |
       v
Adapter sends Core input values to Browser Host TX
       |
       v
Adapter publishes snapshot to PathView UI
```

## Modbus request flow

```text
Window WebSerial picker
       |
       v
Dedicated Worker owns port + Modbus decoder
       |
       v
Worker Core evaluates graph at monotonic request time
       |
       v
Register read/write + RTU response
       |
       v
UI receives eventual device/session snapshots
```

The Worker reduces coupling with Svelte refresh timers. It is intentionally not
described as deterministic or hard real-time.
## Public PathView usage

```ts
import {
	animationClock,
	animationValuesStore,
	communicationManager,
	startPathAnimRuntime
} from '$lib/pathanim';
```

These compatibility facades keep the current UI small while the internal
architecture remains extractable.

## Adding business behavior

Add framework-independent behavior to the Core or through its plugin API:

```ts
core.registerEvaluator('MyAnimationBlock', (node, timeSeconds) => {
	return Number(node.params.gain ?? 1) * timeSeconds;
});
```

Do not read Svelte stores or the PathView graph from an evaluator.

## Adding a browser transport

Implement it in the Browser Host against a configuration type defined in
`types.ts`. The Adapter is responsible for converting a graphical PathView
node into that configuration.

## Future extraction

When PathAnim becomes a separate package:

- `types.ts` and `pathanim-core.ts` can move with minimal changes;
- `pathanim-browser-host.ts` can become a browser-host package;
- `pathanim-adapter.ts` remains in PathView.

