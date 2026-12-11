import type { Prisma, Role } from '@prisma/client';

export interface NotificationInput {
  targetRole: Role;
  title: string;
  message: string;
  module: string;
  referenceType: string;
  referenceId: string;
}

export async function createRoleNotification(
  tx: Prisma.TransactionClient,
  input: NotificationInput
): Promise<void> {
  if (typeof tx.roleNotification?.create !== 'function') {
    return;
  }
  await tx.roleNotification.create({
    data: {
      targetRole: input.targetRole,
      title: input.title,
      message: input.message,
      module: input.module,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    },
  });
}

export async function createRoleNotifications(
  tx: Prisma.TransactionClient,
  inputs: NotificationInput[]
): Promise<void> {
  for (const item of inputs) {
    await createRoleNotification(tx, item);
  }
}

