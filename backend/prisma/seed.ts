import {
  ApprovalStatus,
  ApprovalType,
  ColdRoomZone,
  CustomerTier,
  DeliveryStatus,
  LedgerEntryType,
  OrderStatus,
  PaymentMode,
  PrismaClient,
  ProductCategory,
  PurchaseOrderStatus,
  Role,
  SellingUnit,
  TaxCategory,
  WastageStatus,
} from '@prisma/client';
import { hashPassword } from '../src/lib/password.js';

const prisma = new PrismaClient();

async function main() {
  const seedPassword = process.env.SEED_STAFF_PASSWORD || 'Victoria#2026!';
  if (process.env.NODE_ENV === 'production' && !process.env.SEED_STAFF_PASSWORD) {
    throw new Error('SEED_STAFF_PASSWORD must be provided in production');
  }

  const passwordHash = await hashPassword(seedPassword);

  // 1. Branches
  const branchesData = [
    {
      code: 'NKR-HQ',
      name: 'Nakuru Central Plant & Cold Hub',
      city: 'Nakuru',
      isCentralPlant: true,
      address: 'Plot 14, Geoffrey Kamau Industrial Zone, Nakuru',
      managerName: 'Manager Felix',
      phone: '+254 712 340 110',
    },
    {
      code: 'NKR-RTL',
      name: 'Nakuru Flagship Butchery',
      city: 'Nakuru',
      isCentralPlant: false,
      address: 'Kenyatta Avenue, Westside Arcade, Nakuru',
      managerName: 'Mercy Chebet',
      phone: '+254 722 819 400',
    },
    {
      code: 'NBO-HUB',
      name: 'Nairobi CBD & Kilimani Depot',
      city: 'Nairobi',
      isCentralPlant: false,
      address: 'Enterprise Road Cold Bay 4, Nairobi',
      managerName: 'Peter Mwangi',
      phone: '+254 733 502 918',
    },
    {
      code: 'KSM-DEP',
      name: 'Kisumu Lakeside Branch',
      city: 'Kisumu',
      isCentralPlant: false,
      address: 'Oginga Odinga Street, Mega Plaza Annex, Kisumu',
      managerName: 'Janet Atieno',
      phone: '+254 701 448 220',
    },
    {
      code: 'ELD-DEP',
      name: 'Eldoret North Rift Depot',
      city: 'Eldoret',
      isCentralPlant: false,
      address: 'Uganda Road, Rupa Supply Wing, Eldoret',
      managerName: 'Kibet Ruto',
      phone: '+254 724 612 885',
    },
    {
      code: 'MBA-HUB',
      name: 'Mombasa Coastal Cold Hub',
      city: 'Mombasa',
      isCentralPlant: false,
      address: 'Links Road, Nyali Cold Logistics Park, Mombasa',
      managerName: 'Hassan Bakari',
      phone: '+254 718 903 771',
    },
  ];

  const branches = new Map<string, string>();
  for (const b of branchesData) {
    const upserted = await prisma.branch.upsert({
      where: { code: b.code },
      update: b,
      create: b,
    });
    branches.set(b.code, upserted.id);
  }

  const nakuruHqId = branches.get('NKR-HQ')!;
  const nakuruRtlId = branches.get('NKR-RTL')!;
  const nairobiId = branches.get('NBO-HUB')!;
  const kisumuId = branches.get('KSM-DEP')!;
  const eldoretId = branches.get('ELD-DEP')!;
  const mombasaId = branches.get('MBA-HUB')!;

  // 2. Staff Users (7 Roles: Admin/CEO, Ops/Manager, Finance & Accounts, Procurement, Cashier, Store, Production)
  const staffSeed = [
    {
      name: 'Admin Boniface',
      username: 'admin.boniface',
      email: 'admin.boniface@victoriabutchery.co.ke',
      phone: '+254 722 100 001',
      role: Role.ADMIN,
      branchId: nakuruHqId,
    },
    {
      name: 'Manager Felix',
      username: 'manager.felix',
      email: 'manager.felix@victoriabutchery.co.ke',
      phone: '+254 712 340 110',
      role: Role.OPS,
      branchId: nakuruHqId,
    },
    {
      name: 'Finance Brian',
      username: 'finance.brian',
      email: 'finance.brian@victoriabutchery.co.ke',
      phone: '+254 720 441 200',
      role: Role.FINANCE,
      branchId: nakuruHqId,
    },
    {
      name: 'Procurement Okoth',
      username: 'procurement.okoth',
      email: 'procurement.okoth@victoriabutchery.co.ke',
      phone: '+254 726 551 890',
      role: Role.PROCUREMENT,
      branchId: nakuruHqId,
    },
    {
      name: 'Mercy Chebet',
      email: 'mercy.chebet@victoriabutchery.co.ke',
      phone: '+254 722 819 400',
      role: Role.CASHIER,
      branchId: nakuruRtlId,
    },
    {
      name: 'Stores Rchamanga',
      username: 'stores.rchamanga',
      email: 'stores.rchamanga@victoriabutchery.co.ke',
      phone: '+254 721 660 310',
      role: Role.STORE,
      branchId: nakuruHqId,
    },
    {
      name: 'Production William',
      username: 'production.william',
      email: 'production.william@victoriabutchery.co.ke',
      phone: '+254 725 884 190',
      role: Role.PRODUCTION,
      branchId: nakuruHqId,
    },
  ];

  const usersByEmail = new Map<string, string>();
  for (const s of staffSeed) {
    const u = await prisma.staffUser.upsert({
      where: { email: s.email },
      update: {
        name: s.name,
        ...(s.username ? { username: s.username } : {}),
        phone: s.phone,
        role: s.role,
        branchId: s.branchId,
      },
      create: { ...s, passwordHash },
    });
    usersByEmail.set(s.email, u.id);
  }

  // 3. Cold Rooms
  const existingRooms = await prisma.coldRoom.count();
  let carcassChillerId = '';
  let dispatchChillerId = '';
  if (existingRooms === 0) {
    const r1 = await prisma.coldRoom.create({
      data: {
        name: 'Nakuru Carcass Chiller A1',
        zoneType: ColdRoomZone.CARCASS_CHILLER,
        targetTempC: 1.5,
        currentTempC: 1.4,
        humidityPct: 86,
        capacityKg: 18000,
        status: 'optimal',
        branchId: nakuruHqId,
      },
    });
    await prisma.coldRoom.create({
      data: {
        name: 'Nakuru Primal Aging Vault A2',
        zoneType: ColdRoomZone.PRIMAL_AGING,
        targetTempC: 1.0,
        currentTempC: 0.8,
        humidityPct: 82,
        capacityKg: 12000,
        status: 'optimal',
        branchId: nakuruHqId,
      },
    });
    await prisma.coldRoom.create({
      data: {
        name: 'Nakuru Blast Freezer B1',
        zoneType: ColdRoomZone.BLAST_FREEZER,
        targetTempC: -18.0,
        currentTempC: -18.6,
        humidityPct: 68,
        capacityKg: 10000,
        status: 'optimal',
        branchId: nakuruHqId,
      },
    });
    const r4 = await prisma.coldRoom.create({
      data: {
        name: 'Nakuru Packed Dispatch C1',
        zoneType: ColdRoomZone.DISPATCH_CHILLER,
        targetTempC: 2.0,
        currentTempC: 2.6,
        humidityPct: 80,
        capacityKg: 8500,
        status: 'attention',
        branchId: nakuruHqId,
      },
    });
    await prisma.coldRoom.create({
      data: {
        name: 'Nairobi Transit Chiller N1',
        zoneType: ColdRoomZone.DISPATCH_CHILLER,
        targetTempC: 2.0,
        currentTempC: 1.9,
        humidityPct: 81,
        capacityKg: 6000,
        status: 'optimal',
        branchId: nairobiId,
      },
    });
    carcassChillerId = r1.id;
    dispatchChillerId = r4.id;
  } else {
    const rooms = await prisma.coldRoom.findMany();
    carcassChillerId = rooms[0].id;
    dispatchChillerId = rooms[Math.min(3, rooms.length - 1)].id;
  }

  // 4. Products & 4-Tier Prices
  const productsSeed = [
    {
      sku: 'RAW-BEEF-SIDE',
      name: 'Grade A Beef Carcass Side (Rift Valley)',
      category: ProductCategory.BEEF,
      isRawInput: true,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 495,
      reorderLevelKg: 2500,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-MEAT-0101',
      imageUrl: '/images/beef-primal.jpg',
      prices: { INTERNAL_BRANCH: 525, KEY_SUPERMARKET: 560, CORPORATE_HOTEL: 585, SMALL_BUTCHERY: 545 },
    },
    {
      sku: 'RAW-GOAT-CARC',
      name: 'Prime Baringo Goat Carcass (Whole)',
      category: ProductCategory.GOAT_LAMB,
      isRawInput: true,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 610,
      reorderLevelKg: 900,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-MEAT-0201',
      imageUrl: '/images/goat-lamb.jpg',
      prices: { INTERNAL_BRANCH: 650, KEY_SUPERMARKET: 690, CORPORATE_HOTEL: 720, SMALL_BUTCHERY: 675 },
    },
    {
      sku: 'BF-RIBEYE-PRM',
      name: 'Prime Aged Beef Ribeye & Fillet',
      category: ProductCategory.BEEF,
      isRawInput: false,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 890,
      reorderLevelKg: 320,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-MEAT-0112',
      imageUrl: '/images/beef-primal.jpg',
      prices: { INTERNAL_BRANCH: 1050, KEY_SUPERMARKET: 1180, CORPORATE_HOTEL: 1290, SMALL_BUTCHERY: 1140 },
    },
    {
      sku: 'BF-TBONE-SIR',
      name: 'Beef T-Bone & Sirloin Steaks',
      category: ProductCategory.BEEF,
      isRawInput: false,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 720,
      reorderLevelKg: 500,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-MEAT-0115',
      imageUrl: '/images/beef-primal.jpg',
      prices: { INTERNAL_BRANCH: 810, KEY_SUPERMARKET: 895, CORPORATE_HOTEL: 960, SMALL_BUTCHERY: 860 },
    },
    {
      sku: 'GT-MBUZI-CUT',
      name: 'Prime Mbuzi Ribs & Shoulder Cuts',
      category: ProductCategory.GOAT_LAMB,
      isRawInput: false,
      unit: SellingUnit.KG,
      unitWeightKg: 1,
      standardCostPerKg: 745,
      reorderLevelKg: 420,
      taxCategory: TaxCategory.EXEMPT,
      etimsItemCode: 'KE-MEAT-0210',
      imageUrl: '/images/goat-lamb.jpg',
      prices: { INTERNAL_BRANCH: 820, KEY_SUPERMARKET: 890, CORPORATE_HOTEL: 940, SMALL_BUTCHERY: 865 },
    },
    {
      sku: 'VA-SAUS-1KG',
      name: 'Victoria Herb Beef Sausages (1kg Tray)',
      category: ProductCategory.VALUE_ADDED,
      isRawInput: false,
      unit: SellingUnit.TRAY,
      unitWeightKg: 1,
      standardCostPerKg: 540,
      reorderLevelKg: 350,
      taxCategory: TaxCategory.VAT_16,
      etimsItemCode: 'KE-PROC-0301',
      imageUrl: '/images/value-added.jpg',
      prices: { INTERNAL_BRANCH: 620, KEY_SUPERMARKET: 695, CORPORATE_HOTEL: 730, SMALL_BUTCHERY: 670 },
    },
  ];

  const productIds = new Map<string, string>();
  for (const p of productsSeed) {
    const { prices, ...prodFields } = p;
    const prod = await prisma.product.upsert({
      where: { sku: prodFields.sku },
      update: prodFields,
      create: prodFields,
    });
    productIds.set(prod.sku, prod.id);

    for (const tier of Object.keys(prices) as CustomerTier[]) {
      await prisma.productTierPrice.upsert({
        where: { productId_tier: { productId: prod.id, tier } },
        update: { priceKes: prices[tier] },
        create: { productId: prod.id, tier, priceKes: prices[tier] },
      });
    }
  }

  // 5. Customers
  const customersSeed = [
    {
      code: 'KEY-001',
      name: 'Naivas Supermarkets Ltd (Rift & Nairobi)',
      tier: CustomerTier.KEY_SUPERMARKET,
      city: 'Nairobi',
      route: 'Nakuru -> Naivasha -> Nairobi Westlands',
      branchId: nairobiId,
      phone: '+254 709 784 000',
      kraPin: 'P051398210A',
      creditLimitKes: 2500000,
      currentBalanceKes: 1640000,
      overdueDays: 9,
    },
    {
      code: 'KEY-002',
      name: 'Quickmart Kenya Ltd (Nakuru & Kilimani)',
      tier: CustomerTier.KEY_SUPERMARKET,
      city: 'Nakuru',
      route: 'Nakuru CBD -> Lavington -> Kilimani',
      branchId: nakuruHqId,
      phone: '+254 711 220 940',
      kraPin: 'P051612480K',
      creditLimitKes: 1800000,
      currentBalanceKes: 1690000,
      overdueDays: 14,
    },
    {
      code: 'CORP-011',
      name: 'Sarova Woodlands Hotel & Spa',
      tier: CustomerTier.CORPORATE_HOTEL,
      city: 'Nakuru',
      route: 'Nakuru Milimani Circuit',
      branchId: nakuruRtlId,
      phone: '+254 720 331 500',
      kraPin: 'P000441928Z',
      creditLimitKes: 650000,
      currentBalanceKes: 312000,
      overdueDays: 5,
    },
    {
      code: 'INT-MBA',
      name: 'Victoria Mombasa Coastal Cold Hub',
      tier: CustomerTier.INTERNAL_BRANCH,
      city: 'Mombasa',
      route: 'Nakuru HQ -> A109 Mombasa Reefer',
      branchId: mombasaId,
      phone: '+254 718 903 771',
      kraPin: 'P051880214Q',
      creditLimitKes: 2400000,
      currentBalanceKes: 540000,
      overdueDays: 0,
    },
    {
      code: 'BUT-034',
      name: 'Kapsabet Road Prime Cuts Ltd',
      tier: CustomerTier.SMALL_BUTCHERY,
      city: 'Eldoret',
      route: 'Nakuru -> Timboroa -> Eldoret',
      branchId: eldoretId,
      phone: '+254 725 894 112',
      kraPin: 'A008192045M',
      creditLimitKes: 180000,
      currentBalanceKes: 162000,
      overdueDays: 19,
    },
    {
      code: 'BUT-041',
      name: 'Kondele Nyama Center Kisumu',
      tier: CustomerTier.SMALL_BUTCHERY,
      city: 'Kisumu',
      route: 'Nakuru -> Kericho -> Kisumu',
      branchId: kisumuId,
      phone: '+254 714 553 901',
      kraPin: 'A009441822D',
      creditLimitKes: 150000,
      currentBalanceKes: 146500,
      overdueDays: 37,
    },
  ];

  const customerIds = new Map<string, string>();
  for (const c of customersSeed) {
    const cust = await prisma.customer.upsert({
      where: { code: c.code },
      update: c,
      create: c,
    });
    customerIds.set(c.code, cust.id);
  }

  // 6. Suppliers
  const supMarula = await prisma.supplier.upsert({
    where: { code: 'SUP-NKR-01' },
    update: {},
    create: {
      code: 'SUP-NKR-01',
      name: 'Marula Highlands Ranch & Abattoir',
      region: 'Naivasha / Nakuru County',
      specialty: 'Grade A Boran Beef Sides',
      phone: '+254 722 401 889',
      kraPin: 'P051200488R',
      payableBalanceKes: 640000,
      rating: 4.9,
    },
  });

  // 7. Sample Stock Batch, Order, PO, Delivery, Payment, Expense, Approval, Audit (if fresh DB)
  const batchCount = await prisma.stockBatch.count();
  if (batchCount === 0) {
    const rawBeefId = productIds.get('RAW-BEEF-SIDE')!;
    const tboneId = productIds.get('BF-TBONE-SIR')!;
    const sausageId = productIds.get('VA-SAUS-1KG')!;
    const opsUserId = usersByEmail.get('manager.felix@victoriabutchery.co.ke')!;
    const cashierId = usersByEmail.get('mercy.chebet@victoriabutchery.co.ke')!;
    const naivasId = customerIds.get('KEY-001')!;
    const sarovaId = customerIds.get('CORP-011')!;

    const rawBatch = await prisma.stockBatch.create({
      data: {
        batchCode: 'NKR-B2612-01',
        productId: rawBeefId,
        branchId: nakuruHqId,
        coldRoomId: carcassChillerId,
        initialKg: 4200,
        remainingKg: 3180,
        reservedKg: 0,
        unitCostPerKg: 495,
        receivedDate: new Date('2026-12-05T08:00:00+03:00'),
        expiryDate: new Date('2026-12-13T23:59:59+03:00'),
        sourceType: 'grn',
        qualityGrade: 'Prime A',
      },
    });

    await prisma.stockBatch.create({
      data: {
        batchCode: 'PRC-TBN-089',
        productId: tboneId,
        branchId: nakuruHqId,
        coldRoomId: dispatchChillerId,
        initialKg: 980,
        remainingKg: 760,
        reservedKg: 140,
        unitCostPerKg: 718,
        receivedDate: new Date('2026-12-05T11:00:00+03:00'),
        expiryDate: new Date('2026-12-14T23:59:59+03:00'),
        sourceType: 'processing',
        qualityGrade: 'Prime A',
      },
    });

    const ord = await prisma.order.create({
      data: {
        orderNumber: 'VB-ORD-2026-0418',
        customerId: naivasId,
        branchId: nairobiId,
        createdById: opsUserId,
        status: OrderStatus.DISPATCHED,
        paymentMode: PaymentMode.CREDIT,
        deliveryDate: new Date('2026-12-07T12:00:00+03:00'),
        subtotalKes: 167000,
        vatKes: 6672,
        totalKes: 173672,
        etimsControlCode: 'ETIMS-PENDING-0418',
        notes: 'Reefer truck KDM 412Q departed Nakuru at 08:15 EAT.',
        items: {
          create: [
            {
              productId: tboneId,
              quantity: 140,
              weightKg: 140,
              unitPriceKes: 895,
              lineTotalKes: 125300,
              taxCategory: TaxCategory.EXEMPT,
              vatKes: 0,
            },
            {
              productId: sausageId,
              quantity: 60,
              weightKg: 60,
              unitPriceKes: 695,
              lineTotalKes: 41700,
              taxCategory: TaxCategory.VAT_16,
              vatKes: 6672,
            },
          ],
        },
      },
    });

    await prisma.deliveryDispatch.create({
      data: {
        dispatchNumber: 'VB-DSP-2026-0301',
        orderId: ord.id,
        customerId: naivasId,
        originBranchId: nakuruHqId,
        destinationCity: 'Nairobi',
        route: 'Nakuru -> Naivasha -> Nairobi Westlands',
        vehicleReg: 'KDM 412Q (3T Reefer)',
        driverName: 'Josephat Njoroge',
        driverPhone: '+254 721 609 314',
        coldBoxTempC: 1.6,
        etaText: '11:30 EAT Today',
        status: DeliveryStatus.IN_TRANSIT,
        gpsPluginSlot: { connected: false, providerName: null },
      },
    });

    const po = await prisma.purchaseOrder.create({
      data: {
        poNumber: 'VB-PO-2026-0194',
        supplierId: supMarula.id,
        destinationBranchId: nakuruHqId,
        status: PurchaseOrderStatus.PENDING_FINANCE_APPROVAL,
        expectedDate: new Date('2026-12-08T09:00:00+03:00'),
        createdByName: 'Procurement Okoth',
        totalKes: 693000,
        notes: 'High-volume weekly Nakuru weekend restock (> KSh 250k Finance approval required).',
        items: {
          create: [
            {
              productId: rawBeefId,
              orderedKg: 1400,
              unitCostPerKg: 495,
              lineTotalKes: 693000,
            },
          ],
        },
      },
    });

    await prisma.wastageAdjustment.create({
      data: {
        code: 'WST-2026-044',
        batchId: rawBatch.id,
        productId: rawBeefId,
        coldRoomId: carcassChillerId,
        quantityKg: 18.5,
        reason: 'Chiller door frost trim (>15 kg requires Finance/Admin approval)',
        reportedByName: 'Procurement Okoth',
        status: WastageStatus.PENDING_OPS_APPROVAL,
      },
    });

    await prisma.approvalRequest.create({
      data: {
        type: ApprovalType.PO_OVER_250K,
        title: 'Approve PO VB-PO-2026-0194 — Marula Highlands',
        subtitle: '1,400 kg Grade A Beef Carcass Side for Nakuru HQ restock',
        metricBadge: 'KSh 693,000',
        requestedByName: 'Procurement Okoth',
        requiredRole: Role.FINANCE,
        status: ApprovalStatus.PENDING,
        referenceId: po.id,
        proposedAmount: 693000,
      },
    });

    await prisma.paymentRecord.create({
      data: {
        receiptNumber: 'VB-RCP-2026-1105',
        customerId: sarovaId,
        amountKes: 95000,
        method: PaymentMode.MPESA,
        referenceCode: 'UBK7H92KLM',
        paymentType: 'account_settlement',
        recordedById: cashierId,
        note: 'M-Pesa Paybill 522533 verified at Nakuru counter.',
      },
    });

    await prisma.financialLedgerEntry.create({
      data: {
        entryType: LedgerEntryType.PAYMENT_RECEIPT,
        referenceCode: 'VB-RCP-2026-1105',
        amountKes: 95000,
        customerId: sarovaId,
        branchId: nakuruRtlId,
        note: 'Seed M-Pesa collection',
      },
    });

    await prisma.expenseRecord.create({
      data: {
        code: 'EXP-2026-310',
        category: 'cold_room_power',
        branchId: nakuruHqId,
        description: 'KPLC Industrial Chiller & Blast Freezer Power Allocation',
        amountKes: 118400,
        recordedByName: 'Finance Brian',
      },
    });

    await prisma.auditLog.create({
      data: {
        actorRole: Role.ADMIN,
        actorName: 'System Seed',
        module: 'system',
        action: 'SEED_INITIALIZED',
        summary: 'Initialized Victoria Butchery Nakuru HQ & 5 regional branches baseline.',
        oldValue: 'Empty',
        newValue: 'Seeded',
      },
    });
  }

  // 8. Customer Order Guides (PAR levels & recurring cuts) — idempotent upsert
  const ribeyeId = productIds.get('BF-RIBEYE-PRM');
  const tboneIdGuide = productIds.get('BF-TBONE-SIR');
  const mbuziId = productIds.get('GT-MBUZI-CUT');
  const sausageIdGuide = productIds.get('VA-SAUS-1KG');
  const naivasGuideId = customerIds.get('KEY-001');
  const quickmartGuideId = customerIds.get('KEY-002');
  const sarovaGuideId = customerIds.get('CORP-011');

  const guideSeeds = [
    ...(naivasGuideId && tboneIdGuide
      ? [{ customerId: naivasGuideId, productId: tboneIdGuide, defaultQuantityUnits: 140, parLevelKg: 280, notes: 'Mon/Thu Nairobi Westlands standing allocation' }]
      : []),
    ...(naivasGuideId && sausageIdGuide
      ? [{ customerId: naivasGuideId, productId: sausageIdGuide, defaultQuantityUnits: 60, parLevelKg: 120, notes: '16% VAT deli packs · 1 kg sealed trays' }]
      : []),
    ...(naivasGuideId && mbuziId
      ? [{ customerId: naivasGuideId, productId: mbuziId, defaultQuantityUnits: 80, parLevelKg: 160, notes: 'Weekend retail counter cut allocation' }]
      : []),
    ...(quickmartGuideId && tboneIdGuide
      ? [{ customerId: quickmartGuideId, productId: tboneIdGuide, defaultQuantityUnits: 90, parLevelKg: 180, notes: 'Kilimani chiller replenishment' }]
      : []),
    ...(sarovaGuideId && ribeyeId
      ? [{ customerId: sarovaGuideId, productId: ribeyeId, defaultQuantityUnits: 45, parLevelKg: 90, notes: 'Aged 14-day banquet fillet & ribeye' }]
      : []),
    ...(sarovaGuideId && mbuziId
      ? [{ customerId: sarovaGuideId, productId: mbuziId, defaultQuantityUnits: 35, parLevelKg: 70, notes: 'Grill restaurant weekend PAR' }]
      : []),
  ];

  for (const g of guideSeeds) {
    await prisma.customerOrderGuideItem.upsert({
      where: { customerId_productId: { customerId: g.customerId, productId: g.productId } },
      update: {
        defaultQuantityUnits: g.defaultQuantityUnits,
        parLevelKg: g.parLevelKg,
        notes: g.notes,
      },
      create: g,
    });
  }

  // 9. Sample Unmatched C2B Paybill Slips (if none seeded yet)
  const c2bCount = await prisma.mpesaC2bTransaction.count();
  if (c2bCount === 0) {
    await prisma.mpesaC2bTransaction.createMany({
      data: [
        {
          transId: 'SBK4P91QRT',
          transTime: '20261207111500',
          transAmount: 85000,
          businessShortCode: '522533',
          billRefNumber: 'NAIVAS-WSTLND',
          msisdn: '254722891004',
          payerName: 'NAIVAS WESTLANDS ACCT',
          status: 'UNMATCHED',
        },
        {
          transId: 'SBK5M22PLK',
          transTime: '20261207124000',
          transAmount: 42500,
          businessShortCode: '522533',
          billRefNumber: 'SAROVA-KITCHEN',
          msisdn: '254720331500',
          payerName: 'SAROVA WOODLANDS LTD',
          status: 'UNMATCHED',
        },
      ],
    });
  }

  // 10. Cold-Room Sensor Readings & Excursion Triage Seed (if none seeded yet)
  const readingCount = await prisma.coldRoomReading.count();
  if (readingCount === 0) {
    const allRooms = await prisma.coldRoom.findMany();
    const readingRows: {
      coldRoomId: string;
      tempC: number;
      targetTempC: number;
      humidityPct: number;
      isExcursion: boolean;
      recordedByName: string;
      acknowledgedByName?: string;
      acknowledgedAt?: Date;
      triageNote?: string;
      recordedAt: Date;
    }[] = [];

    const now = Date.now();
    for (const room of allRooms) {
      const target = Number(room.targetTempC);
      const current = Number(room.currentTempC);
      const isDispatchC1 = room.name.includes('Dispatch C1');

      readingRows.push(
        {
          coldRoomId: room.id,
          tempC: Number((target - 0.1).toFixed(1)),
          targetTempC: target,
          humidityPct: room.humidityPct,
          isExcursion: false,
          recordedByName: 'Manager Felix',
          recordedAt: new Date(now - 6 * 3600 * 1000),
        },
        {
          coldRoomId: room.id,
          tempC: isDispatchC1 ? Number((target + 3.1).toFixed(1)) : Number((target + 0.2).toFixed(1)),
          targetTempC: target,
          humidityPct: room.humidityPct,
          isExcursion: isDispatchC1,
          recordedByName: 'Automated Chamber Sensor',
          recordedAt: new Date(now - 2 * 3600 * 1000),
        },
        {
          coldRoomId: room.id,
          tempC: current,
          targetTempC: target,
          humidityPct: room.humidityPct,
          isExcursion: Math.abs(current - target) > 2.5,
          recordedByName: 'Manager Felix',
          recordedAt: new Date(now - 20 * 60 * 1000),
        }
      );
    }

    await prisma.coldRoomReading.createMany({ data: readingRows });
  }

  // 11. Company Cash & Bank Working Capital Accounts
  const cashSeed = [
    {
      code: 'BANK-KCB',
      name: 'KCB Corporate Operating Account',
      accountType: 'BANK',
      balanceKes: 6500000,
    },
    {
      code: 'MPESA-TILL',
      name: 'M-Pesa Paybill & Business Till (522533)',
      accountType: 'MPESA',
      balanceKes: 950000,
    },
    {
      code: 'CASH-MAIN',
      name: 'Nakuru HQ & Flagship Cash Safe',
      accountType: 'CASH',
      balanceKes: 250000,
    },
    {
      code: 'PETTY-CASH',
      name: 'Nakuru HQ Petty Cash Float',
      accountType: 'CASH',
      balanceKes: 0,
    },
    {
      code: 'LPO-BUDGET',
      name: 'LPO Procurement Budget Account',
      accountType: 'LPO_BUDGET',
      balanceKes: 0,
    },
  ];
  for (const acc of cashSeed) {
    await prisma.cashAccount.upsert({
      where: { code: acc.code },
      update: {},
      create: { ...acc, active: true },
    });
  }

  console.log('Victoria Butchery PostgreSQL seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

