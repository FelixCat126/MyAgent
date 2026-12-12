import { ROLE_PACK_PERMISSIONS, type RolePackPermission } from '../../src/features/rolePacks/types';
import type {
  CapabilityExecutionContext,
  HostCapabilityDefinition,
  RegisteredHostCapability,
} from './types';

export function isStableCapabilityId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9._-]{0,63}$/.test(value) && !value.includes('..');
}

function capabilityKey(capabilityId: string, apiVersion: string): string {
  return `${capabilityId}@${apiVersion}`;
}

export class HostCapabilityRegistry {
  private readonly capabilities = new Map<string, RegisteredHostCapability>();

  register<Input, Output>(definition: HostCapabilityDefinition<Input, Output>): this {
    if (!definition || !isStableCapabilityId(definition.capabilityId)) {
      throw new Error('A stable, valid capabilityId is required');
    }
    if (typeof definition.apiVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(definition.apiVersion)) {
      throw new Error('A semantic capability apiVersion is required');
    }
    if (!ROLE_PACK_PERMISSIONS.includes(definition.permission as RolePackPermission)) {
      throw new Error('The capability permission is unknown');
    }
    if (typeof definition.validateInput !== 'function' || typeof definition.execute !== 'function') {
      throw new Error('Capability input validation and execution functions are required');
    }
    if (definition.resolveAccess !== undefined && typeof definition.resolveAccess !== 'function') {
      throw new Error('Capability access resolution must be a function');
    }

    const key = capabilityKey(definition.capabilityId, definition.apiVersion);
    if (this.capabilities.has(key)) {
      throw new Error(`Capability is already registered: ${key}`);
    }

    // Capture functions and metadata now so later caller mutations cannot replace an implementation.
    const validate = definition.validateInput;
    const execute = definition.execute;
    const resolve = definition.resolveAccess;
    const registered: RegisteredHostCapability = Object.freeze({
      capabilityId: definition.capabilityId,
      apiVersion: definition.apiVersion,
      permission: definition.permission,
      validateInput: (input: unknown): unknown => validate(input),
      ...(resolve ? {
        resolveAccess: (input: unknown) => resolve(input as Input),
      } : {}),
      execute: (input: unknown, context: CapabilityExecutionContext): unknown | Promise<unknown> => (
        execute(input as Input, context)
      ),
    });
    this.capabilities.set(key, registered);
    return this;
  }

  get(capabilityId: string, apiVersion: string): RegisteredHostCapability | undefined {
    return this.capabilities.get(capabilityKey(capabilityId, apiVersion));
  }

  hasCapabilityId(capabilityId: string): boolean {
    for (const capability of this.capabilities.values()) {
      if (capability.capabilityId === capabilityId) return true;
    }
    return false;
  }

  list(): Array<Pick<RegisteredHostCapability, 'capabilityId' | 'apiVersion' | 'permission'>> {
    return [...this.capabilities.values()].map((capability) => ({
      capabilityId: capability.capabilityId,
      apiVersion: capability.apiVersion,
      permission: capability.permission,
    }));
  }
}
