import { describe, expect, it } from 'vitest';
import {
  buildCrmAmountCode,
  buildCrmLoanId,
  calculateCrmInstallments,
  formatDateDDMMYYYY,
  formatDateYYMMDD,
} from './crm-export';

describe('CRM export helpers', () => {
  it('formats dates as YYMMDD and DD/MM/YYYY in UTC', () => {
    expect(formatDateYYMMDD(new Date('2024-12-20T00:00:00Z'))).toBe('241220');
    expect(formatDateYYMMDD(new Date('2024-07-08T00:00:00Z'))).toBe('240708');
    expect(formatDateDDMMYYYY(new Date('2024-12-20T00:00:00Z'))).toBe('20/12/2024');
  });

  it('builds amountCode preserving 6+ digits and padding shorter amounts to 6 digits', () => {
    expect(buildCrmAmountCode(46606.2)).toBe('466062');
    expect(buildCrmAmountCode(66218.4)).toBe('662184');
    expect(buildCrmAmountCode(268377)).toBe('268377');
    expect(buildCrmAmountCode(1092450)).toBe('1092450');
    expect(buildCrmAmountCode(917990.4)).toBe('9179904');
    expect(buildCrmAmountCode(12500)).toBe('012500');
  });

  it('matches real CRM loan ID and installment examples', () => {
    expect(
      buildCrmLoanId('33816283635', new Date('2024-12-20T00:00:00Z'), 1092450)
    ).toBe('33816283635-241220-1092450');
    expect(calculateCrmInstallments(1092450, 18207.5)).toBe(108);

    expect(
      buildCrmLoanId('03644912291', new Date('2025-07-23T00:00:00Z'), 46606.2)
    ).toBe('03644912291-250723-466062');
    expect(calculateCrmInstallments(46606.2, 776.77)).toBe(108);

    expect(
      buildCrmLoanId('03644912292', new Date('2026-09-15T00:00:00Z'), 917990.4)
    ).toBe('03644912292-260915-9179904');
    expect(calculateCrmInstallments(917990.4, 15299.84)).toBe(108);
  });

  it('returns 0 installments when deduote is 0 or negative', () => {
    expect(calculateCrmInstallments(50000, 0)).toBe(0);
    expect(calculateCrmInstallments(50000, -100)).toBe(0);
  });

  it('omits trailing amountCode in CRM id and returns null installments when amount is null', () => {
    expect(
      buildCrmLoanId('03644912291', new Date('2025-07-23T00:00:00Z'), null)
    ).toBe('03644912291-250723');
    expect(calculateCrmInstallments(null, 776.77)).toBeNull();
  });
});
