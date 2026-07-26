/**
 * Node module entry point
 * Re-exports all node-related functionality and initializes node definitions
 */

// Re-export types
export * from './types';

// Re-export registry (initializes blocks from generated data on import)
export { nodeRegistry, registryVersion } from './registry';

// Re-export defineNode helper
export { defineNode } from './defineNode';

// Re-export generated block config for external use
export { blockConfig, extractedBlocks } from './generated/blocks';

// Register subsystem nodes after main registry is initialized
import { registerSubsystemNodes } from './subsystem';
registerSubsystemNodes();

// Register browser-clock animation sources as a native PathView toolbox.
import { registerAnimationSourceNodes } from './animationSources';
registerAnimationSourceNodes();

// Register protocol-agnostic browser-side Fieldbus consumers.
import { registerFieldbusNodes } from './fieldbus';
registerFieldbusNodes();

// Register browser-native WebSerial and WebHID transport blocks.
import { registerCommunicationNodes } from './communication';
registerCommunicationNodes();

// Re-export subsystem definitions
export { SubsystemDefinition, InterfaceDefinition } from './subsystem';
