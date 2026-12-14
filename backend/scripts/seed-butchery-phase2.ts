import 'dotenv/config';
import { CustomerTier, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Phase 2 sample stock seed is strictly for dev/staging Neon branches.');
  }

  const gilgil = await prisma.branch.findUnique({ where: { code: 'GLG-MAIN' } });
  if (!gilgil) {
    throw new Error('Gilgil Main Butchery (GLG-MAIN) not found. Run Phase 1 provisioning first.');
  }

  const chiller = await prisma.coldRoom.findFirst({ where: { branchId: gilgil.id } });
  if (!chiller) {
    throw new Error('Gilgil Counter Chiller cold room not found.');
  }

  // 1. Seed initial opening stock batches for Gilgil Main ONLY if none exist yet
  const existingGilgilBatches = await prisma.stockBatch.count({ where: { branchId: gilgil.id } });
  let createdBatches = 0;

  if (existingGilgilBatches === 0) {
    const openingQtyBySku: Record<string, { qtyKg: number; expiryDays: number; sourceType: string }> = {
      'BF-STEW-MIX': { qtyKg: 80, expiryDays: 5, sourceType: 'central_plant_transfer' },
      'BF-RIBEYE-PRM': { qtyKg: 35, expiryDays: 6, sourceType: 'central_plant_transfer' },
      'BF-TBONE-SIR': { qtyKg: 45, expiryDays: 5, sourceType: 'central_plant_transfer' },
      'GT-MBUZI-CUT': { qtyKg: 40, expiryDays: 5, sourceType: 'central_plant_transfer' },
      'CHK-WHOLE-PC': { qtyKg: 42, expiryDays: 4, sourceType: 'local_poultry_delivery' }, // 30 pieces * 1.4 kg
      'SUP-BONE-CUP': { qtyKg: 21, expiryDays: 2, sourceType: 'butchery_kitchen_pot' }, // 60 cups * 0.35 kg
      'OTH-MATUMBO-KG': { qtyKg: 25, expiryDays: 3, sourceType: 'central_plant_transfer' },
      'VA-SAUS-1KG': { qtyKg: 20, expiryDays: 10, sourceType: 'central_plant_transfer' },
    };

    const products = await prisma.product.findMany({
      where: { sku: { in: Object.keys(openingQtyBySku) }, active: true },
    });

    const now = new Date();
    for (const prod of products) {
      const spec = openingQtyBySku[prod.sku];
      if (!spec) continue;
      const expiryDate = new Date(now.getTime() + spec.expiryDays * 24 * 60 * 60 * 1000);
      await prisma.stockBatch.create({
        data: {
          batchCode: `GLG-OPEN-${prod.sku.slice(0, 8)}`,
          productId: prod.id,
          branchId: gilgil.id,
          coldRoomId: chiller.id,
          initialKg: spec.qtyKg,
          remainingKg: spec.qtyKg,
          reservedKg: 0,
          unitCostPerKg: prod.standardCostPerKg,
          receivedDate: now,
          expiryDate,
          sourceType: spec.sourceType,
          locationStage: 'BUTCHERY',
          qualityGrade: 'Grade A Fresh',
        },
      });
      createdBatches += 1;
    }
  }

  // 2. Ensure 2 Gilgil-approved credit customers exist for Credit POS testing (additive only)
  const gilgilCreditCustomers = [
    {
      code: 'CUST-GLG-HOTEL',
      name: 'Gilgil Riftview Hotel & Lodge',
      tier: CustomerTier.CORPORATE_HOTEL,
      city: 'Gilgil',
      route: 'Gilgil Town Center',
      phone: '+254 722 410 880',
      creditLimitKes: 150000,
    },
    {
      code: 'CUST-GLG-GRILL',
      name: 'Kenyatta Ave Nyama Grill',
      tier: CustomerTier.SMALL_BUTCHERY,
      city: 'Gilgil',
      route: 'Gilgil Highway Stage',
      phone: '+254 711 520 390',
      creditLimitKes: 60000,
    },
  ];

  for (const cust of gilgilCreditCustomers) {
    await prisma.customer.upsert({
      where: { code: cust.code },
      update: {},
      create: {
        code: cust.code,
        name: cust.name,
        tier: cust.tier,
        city: cust.city,
        route: cust.route,
        phone: cust.phone,
        creditLimitKes: cust.creditLimitKes,
        currentBalanceKes: 0,
        overdueDays: 0,
        active: true,
        branchId: gilgil.id,
      },
    });
  }

  console.log('PHASE2_SEED_OK', {
    gilgilBranch: gilgil.code,
    createdOpeningBatches: createdBatches,
    totalGilgilBatches: await prisma.stockBatch.count({ where: { branchId: gilgil.id } }),
    gilgilCreditCustomers: await prisma.customer.count({
      where: { branchId: gilgil.id, creditLimitKes: { gt: 0 } },
    }),
  });
}

main()
  .catch((err) => {
    console.error('PHASE2_SEED_ERR', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

