const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function convertBelowThousand(num: number): string {
  const words: string[] = [];
  const hundreds = Math.floor(num / 100);
  const rest = num % 100;
  if (hundreds > 0) {
    words.push(`${ONES[hundreds]} Hundred`);
  }
  if (rest > 0) {
    if (rest < 20) {
      words.push(ONES[rest]);
    } else {
      const ten = Math.floor(rest / 10);
      const unit = rest % 10;
      words.push(unit > 0 ? `${TENS[ten]}-${ONES[unit]}` : TENS[ten]);
    }
  }
  return words.join(' ');
}

function integerToEnglishWords(n: number): string {
  if (n <= 0) return 'Zero';
  let remaining = Math.floor(n);
  let scaleIndex = 0;
  const parts: string[] = [];
  while (remaining > 0) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const chunkWords = convertBelowThousand(chunk);
      const scale = SCALES[scaleIndex] ?? '';
      parts.unshift(scale ? `${chunkWords} ${scale}` : chunkWords);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIndex += 1;
  }
  return parts.join(' ');
}

export function formatKesAmountInWords(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Zero Kenya Shillings Only';
  }
  const roundedCents = Math.round(amount * 100);
  const whole = Math.floor(roundedCents / 100);
  const cents = roundedCents % 100;
  const wholeWords = integerToEnglishWords(whole);
  const shillingLabel = whole === 1 ? 'Kenya Shilling' : 'Kenya Shillings';
  if (cents === 0) {
    return `${wholeWords} ${shillingLabel} Only`;
  }
  const centWords = integerToEnglishWords(cents);
  const centLabel = cents === 1 ? 'Cent' : 'Cents';
  return `${wholeWords} ${shillingLabel} and ${centWords} ${centLabel} Only`;
}

