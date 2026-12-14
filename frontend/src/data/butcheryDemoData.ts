export type DemoButcheryCategory = 'beef' | 'goat' | 'chicken' | 'bone_soup' | 'other';
export type DemoButcheryUnit = 'kg' | 'piece' | 'cup';
export type DemoPaymentMethod = 'cash' | 'mpesa' | 'credit';

export interface DemoButcheryBranch {
  id: string;
  code: string;
  name: string;
  city: string;
  status: 'active' | 'coming_soon';
  tillNumber?: string;
}

export interface DemoButcheryProduct {
  id: string;
  sku: string;
  name: string;
  category: DemoButcheryCategory;
  unit: DemoButcheryUnit;
  sellingPriceKes: number;
  allocatedCostKes: number;
  costMethod: 'sales_value_cut' | 'recipe_override';
  openingQty: number;
  receivedFromPlantQty: number;
  soldQty: number;
  lossQty: number;
  physicalCountQty?: number;
}

export interface DemoButcheryCreditCustomer {
  id: string;
  name: string;
  type: 'Hotel' | 'Local Buyer' | 'Restaurant';
  phone: string;
  creditLimitKes: number;
  currentDebtKes: number;
  overdueDays: number;
}

export interface DemoCarcassOrder {
  id: string;
  orderNumber: string;
  destinationType: 'Hotel' | 'Gilgil Main Butchery';
  destinationName: string;
  carcassType: string;
  quantityKg: number;
  unitPriceKes: number;
  totalKes: number;
  status: 'Submitted' | 'Approved' | 'Dispatched' | 'Received at Gilgil';
  requestedAt: string;
  syncedToMainSystem: boolean;
}

export interface DemoButcherySaleRecord {
  id: string;
  clientReceiptId: string;
  receiptNo: string;
  createdAt: string;
  paymentMethod: DemoPaymentMethod;
  mpesaRef?: string;
  customerName: string;
  customerId?: string;
  items: {
    productId: string;
    productName: string;
    unit: DemoButcheryUnit;
    qty: number;
    unitPriceKes: number;
    unitCostKes: number;
    lineTotalKes: number;
  }[];
  totalKes: number;
  totalCostKes: number;
  synced: boolean;
  syncNote?: string;
}

export interface DemoCutCostBreakdown {
  cutName: string;
  weightKg: number;
  sellingPricePerKg: number;
  totalSalesValueKes: number;
  salesSharePct: number;
  allocatedCostTotalKes: number;
  allocatedCostPerKg: number;
  marginPct: number;
}

export const DEMO_RETAIL_BRANCHES: DemoButcheryBranch[] = [
  {
    id: 'br-gilgil-main',
    code: 'GLG-MAIN',
    name: 'Gilgil Main Butchery',
    city: 'Gilgil',
    status: 'active',
    tillNumber: '5598120 (Sandbox)',
  },
  {
    id: 'br-nakuru-retail',
    code: 'NKR-RTL',
    name: 'Nakuru Flagship Butchery',
    city: 'Nakuru',
    status: 'coming_soon',
  },
  {
    id: 'br-nairobi-retail',
    code: 'NBO-RTL',
    name: 'Nairobi CBD Counter',
    city: 'Nairobi',
    status: 'coming_soon',
  },
  {
    id: 'br-kisumu-retail',
    code: 'KSM-RTL',
    name: 'Kisumu Lakeside Counter',
    city: 'Kisumu',
    status: 'coming_soon',
  },
  {
    id: 'br-eldoret-retail',
    code: 'ELD-RTL',
    name: 'Eldoret Depot Counter',
    city: 'Eldoret',
    status: 'coming_soon',
  },
];

export const DEMO_BUTCHERY_PRODUCTS: DemoButcheryProduct[] = [
  {
    id: 'prd-glg-stew',
    sku: 'GLG-BF-STEW',
    name: 'Beef Stew / Ordinary Beef',
    category: 'beef',
    unit: 'kg',
    sellingPriceKes: 700,
    allocatedCostKes: 540,
    costMethod: 'sales_value_cut',
    openingQty: 85,
    receivedFromPlantQty: 120,
    soldQty: 64.5,
    lossQty: 1.2,
  },
  {
    id: 'prd-glg-steak',
    sku: 'GLG-BF-STEK',
    name: 'Prime Beef T-Bone & Steak',
    category: 'beef',
    unit: 'kg',
    sellingPriceKes: 950,
    allocatedCostKes: 733,
    costMethod: 'sales_value_cut',
    openingQty: 42,
    receivedFromPlantQty: 45,
    soldQty: 31.0,
    lossQty: 0.5,
  },
  {
    id: 'prd-glg-mince',
    sku: 'GLG-BF-MINC',
    name: 'Lean Minced Beef',
    category: 'beef',
    unit: 'kg',
    sellingPriceKes: 800,
    allocatedCostKes: 617,
    costMethod: 'sales_value_cut',
    openingQty: 26,
    receivedFromPlantQty: 30,
    soldQty: 18.0,
    lossQty: 0.3,
  },
  {
    id: 'prd-glg-goat',
    sku: 'GLG-GT-RIBS',
    name: 'Mbuzi (Goat) Mixed & Ribs',
    category: 'goat',
    unit: 'kg',
    sellingPriceKes: 850,
    allocatedCostKes: 640,
    costMethod: 'sales_value_cut',
    openingQty: 38,
    receivedFromPlantQty: 55,
    soldQty: 41.5,
    lossQty: 0.8,
  },
  {
    id: 'prd-glg-chicken-whole',
    sku: 'GLG-CK-WHOL',
    name: 'Kienyeji / Broiler Whole Chicken',
    category: 'chicken',
    unit: 'piece',
    sellingPriceKes: 680,
    allocatedCostKes: 495,
    costMethod: 'recipe_override',
    openingQty: 24,
    receivedFromPlantQty: 35,
    soldQty: 29,
    lossQty: 0,
  },
  {
    id: 'prd-glg-chicken-half',
    sku: 'GLG-CK-HALF',
    name: 'Chicken Quarter / Cut Piece',
    category: 'chicken',
    unit: 'piece',
    sellingPriceKes: 220,
    allocatedCostKes: 150,
    costMethod: 'recipe_override',
    openingQty: 30,
    receivedFromPlantQty: 40,
    soldQty: 27,
    lossQty: 1,
  },
  {
    id: 'prd-glg-bones',
    sku: 'GLG-BF-BONE',
    name: 'Beef Soup Bones',
    category: 'beef',
    unit: 'kg',
    sellingPriceKes: 250,
    allocatedCostKes: 193,
    costMethod: 'sales_value_cut',
    openingQty: 30,
    receivedFromPlantQty: 35,
    soldQty: 22.0,
    lossQty: 1.5,
  },
  {
    id: 'prd-glg-soup-cup',
    sku: 'GLG-SP-CUP1',
    name: 'Hot Bone Soup (Mutura / Mchuzi Cup)',
    category: 'bone_soup',
    unit: 'cup',
    sellingPriceKes: 100,
    allocatedCostKes: 35,
    costMethod: 'recipe_override',
    openingQty: 80,
    receivedFromPlantQty: 60,
    soldQty: 96,
    lossQty: 4,
  },
  {
    id: 'prd-glg-mutura',
    sku: 'GLG-OT-MTR1',
    name: 'Spiced Mutura & Choma Ring',
    category: 'other',
    unit: 'piece',
    sellingPriceKes: 150,
    allocatedCostKes: 88,
    costMethod: 'recipe_override',
    openingQty: 40,
    receivedFromPlantQty: 50,
    soldQty: 33,
    lossQty: 2,
  },
];

export const DEMO_CREDIT_CUSTOMERS: DemoButcheryCreditCustomer[] = [
  {
    id: 'cust-glg-enashipai',
    name: 'Enashipai Resort & Hotel',
    type: 'Hotel',
    phone: '0722 410 880',
    creditLimitKes: 450000,
    currentDebtKes: 128000,
    overdueDays: 12,
  },
  {
    id: 'cust-glg-highway',
    name: 'Gilgil Highway Grill & Lodge',
    type: 'Hotel',
    phone: '0711 884 320',
    creditLimitKes: 180000,
    currentDebtKes: 46500,
    overdueDays: 6,
  },
  {
    id: 'cust-glg-wanjiku',
    name: 'Mama Wanjiku Kitchen',
    type: 'Restaurant',
    phone: '0726 301 992',
    creditLimitKes: 60000,
    currentDebtKes: 14200,
    overdueDays: 4,
  },
  {
    id: 'cust-glg-overdue',
    name: 'Kariandusi Camp Mess (Blocked >30d)',
    type: 'Hotel',
    phone: '0733 912 004',
    creditLimitKes: 100000,
    currentDebtKes: 68400,
    overdueDays: 36,
  },
];

export const DEMO_CARCASS_ORDERS: DemoCarcassOrder[] = [
  {
    id: 'co-001',
    orderNumber: 'CARC-GLG-2614-01',
    destinationType: 'Gilgil Main Butchery',
    destinationName: 'Gilgil Main Butchery (Restock)',
    carcassType: 'Grade A Beef Carcass Side',
    quantityKg: 150,
    unitPriceKes: 500,
    totalKes: 75000,
    status: 'Received at Gilgil',
    requestedAt: 'Today 06:40 EAT',
    syncedToMainSystem: true,
  },
  {
    id: 'co-002',
    orderNumber: 'CARC-HTL-2614-02',
    destinationType: 'Hotel',
    destinationName: 'Lake Elementaita Serena Camp',
    carcassType: 'Prime Baringo Goat Carcasses (Whole)',
    quantityKg: 95,
    unitPriceKes: 720,
    totalKes: 68400,
    status: 'Dispatched',
    requestedAt: 'Today 08:15 EAT',
    syncedToMainSystem: true,
  },
  {
    id: 'co-003',
    orderNumber: 'CARC-HTL-2614-03',
    destinationType: 'Hotel',
    destinationName: 'Enashipai Resort & Hotel',
    carcassType: 'Grade A Beef Hindquarter Carcass',
    quantityKg: 120,
    unitPriceKes: 585,
    totalKes: 70200,
    status: 'Submitted',
    requestedAt: 'Today 09:30 EAT',
    syncedToMainSystem: true,
  },
];

export const DEMO_INITIAL_SALES: DemoButcherySaleRecord[] = [
  {
    id: 'sale-001',
    clientReceiptId: 'GLG-2614-001',
    receiptNo: 'GLG-2614-001',
    createdAt: 'Today 08:05 EAT',
    paymentMethod: 'mpesa',
    mpesaRef: 'UBL84K92MP',
    customerName: 'Walk-In Customer',
    items: [
      {
        productId: 'prd-glg-stew',
        productName: 'Beef Stew / Ordinary Beef',
        unit: 'kg',
        qty: 2.5,
        unitPriceKes: 700,
        unitCostKes: 540,
        lineTotalKes: 1750,
      },
      {
        productId: 'prd-glg-soup-cup',
        productName: 'Hot Bone Soup (Mutura / Mchuzi Cup)',
        unit: 'cup',
        qty: 3,
        unitPriceKes: 100,
        unitCostKes: 35,
        lineTotalKes: 300,
      },
    ],
    totalKes: 2050,
    totalCostKes: 1455,
    synced: true,
  },
  {
    id: 'sale-002',
    clientReceiptId: 'GLG-2614-002',
    receiptNo: 'GLG-2614-002',
    createdAt: 'Today 08:42 EAT',
    paymentMethod: 'cash',
    customerName: 'Walk-In Customer',
    items: [
      {
        productId: 'prd-glg-goat',
        productName: 'Mbuzi (Goat) Mixed & Ribs',
        unit: 'kg',
        qty: 3.0,
        unitPriceKes: 850,
        unitCostKes: 640,
        lineTotalKes: 2550,
      },
      {
        productId: 'prd-glg-chicken-whole',
        productName: 'Kienyeji / Broiler Whole Chicken',
        unit: 'piece',
        qty: 2,
        unitPriceKes: 680,
        unitCostKes: 495,
        lineTotalKes: 1360,
      },
    ],
    totalKes: 3910,
    totalCostKes: 2910,
    synced: true,
  },
  {
    id: 'sale-003',
    clientReceiptId: 'GLG-2614-003',
    receiptNo: 'GLG-2614-003',
    createdAt: 'Today 09:12 EAT',
    paymentMethod: 'credit',
    customerId: 'cust-glg-highway',
    customerName: 'Gilgil Highway Grill & Lodge',
    items: [
      {
        productId: 'prd-glg-steak',
        productName: 'Prime Beef T-Bone & Steak',
        unit: 'kg',
        qty: 12.0,
        unitPriceKes: 950,
        unitCostKes: 733,
        lineTotalKes: 11400,
      },
    ],
    totalKes: 11400,
    totalCostKes: 8796,
    synced: true,
  },
];

// Worked example of Hybrid Sales-Value Allocation for a 150 kg Carcass @ KSh 500/kg = KSh 75,000
export const DEMO_CARCASS_COST_BREAKDOWN: DemoCutCostBreakdown[] = [
  {
    cutName: 'Prime Steak / T-Bone',
    weightKg: 30,
    sellingPricePerKg: 950,
    totalSalesValueKes: 28500,
    salesSharePct: 31.4,
    allocatedCostTotalKes: 23554,
    allocatedCostPerKg: 785,
    marginPct: 17.4,
  },
  {
    cutName: 'Ordinary Beef / Stew',
    weightKg: 80,
    sellingPricePerKg: 700,
    totalSalesValueKes: 56000,
    salesSharePct: 61.7,
    allocatedCostTotalKes: 46281,
    allocatedCostPerKg: 579,
    marginPct: 17.4,
  },
  {
    cutName: 'Soup Bones',
    weightKg: 25,
    sellingPricePerKg: 250,
    totalSalesValueKes: 6250,
    salesSharePct: 6.9,
    allocatedCostTotalKes: 5165,
    allocatedCostPerKg: 207,
    marginPct: 17.4,
  },
  {
    cutName: 'Trim & Moisture Loss',
    weightKg: 15,
    sellingPricePerKg: 0,
    totalSalesValueKes: 0,
    salesSharePct: 0,
    allocatedCostTotalKes: 0,
    allocatedCostPerKg: 0,
    marginPct: 0,
  },
];

export const DEMO_MONTHLY_PRODUCT_HISTORY: Record<string, { monthRevKes: number; monthUnits: number }> = {
  'prd-glg-stew': { monthRevKes: 1185000, monthUnits: 1692 },
  'prd-glg-goat': { monthRevKes: 960500, monthUnits: 1130 },
  'prd-glg-steak': { monthRevKes: 798000, monthUnits: 840 },
  'prd-glg-chicken-whole': { monthRevKes: 512040, monthUnits: 753 },
  'prd-glg-soup-cup': { monthRevKes: 264000, monthUnits: 2640 },
  'prd-glg-mince': { monthRevKes: 368000, monthUnits: 460 },
  'prd-glg-chicken-half': { monthRevKes: 138600, monthUnits: 630 },
  'prd-glg-mutura': { monthRevKes: 121500, monthUnits: 810 },
  'prd-glg-bones': { monthRevKes: 112500, monthUnits: 450 },
};

