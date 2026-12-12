import type { EntitlementFeature } from '../../src/features/entitlement/types';
import {
  packConfigurationEntitlementCode,
  registerPackEntitlementCodes,
} from '../../src/features/entitlement/packPolicy';
import type { PackCapabilityBroker, PackCapabilityInvocation } from '../pack-execution';
import type { CapabilityBroker } from '../pack-host';
import type { CheckProfessionalPackEntitlement } from './types';

export type AssertEntitlementEnabled = (code: EntitlementFeature) => Promise<void>;

/** Adapter for the existing entitlement IPC service without importing Electron into the task core. */
export function createProfessionalPackEntitlementChecker(
  assertEnabled: AssertEntitlementEnabled,
): CheckProfessionalPackEntitlement {
  return async (packId: string): Promise<void> => {
    registerPackEntitlementCodes([packId]);
    await assertEnabled(packConfigurationEntitlementCode(packId));
  };
}

function aborted(): Error {
  return Object.assign(new Error('职业包能力调用已取消'), { code: 'ABORTED' });
}

/**
 * Bridges pack-execution's trusted invocation to CapabilityBroker's unforgeable pack context.
 * CapabilityBroker currently has no AbortSignal parameter; cancellation is checked at both boundaries,
 * and a late result is never committed after cancellation. Capabilities needing in-flight cancellation
 * should implement PackCapabilityBroker directly and honor invocation.signal.
 */
export class CapabilityBrokerExecutionAdapter implements PackCapabilityBroker {
  constructor(private readonly broker: Pick<CapabilityBroker, 'forPack'>) {}

  async execute(invocation: PackCapabilityInvocation): Promise<unknown> {
    if (invocation.signal.aborted) throw aborted();
    const output = await this.broker.forPack(invocation.origin, invocation.grantIds).invoke({
      capabilityId: invocation.call.capabilityId,
      apiVersion: invocation.call.apiVersion,
      input: invocation.call.input,
    });
    if (invocation.signal.aborted) throw aborted();
    return output;
  }
}
