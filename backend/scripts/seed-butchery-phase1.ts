import 'dotenv/config';
import crypto from 'node:crypto';
import {
  ColdRoomZone,
  CustomerTier,
  CutCostingMethod,
  PrismaClient,
  ProductCategory,
  RetailButcheryStatus,
  Role,
  SellingUnit,
  TaxCategory,
} from '@prisma/client';
import { hashPassword } from '../src/lib/password.js';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.CONFIRM_PROD_PROVISION !== 'true') {
    throw new Error('Set CONFIRM_PROD_PROVISION=true to run Phase 1 provisioning in production.');
  }

  // 1. Ensure Gilgil Main Butchery exists (additive only)
  const gilgilBranch = await prisma.branch.upsert({
    where: { code: 'GLG-MAIN' },
    update: {},
    create: {
      code: 'GLG-MAIN',
      name: 'Gilgil Main Butchery',
      city: 'Gilgil',
      isCentralPlant: false,
      address: 'Gilgil Town Center, Kenyatta Avenue',
      managerName: 'Gilgil Counter Lead',
      phone: '+254 719 888 245',
    },
  });

  // Ensure Gilgil has a retail chiller cold room (for Phase 2 stock transfers)
  const existingGilgilChiller = await prisma.coldRoom.findFirst({
    where: { branchId: gilgilBranch.id },
  });
  if (!existingGilgilChiller) {
    await prisma.coldRoom.create({
      data: {
        branchId: gilgilBranch.id,
        name: 'Gilgil Main Counter Chiller',
        zoneType: ColdRoomZone.DISPATCH_CHILLER,
        targetTempC: 2.0,
        currentTempC: 2.2,
        humidityPct: 82,
        capacityKg: 1500,
        status: 'optimal',
      },
    });
  }

  // 2. Configure ButcheryBranchConfig for every branch (Gilgil = ACTIVE Main, Plant = PLANT_ONLY, others = COMING_SOON)
  const allBranches = await prisma.branch.findMany();
  for (const branch of allBranches) {
    const isGilgil = branch.code === 'GLG-MAIN';
    const retailStatus = isGilgil
      ? RetailButcheryStatus.ACTIVE
      : branch.isCentralPlant
        ? RetailButcheryStatus.PLANT_ONLY
        : RetailButcheryStatus.COMING_SOON;

    await prisma.butcheryBranchConfig.upsert({
      where: { branchId: branch.id },
      update: {},
      create: {
        branchId: branch.id,
        retailStatus,
        isMainButchery: isGilgil,
        mpesaMode: 'SANDBOX',
        mpesaTransactionType: 'CustomerBuyGoodsOnline',
        scaleProtocol: 'MANUAL_ONLY',
        allowOfflineSales: true,
        notes: isGilgil
          ? 'Main retail butchery counter — active for Victoria Butchery Subsystem.'
          : branch.isCentralPlant
            ? 'Central processing plant supplying carcasses and cuts to Gilgil and wholesale orders.'
            : 'Coming Soon — retail butchery counter rollout planned after Gilgil Main.',
      },
    });
  }

  // 3. Look up raw carcasses for Sales-Value Allocation links
  const rawBeef = await prisma.product.findUnique({ where: { sku: 'RAW-BEEF-SIDE' } });
  const rawGoat = await prisma.product.findUnique({ where: { sku: 'RAW-GOAT-CARC' } });

  // 4. Add new Phase 1 retail products (Chicken by Piece, Bone Soup by Cup, Beef Stew Mix, Matumbo) — additive only
  const newRetailProducts = [
    {
      sku: 'BF-STEW-MIX',
      name: 'Beef Steak & Stew Mix (Bone-In)',
      category: ProductCategory.BEEF,
      unit: SellingUnit.KG,
      unitWeightKg: 1.0,
      standardCostPerKg: 520,
      reorderLevelKg: 40,
      etimsItemCode: 'VB-BF-STEW-01',
      imageUrl: '/images/beef-primal.jpg',
      retailPriceKes: 680,
      costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
      manualRecipeCostKes: null as number | null,
      carcassSourceProductId: rawBeef?.id ?? null,
      displayOrder: 10,
      quickSalePinned: true,
    },
    {
      sku: 'CHK-WHOLE-PC',
      name: 'Whole Fresh Chicken (Broiler)',
      category: ProductCategory.CHICKEN,
      unit: SellingUnit.PIECE,
      unitWeightKg: 1.4,
      standardCostPerKg: 540,
      reorderLevelKg: 20,
      etimsItemCode: 'VB-CHK-WHL-01',
      imageUrl: '/images/value-added.jpg',
      retailPriceKes: 750,
      costingMethod: CutCostingMethod.MANUAL_RECIPE,
      manualRecipeCostKes: 540,
      carcassSourceProductId: null as string | null,
      displayOrder: 30,
      quickSalePinned: true,
    },
    {
      sku: 'SUP-BONE-CUP',
      name: 'Hot Beef Bone Soup (Cup)',
      category: ProductCategory.SOUP,
      unit: SellingUnit.CUP,
      unitWeightKg: 0.35,
      standardCostPerKg: 32,
      reorderLevelKg: 15,
      etimsItemCode: 'VB-SUP-BON-01',
      imageUrl: '/images/value-added.jpg',
      retailPriceKes: 80,
      costingMethod: CutCostingMethod.MANUAL_RECIPE,
      manualRecipeCostKes: 32,
      carcassSourceProductId: null as string | null,
      displayOrder: 40,
      quickSalePinned: true,
    },
    {
      sku: 'OTH-MATUMBO-KG',
      name: 'Cleaned Beef Matumbo (Tripe)',
      category: ProductCategory.OTHER,
      unit: SellingUnit.KG,
      unitWeightKg: 1.0,
      standardCostPerKg: 290,
      reorderLevelKg: 20,
      etimsItemCode: 'VB-OTH-MAT-01',
      imageUrl: '/images/beef-primal.jpg',
      retailPriceKes: 420,
      costingMethod: CutCostingMethod.SALES_VALUE_ALLOCATION,
      manualRecipeCostKes: null as number | null,
      carcassSourceProductId: rawBeef?.id ?? null,
      displayOrder: 50,
      quickSalePinned: false,
    },
  ];

  for (const item of newRetailProducts) {
    const product = await prisma.product.upsert({
      where: { sku: item.sku },
      update: {},
      create: {
        sku: item.sku,
        name: item.name,
        category: item.category,
        isRawInput: false,
        unit: item.unit,
        unitWeightKg: item.unitWeightKg,
        standardCostPerKg: item.standardCostPerKg,
        reorderLevelKg: item.reorderLevelKg,
        taxCategory: TaxCategory.EXEMPT,
        etimsItemCode: item.etimsItemCode,
        imageUrl: item.imageUrl,
        active: true,
        tierPrices: {
          create: [
            { tier: CustomerTier.INTERNAL_BRANCH, priceKes: Math.round(item.retailPriceKes * 0.9) },
            { tier: CustomerTier.KEY_SUPERMARKET, priceKes: Math.round(item.retailPriceKes * 0.95) },
            { tier: CustomerTier.CORPORATE_HOTEL, priceKes: Math.round(item.retailPriceKes * 0.97) },
            { tier: CustomerTier.SMALL_BUTCHERY, priceKes: item.retailPriceKes },
          ],
        },
      },
    });

    await prisma.butcheryProductSetting.upsert({
      where: { productId: product.id },
      update: {},
      create: {
        productId: product.id,
        availableInButchery: true,
        retailPriceKes: item.retailPriceKes,
        costingMethod: item.costingMethod,
        manualRecipeCostKes: item.manualRecipeCostKes,
        carcassSourceProductId: item.carcassSourceProductId,
        displayOrder: item.displayOrder,
        quickSalePinned: item.quickSalePinned,
        updatedByName: 'Main Office Setup',
      },
    });
  }

  // 5. Attach ButcheryProductSetting for existing finished cuts (without modifying Product itself)
  const existingFinished = await prisma.product.findMany({
    where: { isRawInput: false, active: true },
    include: { tierPrices: true, butcherySetting: true },
  });

  for (const prod of existingFinished) {
    if (prod.butcherySetting) continue;
    const retailTier =
      prod.tierPrices.find((tp) => tp.tier === CustomerTier.SMALL_BUTCHERY) ??
      prod.tierPrices[0];
    const retailPriceKes = retailTier ? Number(retailTier.priceKes) : Number(prod.standardCostPerKg) * 1.25;
    const isGoat = prod.category === ProductCategory.GOAT_LAMB;
    const isBeef = prod.category === ProductCategory.BEEF;
    await prisma.butcheryProductSetting.create({
      data: {
        productId: prod.id,
        availableInButchery: true,
        retailPriceKes,
        costingMethod:
          isBeef || isGoat
            ? CutCostingMethod.SALES_VALUE_ALLOCATION
            : CutCostingMethod.STANDARD_COST,
        carcassSourceProductId: isBeef
          ? rawBeef?.id ?? null
          : isGoat
            ? rawGoat?.id ?? null
            : null,
        displayOrder: isBeef ? 15 : isGoat ? 20 : 60,
        quickSalePinned: isBeef || isGoat,
        updatedByName: 'Main Office Setup',
      },
    });
  }

  // 6. Ensure Gilgil Butchery Salesperson account exists (password set via env or randomly initialized until Admin resets in UI)
  const existingSalesperson = await prisma.staffUser.findUnique({
    where: { email: 'sales.gilgil@victoriabutchery.co.ke' },
  });
  if (!existingSalesperson) {
    const initialSecret =
      process.env.BUTCHERY_SALESPERSON_PASSWORD ||
      process.env.SEED_STAFF_PASSWORD ||
      crypto.randomBytes(24).toString('base64url');
    const passwordHash = await hashPassword(initialSecret);
    await prisma.staffUser.create({
      data: {
        name: 'Grace Njeri (Gilgil Sales)',
        email: 'sales.gilgil@victoriabutchery.co.ke',
        phone: '+254 719 888 246',
        passwordHash,
        role: Role.BUTCHERY_SALESPERSON,
        branchId: gilgilBranch.id,
        active: true,
      },
    });
  }

  const [branchCount, configCount, prodSettingCount, salesCount] = await Promise.all([
    prisma.branch.count(),
    prisma.butcheryBranchConfig.count(),
    prisma.butcheryProductSetting.count(),
    prisma.staffUser.count({ where: { role: Role.BUTCHERY_SALESPERSON } }),
  ]);

  console.log('PHASE1_PROVISION_OK', {
    gilgilBranchCode: gilgilBranch.code,
    totalBranches: branchCount,
    butcheryBranchConfigs: configCount,
    butcheryProductSettings: prodSettingCount,
    butcherySalespersons: salesCount,
  });
}

main()
  .catch((err) => {
    console.error('PHASE1_PROVISION_ERR', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

